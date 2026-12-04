import os
from concurrent.futures import ThreadPoolExecutor, wait
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError

from mail_templates import store_url

LOCAL_IMAGES = Path(__file__).resolve().parent.parent / "frontend" / "public" / "images"
MAX_BYTES = 700_000
IMAGE_POOL = ThreadPoolExecutor(max_workers=8, thread_name_prefix="receipt-thumb")


def encode_thumbnail(source):
    with Image.open(source) as image:
        if image.width * image.height > 20_000_000:
            return None
        crop = ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"), (112, 128))
        encoded = BytesIO()
        crop.save(encoded, format="JPEG", quality=86)
        return encoded.getvalue()


def remote_image(url):
    try:
        with httpx.stream("GET", url, follow_redirects=False, timeout=httpx.Timeout(2, connect=1)) as response:
            if not response.is_success or not response.headers.get("content-type", "").startswith("image/"):
                return None
            data = bytearray()
            for chunk in response.iter_bytes():
                if len(data) + len(chunk) > MAX_BYTES:
                    return None
                data.extend(chunk)
        return encode_thumbnail(BytesIO(data))
    except (httpx.HTTPError, OSError, ValueError, UnidentifiedImageError, Image.DecompressionBombError):
        return None


def receipt_thumbnails(items):
    photos, pending = {}, {}
    storefront = store_url() if os.getenv("PUBLIC_STORE_URL", "").strip() else None
    cloud = os.getenv("CLOUDINARY_CLOUD_NAME", "").strip()
    upload_prefix = f"/{cloud}/image/upload/"
    for url in {item["image"] for item in items if item.get("image")}:
        parsed = urlsplit(url)
        if url.startswith("/images/") and not parsed.query and not parsed.fragment:
            filename = parsed.path.removeprefix("/images/")
            if filename and "/" not in filename and "\\" not in filename and filename not in {".", ".."}:
                try:
                    photos[url] = encode_thumbnail(LOCAL_IMAGES / filename)
                except FileNotFoundError:
                    if storefront:
                        pending[IMAGE_POOL.submit(remote_image, storefront + parsed.path)] = url
                except (OSError, ValueError, Image.DecompressionBombError):
                    continue
        elif cloud and parsed.scheme == "https" and parsed.netloc == "res.cloudinary.com" and parsed.path.startswith(upload_prefix):
            path = parsed.path.removeprefix(upload_prefix)
            if path and all(part not in {"", ".", ".."} for part in path.split("/")):
                source = f"https://res.cloudinary.com{upload_prefix}c_fill,w_112,h_128,g_auto,f_jpg,q_auto/{path}"
                pending[IMAGE_POOL.submit(remote_image, source)] = url
    if pending:
        ready, remaining = wait(pending, timeout=2)
        for done in ready:
            photos[pending[done]] = done.result()
        for unfinished in remaining:
            unfinished.cancel()
    return photos
