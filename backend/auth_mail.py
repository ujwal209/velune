import logging
import os
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

from mail_templates import code_email

logger = logging.getLogger(__name__)


def relay_settings():
    url = os.getenv("MAIL_RELAY_URL", "")
    key = os.getenv("MAIL_RELAY_KEY", "")
    endpoint = urlsplit(url)
    if endpoint.scheme != "https" or not endpoint.hostname or endpoint.username or endpoint.password or len(key) < 32:
        raise HTTPException(503, "The email relay is temporarily unavailable.")
    return url, key


def deliver_message(relay, email, subject, text, html, *, identifier=None):
    url, key = relay
    headers = {"Authorization": f"Bearer {key}"}
    if identifier:
        headers["Idempotency-Key"] = identifier
    try:
        response = httpx.post(url, headers=headers, json={"to": email, "subject": subject, "text": text, "html": html},
                              timeout=httpx.Timeout(12, connect=4), follow_redirects=False)
        if response.is_success and response.json().get("accepted") is True:
            return True
        logger.warning("Mail relay did not confirm acceptance (HTTP %s).", response.status_code)
    except (httpx.HTTPError, ValueError, AttributeError):
        logger.warning("Mail relay acceptance could not be confirmed.")
    return False


def send_code(relay, email, code, purpose):
    return deliver_message(relay, email, *code_email(code, purpose))
