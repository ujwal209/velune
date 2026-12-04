import asyncio
import hashlib
import json
import logging
import os
import time
from html import escape
from uuid import uuid4

from fastapi import HTTPException
from pymongo.errors import PyMongoError

from auth import mongo
from auth_mail import deliver_message, relay_settings
from mail_templates import item_table, message, order_email, store_url

logger = logging.getLogger(__name__)

SCHEMA = """
    CREATE TABLE IF NOT EXISTS email_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1), recipients TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS email_campaigns (
        id TEXT PRIMARY KEY, promotion_id INTEGER NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL,
        subscribers INTEGER NOT NULL, staff INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS email_outbox (
        event_key TEXT PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, text_body TEXT NOT NULL,
        html_body TEXT NOT NULL, kind TEXT NOT NULL, campaign_id TEXT, status TEXT NOT NULL DEFAULT 'queued',
        attempts INTEGER NOT NULL DEFAULT 0, available_at REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS email_pending ON email_outbox(status, available_at);
    CREATE INDEX IF NOT EXISTS email_campaign_status ON email_outbox(campaign_id, status);
"""


def recipients(connection):
    stored = connection.execute("SELECT recipients FROM email_settings WHERE id = 1").fetchone()
    if stored:
        return json.loads(stored["recipients"])
    default = os.getenv("ADMIN_NOTIFICATION_EMAILS") or os.getenv("ADMIN_EMAIL") or "owner@velune.app"
    return list(dict.fromkeys(part.strip().lower() for part in default.split(",") if part.strip()))


def queue(connection, event_key, recipient, email, *, kind="order", campaign_id=None):
    subject, text_body, html_body = email
    connection.execute(
        """INSERT OR IGNORE INTO email_outbox
           (event_key, recipient, subject, text_body, html_body, kind, campaign_id) VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (event_key, recipient, subject, text_body, html_body, kind, campaign_id),
    )


def staff_order_addresses(db):
    try:
        rows = db.velune_admins.find({"$or": [{"_id": "owner"}, {"status": "active"}]}, {"email": 1})
        return {row["email"] for row in rows}
    except PyMongoError:
        logger.warning("Could not read staff email recipients. Using configured notification addresses.")
        return set()


def queue_order(connection, receipt, customer, reason=None, *, staff=()):
    prefix = f'{receipt["id"]}:{"cancelled" if reason is not None else "placed"}'
    if customer:
        queue(connection, prefix + ":customer", customer, order_email(receipt, reason=reason))
    staff_copy = order_email(receipt, staff=True, reason=reason)
    for email in sorted(set(recipients(connection)).union(staff)):
        if email != customer:
            queue(connection, prefix + ":staff:" + email, email, staff_copy)


def queue_low_stock(connection, slug, name, option, removed):
    row = connection.execute("SELECT stock FROM inventory WHERE slug = ? AND option = ?", (slug, option)).fetchone()
    if row is None or removed <= 0:
        return
    stock = row["stock"]
    if not (stock <= 3 < stock + removed or stock == 0 < stock + removed):
        return
    title = "Out of stock" if stock == 0 else "Low stock"
    intro = f"{name} ({option}) has {stock} remaining."
    path = "/admin/inventory"
    branded = message(title, intro, action=("Open inventory", path))
    event = f"stock:{uuid4()}"
    for recipient in recipients(connection):
        queue(connection, event + ":" + recipient, recipient, (title, intro + "\n" + store_url() + path, branded), kind="stock")


def queue_delivery(connection, receipt, customer, event, *, note=None):
    if not customer:
        return
    reference = receipt["id"][:8].upper()
    title = f"Delivery update for order #{reference}"
    lines = [receipt["status"]]
    if receipt.get("expected_delivery_date"):
        lines.append("Expected delivery: " + receipt["expected_delivery_date"])
    if note:
        lines.append(note)
    tracking = receipt.get("tracking", {})
    if tracking.get("number"):
        lines.append("Tracking: " + " · ".join(filter(None, [tracking.get("carrier"), tracking["number"]])))
    path = "/orders/" + receipt["id"]
    body = "".join(f"<p>{escape(line)}</p>" for line in lines) + item_table(receipt["items"])
    queue(connection, f'{receipt["id"]}:delivery:{event}', customer,
          (title, "\n".join([*lines, store_url() + path]), message(title, "Here’s the latest on your Velune order.", content=body,
                                                                  action=("Track your order", path))), kind="delivery")


def claim(connection, now):
    return connection.execute(
        """UPDATE email_outbox SET status = 'sending', attempts = attempts + 1, available_at = ?
           WHERE event_key = (
               SELECT event_key FROM email_outbox
               WHERE status IN ('queued', 'sending') AND available_at <= ?
               ORDER BY available_at, rowid LIMIT 1
           ) RETURNING *""",
        (now + 120, now),
    ).fetchone()


def send_next(database):
    try:
        relay = relay_settings()
    except HTTPException:
        return False
    now = time.time()
    with database(write=True) as connection:
        # Jobs whose last attempt was interrupted still have a bounded retry count.
        connection.execute("""UPDATE email_outbox SET status = 'failed'
                              WHERE status = 'sending' AND attempts >= 4 AND available_at <= ?""", (now,))
        job = claim(connection, now)
    if not job:
        return False

    status = "queued"
    try:
        unsubscribed = job["kind"] == "marketing" and not mongo().velune_users.find_one(
            {"_id": job["recipient"], "marketing_opt_in": True, "verified_at": {"$exists": True}}, {"_id": 1},
        )
        if unsubscribed:
            status = "skipped"
        else:
            identifier = hashlib.sha256(job["event_key"].encode()).hexdigest()
            accepted = deliver_message(relay, job["recipient"], job["subject"], job["text_body"],
                                       job["html_body"], identifier=identifier)
            status = "sent" if accepted else "queued"
    except Exception as error:
        logger.warning("Email processing failed (%s).", type(error).__name__)
    if status == "queued" and job["attempts"] >= 4:
        status = "failed"
    with database(write=True) as connection:
        connection.execute(
            "UPDATE email_outbox SET status = ?, available_at = ? WHERE event_key = ? AND attempts = ?",
            (status, time.time() + 30 * 2 ** (job["attempts"] - 1), job["event_key"], job["attempts"]),
        )
    return True


async def email_worker(database, stop):
    while not stop.is_set():
        try:
            had_work = await asyncio.to_thread(send_next, database)
        except Exception as error:
            logger.warning("Email queue is temporarily unavailable (%s).", type(error).__name__)
            had_work = False
        try:
            await asyncio.wait_for(stop.wait(), timeout=.35 if had_work else 2)
        except TimeoutError:
            continue
