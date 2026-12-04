import hashlib
import logging
import re
import time
from io import BytesIO
from uuid import uuid4

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from PIL import Image, ImageOps
from pymongo import ReturnDocument
from starlette.concurrency import run_in_threadpool

from admin_media import MAX_IMAGE_BYTES, cloudinary_credentials, read_image, store_image
from auth import mongo, rate_limit, signed_in

router = APIRouter(prefix="/api/me", tags=["account"])
logger = logging.getLogger(__name__)


def avatar_image(body):
    try:
        with Image.open(BytesIO(body)) as source:
            if source.width * source.height > 20_000_000:
                raise ValueError("Image dimensions exceed limit")
            cropped = ImageOps.fit(ImageOps.exif_transpose(source).convert("RGB"), (512, 512))
            output = BytesIO()
            cropped.save(output, "JPEG", quality=88)
            return output.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, "Choose a readable image smaller than 20 megapixels.") from None


def delete_avatar(public_id):
    if not public_id or not re.fullmatch(r"velune/avatars/[a-f0-9]{32}", public_id):
        return
    try:
        cloud, key, secret = cloudinary_credentials()
        timestamp = int(time.time())
        parameters = f"invalidate=true&public_id={public_id}&timestamp={timestamp}"
        signature = hashlib.sha256((parameters + secret).encode()).hexdigest()
        result = httpx.post(f"https://api.cloudinary.com/v1_1/{cloud}/image/destroy", data={
            "invalidate": "true", "public_id": public_id, "timestamp": timestamp,
            "api_key": key, "signature": signature,
        }, timeout=6)
        result.raise_for_status()
    except (httpx.HTTPError, HTTPException):
        logger.warning("An obsolete avatar could not be removed from Cloudinary.")


async def replace_avatar(db, user, fields):
    return await run_in_threadpool(
        db.velune_users.find_one_and_update,
        {"_id": user["_id"], "credential_version": user["credential_version"]},
        fields, return_document=ReturnDocument.BEFORE,
    )


@router.post("/avatar", status_code=201)
async def upload_avatar(request: Request, background: BackgroundTasks, authenticated=Depends(signed_in), db=Depends(mongo)):
    user = authenticated[0]
    await run_in_threadpool(rate_limit, db, "avatar-upload", user["_id"], 6, 3600)
    _, image = await read_image(request, MAX_IMAGE_BYTES, "5 MB")
    image = await run_in_threadpool(avatar_image, image)
    identifier = "velune/avatars/" + uuid4().hex
    saved = await store_image("image/jpeg", image, "avatar", {"public_id": identifier, "tags": "velune-avatar"})
    try:
        previous = await replace_avatar(db, user, {"$set": {"avatar": saved["url"], "avatar_id": identifier}})
        if previous is None:
            raise HTTPException(401, "Please sign in again.")
    except Exception:
        await run_in_threadpool(delete_avatar, identifier)
        raise
    background.add_task(delete_avatar, previous.get("avatar_id"))
    return {"avatar": saved["url"]}


@router.delete("/avatar")
async def remove_avatar(background: BackgroundTasks, authenticated=Depends(signed_in), db=Depends(mongo)):
    previous = await replace_avatar(db, authenticated[0], {"$unset": {"avatar": "", "avatar_id": ""}})
    if previous is None:
        raise HTTPException(401, "Please sign in again.")
    background.add_task(delete_avatar, previous.get("avatar_id"))
    return {"avatar": None}
