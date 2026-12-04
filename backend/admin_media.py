import base64
import os
import re
from urllib.parse import unquote, urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request

from admin_auth import require_permission
from groq_copy import generate_product_copy

router = APIRouter(prefix="/api/admin/media", tags=["admin"])
MAX_IMAGE_BYTES = 5 * 1024 * 1024
IMAGE_EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


def matches_image(content_type, body):
    if content_type == "image/jpeg":
        return body.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return body.startswith(b"\x89PNG\r\n\x1a\n")
    return body[:4] == b"RIFF" and body[8:12] == b"WEBP"


def cloudinary_credentials():
    url = urlsplit(os.getenv("CLOUDINARY_URL", ""))
    cloud = os.getenv("CLOUDINARY_CLOUD_NAME") or (url.hostname if url.scheme == "cloudinary" else "")
    key = os.getenv("CLOUDINARY_API_KEY") or unquote(url.username or "")
    secret = os.getenv("CLOUDINARY_API_SECRET") or unquote(url.password or "")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", cloud or "") or not key or not secret:
        raise HTTPException(503, "Cloudinary uploads need the API secret configured on the server.")
    return cloud, key, secret


async def read_image(request, limit, size_label):
    content_type = request.headers.get("content-type", "")
    if content_type not in IMAGE_EXTENSIONS:
        raise HTTPException(415, "Choose a JPEG, PNG, or WebP image.")
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > limit:
            raise HTTPException(413, f"Choose an image up to {size_label}.")
        body.extend(chunk)
    if not matches_image(content_type, body):
        raise HTTPException(422, "The file does not match the selected image format.")

    return content_type, bytes(body)


@router.post("/copy", dependencies=[Depends(require_permission("catalog"))])
async def product_copy(request: Request):
    if request.headers.get("content-type") == "text/plain":
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > 2048:
                raise HTTPException(422, "Enter a valid Cloudinary delivery URL.")
            raw.extend(chunk)
        source = raw.decode("utf-8", errors="replace")
        if not re.fullmatch(r"https://res\.cloudinary\.com/[A-Za-z0-9_-]+/image/upload/[A-Za-z0-9_.,%/-]+", source):
            raise HTTPException(422, "Enter a valid Cloudinary delivery URL.")
    else:
        content_type, body = await read_image(request, 3 * 1024 * 1024, "3 MB")
        source = f"data:{content_type};base64,{base64.b64encode(body).decode('ascii')}"
    return await generate_product_copy(source)


@router.post("/image", status_code=201, dependencies=[Depends(require_permission("catalog"))])
async def upload_image(request: Request):
    content_type, body = await read_image(request, MAX_IMAGE_BYTES, "5 MB")
    return await store_image(content_type, body, "product", {"tags": "velune-product"})


@router.post("/auth-image", status_code=201, dependencies=[Depends(require_permission("catalog"))])
async def upload_auth_image(request: Request):
    content_type, body = await read_image(request, MAX_IMAGE_BYTES, "5 MB")
    return await store_image(content_type, body, "sign-in", {"tags": "velune-auth", "folder": "velune/auth"})


@router.post("/homepage-image", status_code=201, dependencies=[Depends(require_permission("catalog"))])
async def upload_homepage_image(request: Request):
    content_type, body = await read_image(request, MAX_IMAGE_BYTES, "5 MB")
    return await store_image(content_type, body, "homepage", {"tags": "velune-homepage", "folder": "velune/homepage"})


@router.post("/campaign-image", status_code=201, dependencies=[Depends(require_permission("marketing", "catalog"))])
async def upload_campaign_image(request: Request):
    content_type, body = await read_image(request, MAX_IMAGE_BYTES, "5 MB")
    return await store_image(content_type, body, "campaign", {"tags": "velune-email", "folder": "velune/email"})


async def store_image(content_type, body, filename, options):
    cloud, key, secret = cloudinary_credentials()
    extension = IMAGE_EXTENSIONS[content_type]
    error = HTTPException(502, "Cloudinary could not upload the image. Try again.")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=5), follow_redirects=False) as client:
            response = await client.post(
                f"https://api.cloudinary.com/v1_1/{cloud}/image/upload",
                auth=(key, secret),
                data={"allowed_formats": "jpg,jpeg,png,webp", **options},
                files={"file": (f"{filename}.{extension}", body, content_type)},
            )
        if not response.is_success:
            raise error
        url = response.json()["secure_url"]
        parsed = urlsplit(url)
        if parsed.scheme != "https" or parsed.netloc != "res.cloudinary.com" or not parsed.path.startswith(f"/{cloud}/image/upload/"):
            raise error
        return {"url": url}
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise error from None
