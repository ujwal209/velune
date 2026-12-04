import asyncio
import hashlib
import json
import logging
import os
import re
import sqlite3
from collections import Counter
from contextlib import asynccontextmanager, contextmanager
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID, uuid4

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, EmailStr, Field, StringConstraints, ValidationError, model_validator
from pymongo.errors import PyMongoError

import assistant_chats
from admin_auth import require_admin, require_owner, require_permission, router as admin_router
from admin_media import router as admin_media_router
from admin_reporting import sales_report
from product_workbook import workbook_products
from addressing import normalize_postcode, normalized_name, postcode_error, subdivisions, router as address_router
from geocoding import router as geocoding_router
from auth import client_address, mongo, phone_number, router as auth_router, signed_in
from catalog import PRODUCTS
from catalog_assistant import ORDER_REFERENCE, RECOMMENDATION, ask_catalog, check_limit, is_order_question, markdown_text, navigation_reply, shopping_context, shopping_reply
from customer_media import router as customer_media_router
from mail_templates import promo_email
from store_mail import SCHEMA as MAIL_SCHEMA, email_worker, queue, queue_delivery, queue_low_stock, queue_order, recipients, staff_order_addresses
from markets import MARKETS, REQUIRED_REGIONS, market_for, market_list, market_price
from promotions import PromotionInput, promotion_dict, promotion_discount
from receipt_images import receipt_thumbnails
from receipts import order_receipt_pdf

load_dotenv(Path(__file__).with_name(".env"))

logger = logging.getLogger(__name__)
DATABASE = Path(os.environ.get("STORE_DB_PATH", Path(__file__).with_name("store.sqlite3")))


@contextmanager
def database(*, write=False):
    connection = sqlite3.connect(DATABASE, timeout=10, isolation_level=None)
    connection.row_factory = sqlite3.Row
    try:
        if write:
            connection.execute("BEGIN IMMEDIATE")
        yield connection
        if write:
            connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


@asynccontextmanager
async def lifespan(_app):
    with database() as connection:
        connection.executescript("""
            CREATE TABLE IF NOT EXISTS inventory (
                slug TEXT NOT NULL, option TEXT NOT NULL, stock INTEGER NOT NULL,
                PRIMARY KEY (slug, option), CHECK (stock >= 0)
            );
            CREATE TABLE IF NOT EXISTS product_settings (
                slug TEXT PRIMARY KEY, details TEXT NOT NULL, active INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL COLLATE NOCASE UNIQUE
            );
            CREATE TABLE IF NOT EXISTS promotions (
                id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE,
                kind TEXT NOT NULL, value INTEGER NOT NULL, min_subtotal INTEGER NOT NULL,
                max_uses INTEGER, starts_at REAL, ends_at REAL, active INTEGER NOT NULL,
                used INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS delivery_markets (
                country TEXT PRIMARY KEY, enabled INTEGER NOT NULL, regions TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS store_migrations (name TEXT PRIMARY KEY);
            CREATE TABLE IF NOT EXISTS homepage_settings (id INTEGER PRIMARY KEY CHECK (id = 1), settings TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS auth_appearance (id INTEGER PRIMARY KEY CHECK (id = 1), settings TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS orders (
                id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
                request_hash TEXT NOT NULL, receipt TEXT NOT NULL, delivery TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS customer_orders (
                order_id TEXT PRIMARY KEY REFERENCES orders(id),
                email TEXT NOT NULL,
                receipt_pdf BLOB NOT NULL
            );
            CREATE INDEX IF NOT EXISTS customer_order_owner ON customer_orders(email);
        """)
        connection.executescript(MAIL_SCHEMA)
        connection.executescript(assistant_chats.SCHEMA)
    with database(write=True) as connection:
        if connection.execute("INSERT OR IGNORE INTO store_migrations VALUES ('category_icons')").rowcount:
            if "icon" not in {row["name"] for row in connection.execute("PRAGMA table_info(categories)")}:
                connection.execute("ALTER TABLE categories ADD COLUMN icon TEXT NOT NULL DEFAULT 'auto'")
        category_migration = connection.execute("INSERT OR IGNORE INTO store_migrations VALUES ('initial_categories')")
        if category_migration.rowcount:
            connection.executemany(
                "INSERT OR IGNORE INTO categories (name) VALUES (?)",
                [(name,) for name in dict.fromkeys(item["category"] for item in configured_catalog(connection).values())],
            )
        migration = connection.execute("INSERT OR IGNORE INTO store_migrations VALUES ('initial_promotion')")
        if migration.rowcount:
            connection.execute(
                """INSERT OR IGNORE INTO promotions (code, kind, value, min_subtotal, active)
                   VALUES ('VELUNE10', 'percent', 10, 0, 1)"""
            )
        connection.executemany(
            "INSERT OR IGNORE INTO inventory (slug, option, stock) VALUES (?, ?, ?)",
            [
                (item["slug"], option, item["initial_stock"])
                for item in PRODUCTS.values()
                if not connection.execute('SELECT 1 FROM product_settings WHERE slug = ?', (item['slug'],)).fetchone()
                for option in item["options"]
            ],
        )
    if os.getenv("EMAIL_WORKER_DISABLED") == "1":
        yield
        return
    stop = asyncio.Event()
    worker = asyncio.create_task(email_worker(database, stop))
    try:
        yield
    finally:
        stop.set()
        await worker


app = FastAPI(title="Velune Store API", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(admin_router)
app.include_router(admin_media_router)
app.include_router(address_router)
app.include_router(geocoding_router)
app.include_router(customer_media_router)
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


@app.middleware("http")
async def auth_no_store(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(("/api/auth/", "/api/admin/", "/api/me/", "/api/orders")):
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, error: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"detail": [{"loc": issue["loc"], "msg": issue["msg"]} for issue in error.errors()]},
    )


@app.exception_handler(PyMongoError)
async def database_error(_request: Request, error: PyMongoError):
    logger.warning("Account database operation failed (%s).", type(error).__name__)
    return JSONResponse(status_code=503, content={"detail": "Accounts are temporarily unavailable."})


class CartLine(BaseModel):
    slug: ShortText
    option: ShortText
    quantity: int = Field(strict=True, ge=1, le=10)


class Basket(BaseModel):
    items: list[CartLine] = Field(min_length=1, max_length=40)
    promo: str = Field(default="", max_length=30)
    country: str = Field(default="IN", pattern=r"^[A-Z]{2}$")


class DeliveryFields(BaseModel):
    name: ShortText
    address: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=240)]
    city: ShortText
    state: str = Field(default="", max_length=120)
    postcode: str = Field(default="", max_length=24)
    house: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    building: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    landmark: Annotated[str, StringConstraints(strip_whitespace=True, max_length=180)] | None = None
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] | None = None


class Delivery(DeliveryFields):
    email: EmailStr


class AddressInput(DeliveryFields):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    country: str = Field(pattern=r"^[A-Z]{2}$")


class Checkout(Basket):
    delivery: Delivery
    payment: Literal["pay_on_delivery"]
    request_id: UUID
    expected_total: int | None = Field(default=None, strict=True, ge=0)


@app.get("/api/health", tags=["health"])
def health() -> dict[str, str]:
    return {"status": "ok"}


def delivery_rules(connection):
    return {row["country"]: {"enabled": bool(row["enabled"]), "regions": json.loads(row["regions"])}
            for row in connection.execute("SELECT * FROM delivery_markets")}


def check_delivery(connection, country, region=None):
    rule = delivery_rules(connection).get(country)
    if rule and not rule["enabled"]:
        raise HTTPException(422, "Velune does not currently deliver to this country.")
    if rule and rule["regions"] and region is not None:
        if normalized_name(region) not in {normalized_name(item) for item in rule["regions"]}:
            raise HTTPException(422, "Velune does not currently deliver to this state or region.")


@app.get("/api/markets")
def markets():
    with database() as connection:
        rules = delivery_rules(connection)
    return [{**market, "delivery_enabled": rules.get(market["code"], {}).get("enabled", True),
             "delivery_regions": rules.get(market["code"], {}).get("regions", [])} for market in market_list()]


class DeliveryMarketUpdate(BaseModel):
    enabled: bool
    regions: list[ShortText] = Field(default_factory=list, max_length=120)


@app.patch("/api/admin/delivery-markets/{country}", dependencies=[Depends(require_permission("orders"))])
def update_delivery_market(country: str, update: DeliveryMarketUpdate):
    market_for(country)
    regions = list({normalized_name(region): region for region in update.regions}.values())
    with database(write=True) as connection:
        connection.execute(
            "INSERT INTO delivery_markets VALUES (?, ?, ?) ON CONFLICT(country) DO UPDATE SET enabled=excluded.enabled, regions=excluded.regions",
            (country, update.enabled, json.dumps(regions)),
        )
    return {"country": country, "enabled": update.enabled, "regions": regions}


@app.get("/api/admin/delivery-markets", dependencies=[Depends(require_permission("orders", "reports", "marketing"))])
def admin_delivery_markets():
    regions = subdivisions()
    return [
        {**market, "region_options": sorted(name for code, name in regions.items() if code.startswith(market["code"] + "."))}
        for market in markets()
    ]


def configured_catalog(connection):
    items = {slug: {**item, "active": True} for slug, item in PRODUCTS.items()}
    for row in connection.execute("SELECT slug, details, active FROM product_settings"):
        slug = row["slug"]
        details = json.loads(row["details"])
        if details.get("deleted"):
            items.pop(slug, None)
        else:
            items[slug] = {**items.get(slug, {}), **details, "slug": slug, "active": bool(row["active"])}
    return items


def catalog_with_stock(connection, *, include_hidden=False):
    stock = {(row["slug"], row["option"]): row["stock"]
             for row in connection.execute("SELECT slug, option, stock FROM inventory")}
    return [
        {
            **{key: value for key, value in item.items() if key not in ("options", "initial_stock", "active")},
            **({"active": item["active"]} if include_hidden else {}),
            "variants": [{"name": option, "stock": stock.get((item["slug"], option), 0)}
                         for option in item["options"]],
        }
        for item in configured_catalog(connection).values() if include_hidden or item["active"]
    ]


@app.get("/api/products")
def products():
    with database() as connection:
        return catalog_with_stock(connection)


class CatalogQuestion(BaseModel):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=420)]
    country: str = Field(default="IN", pattern=r"^[A-Z]{2}$")
    focus: str | None = Field(default=None, max_length=80)
    order_focus: UUID | None = None
    chat_id: UUID | None = None
    topic: Literal['bag', 'favourites'] | None = None
    bag: list[CartLine] = Field(default_factory=list, max_length=100)
    saved: list[Annotated[str, StringConstraints(max_length=80)]] = Field(default_factory=list, max_length=100)
    prior_questions: list[Annotated[str, StringConstraints(max_length=420)]] = Field(default_factory=list, max_length=4)


async def storefront_answer(body, request, user=None, history=None):
    check_limit(client_address(request))
    recommendation = RECOMMENDATION.search(body.question)
    if not recommendation and is_order_question(body.question, body.order_focus):
        if not user:
            return {"answer": "Sign in to see **your orders**, check delivery progress or download a receipt.",
                    "products": [], "links": ["sign-in"], "source": "store"}
        return await run_in_threadpool(assistant_orders, body, user["_id"])
    market = market_for(body.country)
    with database() as connection:
        catalog = catalog_with_stock(connection)
    context = shopping_context(catalog, market, body.bag, body.saved)
    reply = shopping_reply(body.question, context, market, user, body.topic)
    if not reply and not recommendation:
        reply = navigation_reply(body.question)
    if reply:
        return reply
    if user and recommendation:
        context["recent_purchase_categories"] = await run_in_threadpool(purchase_categories, user["_id"], catalog)
    context['recent_shopping_questions'] = history if history is not None else body.prior_questions
    return await ask_catalog(catalog, market, body.question, body.focus, context)


def purchase_categories(owner, catalog):
    categories = {item["slug"]: item["category"] for item in catalog}
    with database() as connection:
        rows = connection.execute(
            """SELECT orders.receipt FROM customer_orders JOIN orders ON orders.id = order_id
               WHERE customer_orders.email = ? ORDER BY orders.rowid DESC LIMIT 24""", (owner,),
        ).fetchall()
    counts = Counter()
    for row in rows:
        receipt = json.loads(row["receipt"])
        if receipt.get("fulfillment") == "cancelled":
            continue
        counts.update(categories[line["slug"]] for line in receipt["items"] if line["slug"] in categories)
    return [name for name, _ in counts.most_common(6)]


@app.post("/api/catalog/assistant")
async def catalog_question(body: CatalogQuestion, request: Request):
    return await storefront_answer(body, request)


@app.post("/api/me/assistant")
async def customer_assistant(body: CatalogQuestion, request: Request, authenticated=Depends(signed_in)):
    user = authenticated[0]
    chat_id = str(body.chat_id) if body.chat_id else None
    history = None
    if chat_id:
        with database() as connection:
            connection.execute("BEGIN")
            assistant_chats.require_chat(connection, user["_id"], chat_id)
            history = assistant_chats.recent_shopping_questions(connection, chat_id)
    answer = await storefront_answer(body, request, user, history)
    if not chat_id:
        return answer
    with database(write=True) as connection:
        return assistant_chats.save_turn(connection, user["_id"], chat_id, body.question, body.country, answer)


@app.get("/api/me/assistant/chats")
def assistant_chat_list(authenticated=Depends(signed_in)):
    with database() as connection:
        return assistant_chats.list_chats(connection, authenticated[0]["_id"])


@app.post("/api/me/assistant/chats", status_code=201)
def assistant_chat_create(authenticated=Depends(signed_in)):
    with database(write=True) as connection:
        return assistant_chats.create_chat(connection, authenticated[0]["_id"])


@app.get("/api/me/assistant/chats/{chat_id}")
def assistant_chat_history(chat_id: UUID, authenticated=Depends(signed_in)):
    with database() as connection:
        connection.execute('BEGIN')
        chat = assistant_chats.require_chat(connection, authenticated[0]["_id"], str(chat_id))
        return {**chat, "replies": assistant_chats.read_turns(connection, chat["id"])}


@app.delete("/api/me/assistant/chats/{chat_id}")
def assistant_chat_delete(chat_id: UUID, authenticated=Depends(signed_in)):
    with database(write=True) as connection:
        assistant_chats.delete_chat(connection, authenticated[0]["_id"], str(chat_id))
    return {"id": str(chat_id)}


def price_basket(connection, basket, *, include_images=False):
    market = market_for(basket.country)
    check_delivery(connection, basket.country)
    quantities = Counter()
    for line in basket.items:
        quantities[line.slug, line.option] += line.quantity

    catalog = configured_catalog(connection)
    lines = []
    for (slug, option), quantity in quantities.items():
        item = catalog.get(slug)
        if not item or not item["active"] or option not in item["options"] or quantity > 10:
            raise HTTPException(422, "Choose a valid product option and quantity.")
        stock = connection.execute(
            "SELECT stock FROM inventory WHERE slug = ? AND option = ?", (slug, option)
        ).fetchone()
        if not stock or quantity > stock["stock"]:
            raise HTTPException(409, f"{item['name']} ({option}) has insufficient stock.")
        lines.append({
            "slug": slug, "name": item["name"], "option": option, "quantity": quantity,
            "unit_price": market_price(item["price"], market),
            **({"image": item["image"]} if include_images and item.get("image") else {}),
        })

    subtotal = sum(line["unit_price"] * line["quantity"] for line in lines)
    promo = basket.promo.strip().upper()
    discount = promotion_discount(connection, promo, subtotal, market) if promo else 0
    shipping = 0 if subtotal >= market["free_from"] else market["shipping"]
    return {
        "items": lines, "subtotal": subtotal, "discount": discount, "shipping": shipping,
        "total": subtotal - discount + shipping, "country": basket.country,
        "currency": market["currency"], "pricing_version": 2, "promo_code": promo or None,
    }


def read_receipt(saved, *, admin=False):
    receipt = json.loads(saved)
    if receipt.get('status') == 'Demo order placed':
        receipt['status'] = 'Order placed'
    if not admin:
        receipt.pop('reviewed', None)
        receipt.pop('timeline', None)
    if receipt.get("pricing_version") == 2:
        return receipt
    # Prior demo sales were stored in whole INR. Keep their original currency.
    for name in ("subtotal", "discount", "shipping", "total"):
        receipt[name] *= 100
    for line in receipt["items"]:
        line["unit_price"] *= 100
    return {**receipt, "country": "IN", "pricing_version": 2}


@app.post("/api/quote")
def quote(basket: Basket):
    with database() as connection:
        return price_basket(connection, basket)


def checkout_fingerprint(checkout):
    # Keep the field order and serialization of the original checkout payload for existing retries.
    payload = json.loads(checkout.model_dump_json())
    submitted = payload["delivery"]
    delivery = {field: submitted[field] for field in ("name", "email", "address", "city", "state", "postcode")}
    for field in ("house", "building", "landmark", "phone"):
        if field in checkout.delivery.model_fields_set:
            delivery[field] = submitted[field]
    payload["delivery"] = delivery
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(encoded.encode()).hexdigest()


def prior_checkout(connection, request_id, email, fingerprints):
    existing = connection.execute(
        """SELECT request_hash, receipt, customer_orders.email FROM orders
           LEFT JOIN customer_orders ON order_id = orders.id WHERE request_id = ?""", (request_id,),
    ).fetchone()
    if not existing:
        return None
    if existing["email"] != email or existing["request_hash"] not in fingerprints:
        raise HTTPException(409, "The checkout changed. Please start a new checkout.")
    return read_receipt(existing["receipt"])


@app.post("/api/orders", status_code=201)
def place_order(checkout: Checkout, authenticated=Depends(signed_in), db=Depends(mongo)):
    email = authenticated[0]["_id"]
    if str(checkout.delivery.email).lower() != email:
        raise HTTPException(422, "Use the verified email on your account.")
    market = market_for(checkout.country)
    original_fingerprint = checkout_fingerprint(checkout)
    normalize_delivery(checkout.country, checkout.delivery)

    request_id = str(checkout.request_id)
    fingerprint = checkout_fingerprint(checkout)
    fingerprints = (fingerprint, original_fingerprint)
    with database() as connection:
        existing = prior_checkout(connection, request_id, email, fingerprints)
        if existing:
            return existing
        check_delivery(connection, checkout.country, checkout.delivery.state)
        preliminary = price_basket(connection, checkout, include_images=True)
        if checkout.expected_total is not None and preliminary["total"] != checkout.expected_total:
            raise HTTPException(409, "The total changed. Refresh the quote before placing your order.")
    thumbnails = receipt_thumbnails(preliminary["items"])
    staff = staff_order_addresses(db)

    with database(write=True) as connection:
        existing = prior_checkout(connection, request_id, email, fingerprints)
        if existing:
            return existing
        check_delivery(connection, checkout.country, checkout.delivery.state)
        priced = price_basket(connection, checkout, include_images=True)
        if checkout.expected_total is not None and priced["total"] != checkout.expected_total:
            raise HTTPException(409, "The total changed. Refresh the quote before placing your order.")
        receipt = {
            **priced, "id": str(uuid4()), "payment": checkout.payment,
            "status": "Order placed", "placed_at": datetime.now(UTC).isoformat(),
        }
        delivery = checkout.delivery.model_dump()
        document = order_receipt_pdf(receipt, delivery, market["name"], thumbnails)
        connection.executemany(
            "UPDATE inventory SET stock = stock - ? WHERE slug = ? AND option = ?",
            [(line["quantity"], line["slug"], line["option"]) for line in receipt["items"]],
        )
        if receipt["promo_code"]:
            connection.execute("UPDATE promotions SET used = used + 1 WHERE code = ?", (receipt["promo_code"],))
        connection.execute(
            "INSERT INTO orders (id, request_id, request_hash, receipt, delivery) VALUES (?, ?, ?, ?, ?)",
            (receipt["id"], request_id, fingerprint, json.dumps(receipt), json.dumps(delivery)),
        )
        connection.execute(
            "INSERT INTO customer_orders (order_id, email, receipt_pdf) VALUES (?, ?, ?)",
            (receipt["id"], email, document),
        )
        queue_order(connection, receipt, email, staff=staff)
        for line in priced['items']:
            queue_low_stock(connection, line['slug'], line['name'], line['option'], line['quantity'])
    return receipt


@app.get("/api/orders/{order_id}")
def find_order(order_id: UUID):
    with database() as connection:
        order = connection.execute(
            """SELECT receipt FROM orders WHERE id = ?
               AND NOT EXISTS (SELECT 1 FROM customer_orders WHERE order_id = orders.id)""",
            (str(order_id),),
        ).fetchone()
    if not order:
        raise HTTPException(404, "Order reference not found.")
    return read_receipt(order["receipt"])


def normalize_delivery(country, address):
    market_for(country)
    if address.model_fields_set.intersection({"house", "building", "landmark", "phone"}):
        if not address.house:
            raise HTTPException(422, "Enter the house or flat number, or the property name.")
        if not address.phone:
            raise HTTPException(422, "Enter a delivery phone number.")
        try:
            address.phone = phone_number(address.phone, country)
        except HTTPException:
            raise HTTPException(422, "Enter a valid delivery phone number, including the area code if needed.") from None
    elif len(address.address) < 5:
        raise HTTPException(422, "Enter the full street address.")
    if country in REQUIRED_REGIONS and not address.state.strip():
        raise HTTPException(422, "Enter a state or region for this delivery address.")
    address.postcode = normalize_postcode(country, address.postcode)
    issue = postcode_error(country, address.postcode)
    if issue:
        raise HTTPException(422, issue)


@app.get("/api/me/addresses")
def saved_addresses(authenticated=Depends(signed_in)):
    user = authenticated[0]
    addresses = user.get("delivery_addresses", [])
    preferred = user.get("default_delivery_address")
    if addresses and not any(item["id"] == preferred for item in addresses):
        preferred = addresses[0]["id"]
    return sorted(({**item, "is_default": item["id"] == preferred} for item in addresses), key=lambda item: not item["is_default"])


@app.post("/api/me/addresses", status_code=201)
def save_address(body: AddressInput, request_id: UUID | None = None, authenticated=Depends(signed_in), db=Depends(mongo)):
    normalize_delivery(body.country, body)
    address = {"id": str(request_id or uuid4()), **body.model_dump()}
    owner = authenticated[0]["_id"]
    result = db.velune_users.update_one(
        {"_id": owner, "delivery_addresses.id": {"$ne": address["id"]}, "delivery_addresses.19": {"$exists": False}},
        {"$push": {"delivery_addresses": address}},
    )
    if not result.matched_count:
        document = db.velune_users.find_one({"_id": owner}, {"delivery_addresses": 1}) or {}
        existing = next((item for item in document.get("delivery_addresses", []) if item["id"] == address["id"]), None)
        if existing == address:
            return existing
        if existing:
            raise HTTPException(409, "This address was already saved. Reload your saved addresses before editing it.")
        raise HTTPException(409, "You can save up to 20 addresses. Remove one and try again.")
    return address


@app.put("/api/me/addresses/{address_id}")
def edit_address(address_id: UUID, body: AddressInput, authenticated=Depends(signed_in), db=Depends(mongo)):
    normalize_delivery(body.country, body)
    address = {"id": str(address_id), **body.model_dump()}
    result = db.velune_users.update_one(
        {"_id": authenticated[0]["_id"], "delivery_addresses.id": str(address_id)},
        {"$set": {"delivery_addresses.$": address}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Address not found.")
    return address


@app.delete("/api/me/addresses/{address_id}")
def remove_address(address_id: UUID, authenticated=Depends(signed_in), db=Depends(mongo)):
    result = db.velune_users.update_one(
        {"_id": authenticated[0]["_id"], "delivery_addresses.id": str(address_id)},
        {"$pull": {"delivery_addresses": {"id": str(address_id)}}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Address not found.")
    return {"id": str(address_id)}


@app.post("/api/me/addresses/{address_id}/default")
def default_address(address_id: UUID, authenticated=Depends(signed_in), db=Depends(mongo)):
    result = db.velune_users.update_one(
        {"_id": authenticated[0]["_id"], "delivery_addresses.id": str(address_id)},
        {"$set": {"default_delivery_address": str(address_id)}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Address not found.")
    return {"id": str(address_id)}


def order_images(receipts, connection):
    """Use the saved purchase photo, with a catalog lookup for older orders."""
    missing = [line for receipt in receipts for line in receipt["items"] if not line.get("image")]
    if missing:
        catalog = configured_catalog(connection)
        for line in missing:
            image = catalog.get(line["slug"], {}).get("image")
            if image:
                line["image"] = image
    return receipts


@app.get("/api/me/orders")
def customer_orders(page: int = 1, authenticated=Depends(signed_in)):
    if not 1 <= page <= 100000:
        raise HTTPException(422, "Invalid order page.")
    with database() as connection:
        rows = connection.execute(
            """SELECT orders.receipt FROM customer_orders JOIN orders ON orders.id = order_id
               WHERE customer_orders.email = ? ORDER BY orders.rowid DESC LIMIT 25 OFFSET ?""",
            (authenticated[0]["_id"], (page - 1) * 24),
        ).fetchall()
        orders = order_images([read_receipt(row["receipt"]) for row in rows[:24]], connection)
    return {"orders": orders, "has_more": len(rows) > 24}


def assistant_orders(body, email):
    question = body.question.casefold()
    reference = ORDER_REFERENCE.search(question)
    product = re.search(r"\border (?:for|with|containing) (?:the )?(.+?)[?.!]*$", question)
    focus = body.order_focus if not re.search(r"\b(?:latest|last|recent|history|all|another)\b", question) else None
    query = """SELECT orders.receipt FROM customer_orders JOIN orders ON orders.id = order_id
               WHERE customer_orders.email = ?"""
    arguments = [email]
    if reference:
        query += " AND orders.id LIKE ?"
        arguments.append(reference[0].lower() + "%")
    elif product:
        query += """ AND EXISTS (SELECT 1 FROM json_each(orders.receipt, '$.items') AS item
                                    WHERE instr(lower(json_extract(item.value, '$.name')), ?) > 0)"""
        arguments.append(product[1].strip())
    elif focus:
        query += " AND orders.id = ?"
        arguments.append(str(focus))
    history = bool(re.search(r"\b(?:history|all (?:of )?(?:my )?orders|(?:recent|my) orders)\b", question))
    with database() as connection:
        rows = connection.execute(query + " ORDER BY orders.rowid DESC LIMIT ?", (*arguments, 4 if history else 2)).fetchall()
        receipts = order_images([read_receipt(row["receipt"]) for row in rows[:3 if history else 1]], connection)
    reply = {"products": [], "links": ["orders"], "source": "store"}
    if not receipts:
        answer = "I couldn’t find an order matching that in your account." if reference or product or focus else "You don’t have any orders yet."
        return {**reply, "answer": answer}
    cards = [{"id": order["id"], "status": order["status"], "placed_at": order.get("placed_at"),
              "currency": order["currency"], "total": order["total"],
              "items": [{"name": item["name"], "image": item.get("image")} for item in order["items"][:3]]}
             for order in receipts]
    if history and not reference:
        answer = "Here are your **most recent orders**. Open **Order history** to see every order."
    elif reference and len(reference[0]) == 8 and len(rows) > 1:
        return {**reply, "answer": "That reference matches more than one order. Enter the full order number or open **Order history**."}
    else:
        receipt = receipts[0]
        answer = f'**Order {receipt["id"][:8].upper()}** · {markdown_text(receipt["status"])}'
        if receipt.get('expected_delivery_date') and receipt.get('fulfillment') not in {'delivered', 'cancelled'}:
            answer += f'\n\n- **Expected delivery** {receipt["expected_delivery_date"]}'
        tracking = receipt.get("tracking")
        if tracking and tracking.get("number"):
            carrier = markdown_text(tracking.get("carrier") or "Courier")
            answer += f'\n\n- **Tracking** {carrier} · {markdown_text(tracking["number"])}'
        elif "track" in question:
            answer += "\n\nTracking details haven’t been added yet."
        if re.search(r"\b(?:receipt|invoice)\b", question):
            answer += "\n\nOpen the order to download your receipt."
        if "cancel" in question:
            stage = receipt.get("fulfillment", "unfulfilled")
            if "cancelled" in FULFILLMENT_TRANSITIONS.get(stage, ()):
                answer += "\n\nOpen the order to request cancellation and enter a reason."
            elif stage != "cancelled":
                answer += "\n\nThis order can no longer be cancelled online."
    return {**reply, "answer": answer, "orders": cards}


def owned_order(connection, order_id, email):
    row = connection.execute(
        """SELECT orders.receipt, orders.delivery, customer_orders.receipt_pdf FROM customer_orders
           JOIN orders ON orders.id = order_id WHERE order_id = ? AND customer_orders.email = ?""",
        (str(order_id), email),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "Order not found.")
    return row


@app.get("/api/me/orders/{order_id}")
def customer_order(order_id: UUID, authenticated=Depends(signed_in)):
    with database() as connection:
        row = owned_order(connection, order_id, authenticated[0]["_id"])
        receipt = order_images([read_receipt(row["receipt"], admin=True)], connection)[0]
    timeline = [{"stage": event["stage"], "at": event["at"]} for event in receipt.pop("timeline", [])]
    receipt.pop("reviewed", None)
    return {**receipt, "delivery": json.loads(row["delivery"]), "progress": timeline}


class CancellationInput(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=320)]


def restock_cancelled_order(connection, receipt):
    connection.executemany(
        "UPDATE inventory SET stock = stock + ? WHERE slug = ? AND option = ?",
        [(line["quantity"], line["slug"], line["option"]) for line in receipt["items"]],
    )


@app.post("/api/me/orders/{order_id}/cancel")
def cancel_customer_order(order_id: UUID, body: CancellationInput, authenticated=Depends(signed_in), db=Depends(mongo)):
    email = authenticated[0]["_id"]
    order_key = str(order_id)
    with database(write=True) as connection:
        row = owned_order(connection, order_id, email)
        receipt = json.loads(row["receipt"])
        stage = receipt.get("fulfillment", "unfulfilled")
        if stage == "cancelled" and receipt.get("cancellation", {}).get("source") == "customer":
            return {"status": receipt["status"]}
        if "cancelled" not in FULFILLMENT_TRANSITIONS[stage]:
            raise HTTPException(409, "This order can no longer be cancelled online.")
        restock_cancelled_order(connection, receipt)
        instant = datetime.now(UTC).isoformat()
        receipt.update(fulfillment="cancelled", status=FULFILLMENT_LABELS["cancelled"], reviewed=False,
                       cancellation={"reason": body.reason, "at": instant, "source": "customer"})
        receipt.setdefault("timeline", []).append({"stage": "cancelled", "at": instant, "by": "Customer"})
        connection.execute("UPDATE orders SET receipt = ? WHERE id = ?", (json.dumps(receipt), order_key))
        queue_order(connection, receipt, email, reason=body.reason, staff=staff_order_addresses(db))
    return {"status": receipt["status"]}


@app.get("/api/me/orders/{order_id}/receipt")
def customer_receipt(order_id: UUID, authenticated=Depends(signed_in)):
    with database() as connection:
        row = owned_order(connection, order_id, authenticated[0]["_id"])
    return Response(
        row["receipt_pdf"], media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="velune-receipt-{order_id}.pdf"',
                 "X-Content-Type-Options": "nosniff"},
    )

ProductSlug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=80)]
ProductCategory = ShortText
ProductImage = Annotated[str, StringConstraints(
    max_length=2048,
    pattern=r"^(?:/images/[A-Za-z0-9_/-]+\.(?:jpe?g|png|webp|avif)|https://res\.cloudinary\.com/[A-Za-z0-9_-]+/image/upload/[A-Za-z0-9_.,%/-]+)$",
)]


class VariantIdentity(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=45)]
    expected: int | None = Field(default=None, strict=True, ge=0, le=100000)


class StockUpdate(VariantIdentity):
    stock: int = Field(strict=True, ge=0, le=100000)


class AuthAppearance(BaseModel):
    layout: Literal["image-left", "image-right", "form-only"] = "image-left"
    image: ProductImage | None = None
    image_alt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    focal_point: Literal["top", "center", "bottom"] = "center"
    heading: Annotated[str, StringConstraints(strip_whitespace=True, max_length=90)] = "The everyday edit"
    caption: Annotated[str, StringConstraints(strip_whitespace=True, max_length=180)] = "Considered pieces for every day."
    show_mobile_image: bool = True


@app.get("/api/auth-appearance")
@app.get("/api/admin/auth-appearance", dependencies=[Depends(require_permission("catalog"))])
def auth_appearance():
    with database() as connection:
        row = connection.execute("SELECT settings FROM auth_appearance WHERE id = 1").fetchone()
    return AuthAppearance.model_validate_json(row["settings"]) if row else AuthAppearance()


@app.put("/api/admin/auth-appearance", dependencies=[Depends(require_permission("catalog"))])
def save_auth_appearance(body: AuthAppearance):
    with database(write=True) as connection:
        connection.execute(
            "INSERT INTO auth_appearance VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET settings = excluded.settings",
            (body.model_dump_json(),),
        )
    return body


class HomepagePromotion(BaseModel):
    enabled: bool = True
    eyebrow: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    action_label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    destination: Literal["auto", "catalog", "offers", "in-stock", "category", "product", "about"] = "auto"
    destination_value: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    image: ProductImage | None = None
    image_alt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""

    @model_validator(mode="after")
    def validate_destination(self):
        if self.destination in {"category", "product"} and not self.destination_value:
            raise ValueError("Choose a product or category for the banner link.")
        if self.destination == "product" and not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", self.destination_value):
            raise ValueError("Choose a valid product for the banner link.")
        return self


HomepageSection = Literal["promotions", "collections", "featured", "services"]


class HomepageSettings(BaseModel):
    layout: Literal["market", "banner", "catalog"] = "market"
    hero: HomepagePromotion = Field(default_factory=HomepagePromotion)
    offer: HomepagePromotion = Field(default_factory=HomepagePromotion)
    collection: HomepagePromotion = Field(default_factory=HomepagePromotion)
    show_collections: bool = True
    show_featured: bool = True
    featured_count: int = Field(default=3, strict=True, ge=2, le=8)
    section_order: list[HomepageSection] = Field(default_factory=list, max_length=4)
    category_tiles: dict[ProductCategory, HomepagePromotion] = Field(default_factory=dict, max_length=100)
    collections_title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    collections_eyebrow: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    featured_title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    show_services: bool = True
    shortcuts: dict[Literal["delivery", "orders", "favourites"], HomepagePromotion] = Field(default_factory=dict)
    collections_link: HomepagePromotion = Field(default_factory=HomepagePromotion)
    category_order: list[ProductCategory] = Field(default_factory=list, max_length=100)
    featured_link: HomepagePromotion = Field(default_factory=HomepagePromotion)
    featured_products: list[ProductSlug] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def validate_sections(self):
        if self.section_order and set(self.section_order) != {"promotions", "collections", "featured", "services"}:
            raise ValueError("Include each homepage section once in the custom order.")
        for entries in (self.category_order, self.featured_products):
            if len(entries) != len(set(entries)):
                raise ValueError("Include each category or featured product only once.")
        return self


@app.get("/api/homepage")
@app.get("/api/admin/homepage", dependencies=[Depends(require_permission("catalog"))])
def homepage_settings():
    with database() as connection:
        row = connection.execute("SELECT settings FROM homepage_settings WHERE id = 1").fetchone()
    return HomepageSettings.model_validate_json(row["settings"]) if row else HomepageSettings()


@app.put("/api/admin/homepage", dependencies=[Depends(require_permission("catalog"))])
def save_homepage(body: HomepageSettings):
    with database(write=True) as connection:
        connection.execute(
            "INSERT INTO homepage_settings VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET settings = excluded.settings",
            (body.model_dump_json(),),
        )
    return body


class ProductPhoto(BaseModel):
    url: ProductImage
    alt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    caption: Annotated[str, StringConstraints(strip_whitespace=True, max_length=240)] = ""


class ProductUpdate(BaseModel):
    name: ShortText
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)]
    price: int = Field(strict=True, ge=1, le=10000000)
    previous_price: int | None = Field(default=None, strict=True, ge=1, le=10000000)
    active: bool
    category: ProductCategory | None = None
    image: ProductImage | None = None
    images: list[ProductImage] | None = Field(default=None, max_length=8)
    photo_details: list[ProductPhoto] | None = Field(default=None, max_length=8)
    show_on_home: bool = True
    homepage_priority: int = Field(default=0, strict=True, ge=0, le=100)
    materials_and_care: Annotated[str, StringConstraints(strip_whitespace=True, max_length=800)] = ""
    fit_notes: Annotated[str, StringConstraints(strip_whitespace=True, max_length=800)] = ""
    expected_active: bool | None = None
    alt: ShortText | None = None
    color: ShortText | None = None
    color_hex: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^#[0-9A-Fa-f]{6}$")] | None = None
    color_group: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")] | None = None
    badge: Literal["New", "Sale", "Bestseller"] | None = None
    variants: list[StockUpdate] = Field(min_length=1, max_length=30)
    removed_variants: list[VariantIdentity] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def validate_product(self):
        if self.previous_price is not None and self.previous_price <= self.price:
            raise ValueError("Compare-at price must be higher than the selling price.")
        names = [variant.name.casefold() for variant in self.variants]
        if len(names) != len(set(names)):
            raise ValueError("Variant names must be unique.")
        return self


class ProductCreate(ProductUpdate):
    slug: ProductSlug
    category: ProductCategory
    image: Annotated[str, StringConstraints(
        max_length=2048,
        pattern=r"^https://res\.cloudinary\.com/[A-Za-z0-9_-]+/image/upload/[A-Za-z0-9_.,%/-]+$",
    )]
    alt: ShortText
    color: ShortText


def category_name(connection, value):
    found = connection.execute("SELECT name FROM categories WHERE name = ?", (value,)).fetchone()
    if found is None:
        raise HTTPException(422, "Choose an existing category.")
    return found["name"]


def store_product(connection, slug, update, original):
    details = {
        **original,
        **update.model_dump(exclude={"slug", "active", "expected_active", "variants", "removed_variants", "photo_details"}, exclude_unset=True),
        "options": [variant.name for variant in update.variants],
    }
    details.pop("active", None)
    image = details.get("image")
    if update.images is not None:
        details["images"] = list(dict.fromkeys([image, *update.images])) if image else list(dict.fromkeys(update.images))
        details["images"] = details["images"][:8]
    elif image != original.get("image"):
        details["images"] = [image] if image else []
    gallery = list(dict.fromkeys([image, *(details.get("images") or [])]))
    if update.photo_details is not None:
        supplied = {photo.url: photo.model_dump() for photo in update.photo_details}
        if len(supplied) != len(update.photo_details) or not supplied.keys() <= set(gallery):
            raise HTTPException(422, "Photo descriptions must match unique photos in the gallery.")
    else:
        supplied = {photo["url"]: photo for photo in original.get("photo_details", [])}
        if image in supplied and update.alt:
            supplied[image] = {**supplied[image], "alt": update.alt}
    if image in supplied and supplied[image]["alt"]:
        details["alt"] = supplied[image]["alt"]
    if supplied or "photo_details" in details:
        details["photo_details"] = [supplied[url] for url in gallery if url in supplied]
    details["category"] = category_name(connection, details["category"])
    connection.execute(
        """INSERT INTO product_settings (slug, details, active) VALUES (?, ?, ?)
           ON CONFLICT(slug) DO UPDATE SET details = excluded.details, active = excluded.active""",
        (slug, json.dumps(details), update.active),
    )


def admin_product_record(connection, slug):
    for item in catalog_with_stock(connection, include_hidden=True):
        if item["slug"] == slug:
            return item
    raise HTTPException(404, "Product not found.")


@app.get("/api/admin/products", dependencies=[Depends(require_permission("catalog"))])
def admin_products():
    with database() as connection:
        return catalog_with_stock(connection, include_hidden=True)


@app.get("/api/admin/products/{slug}", dependencies=[Depends(require_permission("catalog"))])
def get_admin_product(slug: ProductSlug):
    with database() as connection:
        return admin_product_record(connection, slug)


@app.post("/api/admin/products", status_code=201, dependencies=[Depends(require_permission("catalog"))])
def create_product(product: ProductCreate):
    with database(write=True) as connection:
        insert_product(connection, product)
        return admin_product_record(connection, product.slug)


def insert_product(connection, product):
    reserved = connection.execute("SELECT 1 FROM product_settings WHERE slug = ?", (product.slug,)).fetchone()
    if reserved or product.slug in PRODUCTS or product.slug == 'new':
        raise HTTPException(409, "This product slug is already in use or retired.")
    if product.removed_variants or any(variant.expected is not None for variant in product.variants):
        raise HTTPException(422, "New products require new variants.")
    store_product(connection, product.slug, product, {"previous_price": None, "badge": None})
    connection.executemany(
        "INSERT INTO inventory (slug, option, stock) VALUES (?, ?, ?)",
        [(product.slug, variant.name, variant.stock) for variant in product.variants],
    )


@app.post("/api/admin/product-import", dependencies=[Depends(require_permission("catalog"))])
async def import_products(request: Request, commit: bool = False):
    if request.headers.get("content-type") != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
        raise HTTPException(422, "Choose an .xlsx workbook.")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > 2 * 1024 * 1024:
            raise HTTPException(413, "The workbook must be 2 MB or smaller.")
        content.extend(chunk)
    return await run_in_threadpool(apply_product_import, bytes(content), commit)


def apply_product_import(content, commit):
    try:
        rows, errors = workbook_products(content)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    products = []
    with database(write=commit) as connection:
        for number, details, variants in rows.values():
            try:
                product = ProductCreate.model_validate({**details, "variants": variants})
                if product.slug in PRODUCTS or product.slug == "new" or connection.execute(
                    "SELECT 1 FROM product_settings WHERE slug = ?", (product.slug,),
                ).fetchone():
                    raise HTTPException(409, "This slug is already in use or retired.")
                category_name(connection, product.category)
                products.append(product)
            except ValidationError as error:
                issue = error.errors()[0]
                field = ".".join(map(str, issue["loc"])) or "product"
                errors.append({"row": number, "message": field + " — " + issue["msg"]})
            except HTTPException as error:
                errors.append({"row": number, "message": error.detail})
        if commit and not errors:
            for product in products:
                insert_product(connection, product)
    return {"products": len(products), "variants": sum(len(product.variants) for product in products),
            "imported": len(products) if commit and not errors else 0,
            "errors": sorted(errors, key=lambda error: error["row"])}


def update_variants(connection, slug, original_options, update):
    existing = set(original_options)
    removed = {variant.name for variant in update.removed_variants}
    retained = {variant.name for variant in update.variants if variant.expected is not None}
    added = {variant.name for variant in update.variants if variant.expected is None}
    if (removed & retained or existing != (removed | retained) or existing & added
            or len(removed) != len(update.removed_variants)):
        raise HTTPException(409, "The product options changed. Reload before editing again.")

    for variant in update.removed_variants:
        cursor = connection.execute(
            "DELETE FROM inventory WHERE slug = ? AND option = ? AND stock = ?",
            (slug, variant.name, variant.expected),
        )
        if not cursor.rowcount:
            raise HTTPException(409, "Stock changed while you were editing. Reload before saving again.")
    for variant in update.variants:
        if variant.expected is None:
            connection.execute(
                "INSERT INTO inventory (slug, option, stock) VALUES (?, ?, ?)",
                (slug, variant.name, variant.stock),
            )
        elif variant.stock != variant.expected:
            cursor = connection.execute(
                "UPDATE inventory SET stock = ? WHERE slug = ? AND option = ? AND stock = ?",
                (variant.stock, slug, variant.name, variant.expected),
            )
            if not cursor.rowcount:
                raise HTTPException(409, "Stock changed while you were editing. Reload before saving again.")


@app.patch("/api/admin/products/{slug}", dependencies=[Depends(require_permission("catalog"))])
def update_product(slug: ProductSlug, update: ProductUpdate):
    with database(write=True) as connection:
        item = configured_catalog(connection).get(slug)
        if item is None:
            raise HTTPException(404, "Product not found.")
        if update.expected_active is not None and update.expected_active != item["active"]:
            raise HTTPException(409, "Publication status changed. Reload this product before saving.")
        if any(field in update.model_fields_set and getattr(update, field) is None for field in ("category", "image", "alt", "color")):
            raise HTTPException(422, "Category, image, image description, and colour are required.")
        update_variants(connection, slug, item["options"], update)
        store_product(connection, slug, update, item)
        if update.active:
            for variant in update.variants:
                if variant.expected is not None:
                    queue_low_stock(connection, slug, update.name, variant.name, variant.expected - variant.stock)
        return admin_product_record(connection, slug)


class PublicationUpdate(BaseModel):
    active: bool
    expected: bool


@app.patch("/api/admin/products/{slug}/publication", dependencies=[Depends(require_permission("catalog"))])
def change_product_publication(slug: ProductSlug, body: PublicationUpdate):
    with database(write=True) as connection:
        product = configured_catalog(connection).get(slug)
        if product is None:
            raise HTTPException(404, "Product not found.")
        if product["active"] != body.active:
            if product["active"] != body.expected:
                raise HTTPException(409, "Publication status changed. Reload the products.")
            connection.execute(
                """INSERT INTO product_settings (slug, details, active) VALUES (?, '{}', ?)
                   ON CONFLICT(slug) DO UPDATE SET active = excluded.active""",
                (slug, body.active),
            )
    return {"active": body.active}


@app.delete("/api/admin/products/{slug}", status_code=204, dependencies=[Depends(require_permission("catalog"))])
def delete_product(slug: ProductSlug):
    with database(write=True) as connection:
        if slug not in configured_catalog(connection):
            raise HTTPException(404, "Product not found.")
        connection.execute(
            """INSERT INTO product_settings (slug, details, active) VALUES (?, '{"deleted": true}', 0)
               ON CONFLICT(slug) DO UPDATE SET details = excluded.details, active = 0""",
            (slug,),
        )
        connection.execute("DELETE FROM inventory WHERE slug = ?", (slug,))


class CategoryInput(BaseModel):
    name: ShortText
    icon: Literal["auto", "grid", "shirt", "bag", "gem", "sparkles", "heart", "flower", "watch", "sunglasses", "footprints", "gift"] | None = None


@app.get("/api/category-icons")
def public_category_icons():
    with database() as connection:
        return {row["name"]: row["icon"] for row in connection.execute("SELECT name, icon FROM categories")}


@app.get("/api/categories")
def public_categories():
    with database() as connection:
        return [row["name"] for row in connection.execute("SELECT name FROM categories ORDER BY id")]


@app.get("/api/admin/categories", dependencies=[Depends(require_permission("catalog"))])
def admin_categories():
    with database() as connection:
        items = configured_catalog(connection).values()
        counts = Counter(item["category"] for item in items)
        return [{**dict(row), "products": counts[row["name"]]} for row in connection.execute(
            "SELECT id, name, icon FROM categories ORDER BY id"
        )]


@app.post("/api/admin/categories", status_code=201, dependencies=[Depends(require_permission("catalog"))])
def create_category(category: CategoryInput):
    with database(write=True) as connection:
        if connection.execute("SELECT 1 FROM categories WHERE name = ?", (category.name,)).fetchone():
            raise HTTPException(409, "A category with that name already exists.")
        icon = category.icon or "auto"
        cursor = connection.execute("INSERT INTO categories (name, icon) VALUES (?, ?)", (category.name, icon))
        return {"id": cursor.lastrowid, "name": category.name, "products": 0, "icon": icon}


@app.patch("/api/admin/categories/{category_id}", dependencies=[Depends(require_permission("catalog"))])
def rename_category(category_id: int, category: CategoryInput):
    with database(write=True) as connection:
        current = connection.execute("SELECT name, icon FROM categories WHERE id = ?", (category_id,)).fetchone()
        if current is None:
            raise HTTPException(404, "Category not found.")
        if connection.execute("SELECT 1 FROM categories WHERE name = ? AND id != ?", (category.name, category_id)).fetchone():
            raise HTTPException(409, "A category with that name already exists.")
        items = [item for item in configured_catalog(connection).values() if item["category"] == current["name"]]
        icon = category.icon or current["icon"]
        connection.execute("UPDATE categories SET name = ?, icon = ? WHERE id = ?", (category.name, icon, category_id))
        connection.executemany(
            """INSERT INTO product_settings (slug, details, active) VALUES (?, ?, ?)
               ON CONFLICT(slug) DO UPDATE SET details = json_set(details, '$.category',
               json_extract(excluded.details, '$.category'))""",
            [(item["slug"], json.dumps({"category": category.name}), item["active"]) for item in items],
        )
        return {"id": category_id, "name": category.name, "products": len(items), "icon": icon}


@app.delete("/api/admin/categories/{category_id}", status_code=204, dependencies=[Depends(require_permission("catalog"))])
def delete_category(category_id: int, move_to: int | None = None):
    with database(write=True) as connection:
        current = connection.execute("SELECT name, icon FROM categories WHERE id = ?", (category_id,)).fetchone()
        if current is None:
            raise HTTPException(404, "Category not found.")
        items = [item for item in configured_catalog(connection).values() if item["category"] == current["name"]]
        if items:
            target = connection.execute("SELECT name FROM categories WHERE id = ? AND id != ?", (move_to, category_id)).fetchone()
            if target is None:
                raise HTTPException(409, "Choose a replacement category for the products before deleting this one.")
            connection.executemany(
                """INSERT INTO product_settings (slug, details, active) VALUES (?, ?, ?)
                   ON CONFLICT(slug) DO UPDATE SET details = json_set(details, '$.category',
                   json_extract(excluded.details, '$.category'))""",
                [(item["slug"], json.dumps({"category": target["name"]}), item["active"]) for item in items],
            )
        connection.execute("DELETE FROM categories WHERE id = ?", (category_id,))


def find_promotion(connection, promo_id):
    row = connection.execute("SELECT * FROM promotions WHERE id = ?", (promo_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Promotion not found.")
    return promotion_dict(row)


@app.get("/api/admin/promotions", dependencies=[Depends(require_permission("marketing"))])
def admin_promotions():
    with database() as connection:
        return [promotion_dict(row) for row in connection.execute("SELECT * FROM promotions ORDER BY code")]


@app.get("/api/admin/promotions/{promo_id}", dependencies=[Depends(require_permission("marketing"))])
def get_promotion(promo_id: int):
    with database() as connection:
        return find_promotion(connection, promo_id)


@app.post("/api/admin/promotions", status_code=201, dependencies=[Depends(require_permission("marketing"))])
def create_promotion(promo: PromotionInput):
    with database(write=True) as connection:
        if connection.execute("SELECT 1 FROM promotions WHERE code = ?", (promo.code,)).fetchone():
            raise HTTPException(409, "This promo code already exists.")
        cursor = connection.execute(
            """INSERT INTO promotions (code, kind, value, min_subtotal, max_uses, starts_at, ends_at, active)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            promo.values(),
        )
        return find_promotion(connection, cursor.lastrowid)


@app.patch("/api/admin/promotions/{promo_id}", dependencies=[Depends(require_permission("marketing"))])
def update_promotion(promo_id: int, promo: PromotionInput):
    with database(write=True) as connection:
        find_promotion(connection, promo_id)
        duplicate = connection.execute("SELECT 1 FROM promotions WHERE code = ? AND id != ?", (promo.code, promo_id)).fetchone()
        if duplicate:
            raise HTTPException(409, "This promo code already exists.")
        connection.execute(
            """UPDATE promotions SET code = ?, kind = ?, value = ?, min_subtotal = ?, max_uses = ?,
               starts_at = ?, ends_at = ?, active = ? WHERE id = ?""",
            (*promo.values(), promo_id),
        )
        return find_promotion(connection, promo_id)


@app.delete("/api/admin/promotions/{promo_id}", status_code=204, dependencies=[Depends(require_permission("marketing"))])
def delete_promotion(promo_id: int):
    with database(write=True) as connection:
        cursor = connection.execute("DELETE FROM promotions WHERE id = ?", (promo_id,))
        if not cursor.rowcount:
            raise HTTPException(404, "Promotion not found.")


Fulfillment = Literal["unfulfilled", "processing", "shipped", "out_for_delivery", "delivered", "cancelled"]


@app.get("/api/admin/sales", dependencies=[Depends(require_permission("reports"))])
def admin_sales(start: date, end: date, group: Literal["month", "year"] = "month",
                currency: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")] = "INR",
                stage: Fulfillment | None = None, page: int = 1):
    with database() as connection:
        return sales_report(connection, start, end, group, currency, stage, page)


@app.get("/api/admin/overview")
def overview(admin=Depends(require_admin)):
    access = set(admin["permissions"])
    with database() as connection:
        items = catalog_with_stock(connection, include_hidden=True)
        order_counts = connection.execute(
            """SELECT count(*) AS total, count(CASE WHEN coalesce(json_extract(receipt, '$.reviewed'), 0) = 0
               THEN 1 END) AS needs_review FROM orders"""
        ).fetchone()
        promos = connection.execute(
            """SELECT count(*) FROM promotions WHERE active = 1
               AND (starts_at IS NULL OR starts_at <= unixepoch())
               AND (ends_at IS NULL OR ends_at > unixepoch())
               AND (max_uses IS NULL OR used < max_uses)"""
        ).fetchone()[0]
        return {
            "products": len(items) if "catalog" in access else 0,
            "published": sum(item["active"] for item in items) if "catalog" in access else 0,
            "low_stock": sum(
                variant["stock"] <= 3 for item in items if item["active"] and "catalog" in access for variant in item["variants"]
            ),
            "orders": order_counts["total"] if "orders" in access else 0,
            "needs_review": order_counts["needs_review"] if "orders" in access else 0,
            "active_promotions": promos if "marketing" in access else 0,
        }

class ReviewUpdate(BaseModel):
    reviewed: bool


@app.get("/api/admin/orders", dependencies=[Depends(require_permission("orders"))])
def admin_orders(page: int = 1, q: str = "", stage: Fulfillment | None = None, start: date | None = None, end: date | None = None):
    if not 1 <= page <= 100000 or len(q) > 100:
        raise HTTPException(422, "Invalid order search.")
    if start and end and start > end:
        raise HTTPException(422, "The start date must come before the end date.")
    start_day, end_day = (start.isoformat() if start else None), (end.isoformat() if end else None)
    with database() as connection:
        rows = connection.execute(
            """SELECT receipt FROM orders
               WHERE (? IS NULL OR coalesce(json_extract(receipt, '$.fulfillment'), 'unfulfilled') = ?)
               AND (? = '' OR instr(lower(id), ?) > 0 OR instr(lower(json_extract(delivery, '$.email')), ?) > 0)
               AND (? IS NULL OR substr(json_extract(receipt, '$.placed_at'), 1, 10) >= ?)
               AND (? IS NULL OR substr(json_extract(receipt, '$.placed_at'), 1, 10) <= ?)
               ORDER BY rowid DESC LIMIT 26 OFFSET ?""",
            (stage, stage, q.strip().lower(), q.strip().lower(), q.strip().lower(), start_day, start_day, end_day, end_day, (page - 1) * 25),
        ).fetchall()
        orders = order_images([read_receipt(row["receipt"], admin=True) for row in rows[:25]], connection)
    return {"orders": orders, "has_more": len(rows) > 25}


@app.patch("/api/admin/orders/{order_id}", dependencies=[Depends(require_permission("orders"))])
def review_order(order_id: UUID, update: ReviewUpdate):
    with database(write=True) as connection:
        row = connection.execute("SELECT receipt FROM orders WHERE id = ?", (str(order_id),)).fetchone()
        if row is None:
            raise HTTPException(404, "Order not found.")
        receipt = json.loads(row["receipt"])
        receipt["reviewed"] = update.reviewed
        connection.execute("UPDATE orders SET receipt = ? WHERE id = ?", (json.dumps(receipt), str(order_id)))
        return read_receipt(json.dumps(receipt), admin=True)


class InventoryChange(BaseModel):
    option: ShortText
    stock: int = Field(strict=True, ge=0, le=100000)
    expected: int = Field(strict=True, ge=0, le=100000)


@app.patch("/api/admin/inventory/{slug}", dependencies=[Depends(require_permission("catalog"))])
def change_inventory(slug: ProductSlug, change: InventoryChange):
    with database(write=True) as connection:
        cursor = connection.execute(
            "UPDATE inventory SET stock = ? WHERE slug = ? AND option = ? AND stock = ?",
            (change.stock, slug, change.option, change.expected),
        )
        if not cursor.rowcount:
            raise HTTPException(409, "Inventory changed. Reload the current stock before saving.")
        item = admin_product_record(connection, slug)
        if item["active"]:
            queue_low_stock(connection, slug, item["name"], change.option, change.expected - change.stock)
        return item


class InventoryRow(InventoryChange):
    slug: ProductSlug


class InventoryBatch(BaseModel):
    changes: list[InventoryRow] = Field(min_length=1, max_length=100)


@app.patch("/api/admin/inventory", dependencies=[Depends(require_permission("catalog"))])
def save_inventory_batch(body: InventoryBatch):
    seen = set()
    with database(write=True) as connection:
        products = configured_catalog(connection)
        for change in body.changes:
            identity = (change.slug, change.option)
            if identity in seen:
                raise HTTPException(422, "Each variant can only appear once.")
            seen.add(identity)
            cursor = connection.execute("UPDATE inventory SET stock = ? WHERE slug = ? AND option = ? AND stock = ?",
                                        (change.stock, change.slug, change.option, change.expected))
            if not cursor.rowcount:
                raise HTTPException(409, "Stock changed. Refresh inventory and try again.")
            item = products.get(change.slug)
            if item and item["active"]:
                queue_low_stock(connection, change.slug, item["name"], change.option, change.expected - change.stock)
    return {"updated": len(seen)}


def write_inventory_options(connection, product, options):
    connection.execute("""INSERT INTO product_settings (slug, details, active) VALUES (?, ?, ?)
                          ON CONFLICT(slug) DO UPDATE SET details = json_set(details, '$.options', json_extract(excluded.details, '$.options'))""",
                       (product["slug"], json.dumps({"options": options}), product["active"]))


@app.post("/api/admin/inventory/{slug}/variants", status_code=201, dependencies=[Depends(require_permission("catalog"))])
def add_inventory_variant(slug: ProductSlug, body: StockUpdate):
    with database(write=True) as connection:
        item = configured_catalog(connection).get(slug)
        if not item:
            raise HTTPException(404, "Product not found.")
        options = item["options"]
        if len(options) >= 30 or body.name.casefold() in {option.casefold() for option in options}:
            raise HTTPException(409, "Variant already exists or the product has reached its limit.")
        write_inventory_options(connection, item, [*options, body.name])
        connection.execute("INSERT INTO inventory VALUES (?, ?, ?)", (slug, body.name, body.stock))
    return {"name": body.name, "stock": body.stock}


@app.delete("/api/admin/inventory/{slug}/variants", status_code=204, dependencies=[Depends(require_permission("catalog"))])
def remove_inventory_variant(slug: ProductSlug, option: ShortText):
    with database(write=True) as connection:
        item = configured_catalog(connection).get(slug)
        if not item or option not in item["options"]:
            raise HTTPException(404, "Variant not found.")
        if len(item["options"]) <= 1:
            raise HTTPException(409, "A product needs at least one variant.")
        open_order = connection.execute("""SELECT 1 FROM orders, json_each(receipt, '$.items') AS line
            WHERE coalesce(json_extract(receipt, '$.fulfillment'), 'unfulfilled') IN ('unfulfilled','processing')
            AND json_extract(line.value, '$.slug') = ? AND json_extract(line.value, '$.option') = ? LIMIT 1""", (slug, option)).fetchone()
        if open_order:
            raise HTTPException(409, "Resolve open orders for this variant before removing it.")
        cursor = connection.execute("DELETE FROM inventory WHERE slug = ? AND option = ? AND stock = 0", (slug, option))
        if not cursor.rowcount:
            raise HTTPException(409, "Set available stock to zero before removing this variant.")
        write_inventory_options(connection, item, [name for name in item["options"] if name != option])


FULFILLMENT_TRANSITIONS = {
    "unfulfilled": {"processing", "shipped", "cancelled"},
    "processing": {"unfulfilled", "shipped", "cancelled"},
    "shipped": {"out_for_delivery", "delivered"},
    "out_for_delivery": {"delivered"},
    "delivered": set(),
    "cancelled": set(),
}
FULFILLMENT_LABELS = {
    "unfulfilled": "Order placed", "processing": "Preparing order", "shipped": "Shipped",
    "out_for_delivery": "Out for delivery", "delivered": "Delivered", "cancelled": "Order cancelled",
}


class FulfillmentUpdate(BaseModel):
    stage: Fulfillment
    expected: Fulfillment
    carrier: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""
    tracking_number: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""


def find_admin_order(connection, order_id):
    order = connection.execute("SELECT receipt, delivery FROM orders WHERE id = ?", (str(order_id),)).fetchone()
    if not order:
        raise HTTPException(404, "Order not found.")
    return order


@app.get("/api/admin/orders/{order_id}", dependencies=[Depends(require_permission("orders"))])
def admin_order_details(order_id: UUID):
    with database() as connection:
        order = find_admin_order(connection, order_id)
        receipt = order_images([read_receipt(order["receipt"], admin=True)], connection)[0]
        mail = [dict(row) for row in connection.execute(
            "SELECT recipient, subject, status, attempts FROM email_outbox WHERE event_key LIKE ? ORDER BY rowid DESC LIMIT 25",
            (str(order_id) + ":%",),
        )]
        return {**receipt, "delivery": json.loads(order["delivery"]), "mail": mail}


@app.patch("/api/admin/orders/{order_id}/fulfillment")
def change_fulfillment(order_id: UUID, update: FulfillmentUpdate, admin=Depends(require_permission('orders')), db=Depends(mongo)):
    with database(write=True) as connection:
        order = find_admin_order(connection, order_id)
        receipt = json.loads(order["receipt"])
        stage = receipt.get("fulfillment", "unfulfilled")
        if stage != update.expected:
            raise HTTPException(409, "Order status changed. Reload the order.")
        if update.stage == stage and stage in {"shipped", "out_for_delivery", "delivered"}:
            if update.carrier or update.tracking_number:
                receipt["tracking"] = {"carrier": update.carrier, "number": update.tracking_number}
            else:
                receipt.pop("tracking", None)
            connection.execute("UPDATE orders SET receipt = ? WHERE id = ?", (json.dumps(receipt), str(order_id)))
            return {"stage": stage}
        if update.stage not in FULFILLMENT_TRANSITIONS[stage]:
            raise HTTPException(422, "That fulfillment change is unavailable.")
        if update.stage == "cancelled":
            restock_cancelled_order(connection, receipt)
            owner = connection.execute("SELECT email FROM customer_orders WHERE order_id = ?", (str(order_id),)).fetchone()
            queue_order(connection, receipt, owner["email"] if owner else None, reason="Cancelled by Velune.", staff=staff_order_addresses(db))
        receipt.update(fulfillment=update.stage, status=FULFILLMENT_LABELS[update.stage])
        if update.stage == "shipped" and (update.carrier or update.tracking_number):
            receipt["tracking"] = {"carrier": update.carrier, "number": update.tracking_number}
        stamp = datetime.now(UTC).isoformat()
        receipt.setdefault("timeline", []).append({"stage": update.stage, "at": stamp, "by": admin["email"]})
        if update.stage != "cancelled":
            owner = connection.execute("SELECT email FROM customer_orders WHERE order_id = ?", (str(order_id),)).fetchone()
            queue_delivery(connection, receipt, owner["email"] if owner else None, stamp)
        connection.execute("UPDATE orders SET receipt = ? WHERE id = ?", (json.dumps(receipt), str(order_id)))
    return {"stage": update.stage}


class DeliveryUpdate(BaseModel):
    expected_stage: Fulfillment
    expected_date: date | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=600)] = ""


@app.patch("/api/admin/orders/{order_id}/delivery")
def update_delivery(order_id: UUID, update: DeliveryUpdate, admin=Depends(require_permission('orders'))):
    with database(write=True) as connection:
        order = find_admin_order(connection, order_id)
        receipt = json.loads(order["receipt"])
        stage = receipt.get("fulfillment", "unfulfilled")
        if stage != update.expected_stage:
            raise HTTPException(409, "Order status changed. Reload the order.")
        if stage in {"delivered", "cancelled"}:
            raise HTTPException(422, "Delivery updates are only available for open orders.")
        new_date = update.expected_date.isoformat() if update.expected_date else None
        previous = receipt.get("expected_delivery_date")
        if update.expected_date and update.expected_date < datetime.now(UTC).date() and new_date != previous:
            raise HTTPException(422, "Choose an expected date that is today or later.")
        if update.note and not new_date:
            raise HTTPException(422, "Set a revised expected delivery date when sending a delay message.")
        updates = receipt.setdefault("delivery_updates", [])
        if new_date == previous and (not update.note or (updates and updates[-1].get("note") == update.note)):
            return {"updated": False}
        stamp = datetime.now(UTC).isoformat()
        receipt["expected_delivery_date"] = new_date
        updates.append({"at": stamp, "date": new_date, "note": update.note})
        connection.execute("UPDATE orders SET receipt = ? WHERE id = ?", (json.dumps(receipt), str(order_id)))
        owner = connection.execute("SELECT email FROM customer_orders WHERE order_id = ?", (str(order_id),)).fetchone()
        queue_delivery(connection, receipt, owner["email"] if owner else None, stamp, note=update.note)
    return {"updated": True}


class NotificationSettingsInput(BaseModel):
    recipients: list[EmailStr] = Field(max_length=20)


class CampaignInput(BaseModel):
    id: UUID
    promotion_id: int = Field(gt=0)
    title: ShortText
    intro: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=1500)]
    product: ProductSlug | None = None
    image: ProductImage | None = None
    image_alt: ShortText | None = None
    preview_text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=180)] = ""
    audience_country: Annotated[str, StringConstraints(pattern=r"^[A-Z]{2}$")] | None = None
    audience_emails: list[EmailStr] = Field(default_factory=list, max_length=100)
    staff_copy: bool = True


SUBSCRIBERS = {"marketing_opt_in": True, "verified_at": {"$exists": True}, "marketing_token": {"$type": "string"}}


@app.get("/api/admin/email", dependencies=[Depends(require_permission("marketing"))])
def email_overview(page: int = 1, db=Depends(mongo)):
    if not 1 <= page <= 100000:
        raise HTTPException(422, "Invalid campaign page.")
    with database() as connection:
        addresses = recipients(connection)
        campaigns = [dict(row) for row in connection.execute(
            """SELECT c.*, count(o.event_key) AS total,
                sum(CASE WHEN o.status = 'sent' THEN 1 ELSE 0 END) AS sent,
                sum(CASE WHEN o.status = 'skipped' THEN 1 ELSE 0 END) AS skipped,
                sum(CASE WHEN o.status = 'failed' THEN 1 ELSE 0 END) AS failed
               FROM email_campaigns c LEFT JOIN email_outbox o ON o.campaign_id = c.id
               GROUP BY c.id ORDER BY c.created_at DESC LIMIT 16 OFFSET ?""", ((page - 1) * 15,),
        )]
    return {"recipients": addresses, "campaigns": campaigns[:15], "has_more": len(campaigns) > 15, "subscribers": db.velune_users.count_documents(SUBSCRIBERS)}


@app.put("/api/admin/email/recipients", dependencies=[Depends(require_owner)])
def save_email_recipients(body: NotificationSettingsInput):
    normalized = list(dict.fromkeys(str(email).lower() for email in body.recipients))
    with database(write=True) as connection:
        connection.execute("""INSERT INTO email_settings VALUES (1, ?)
                              ON CONFLICT(id) DO UPDATE SET recipients=excluded.recipients""", (json.dumps(normalized),))
    return {"recipients": normalized}


def campaign_content(connection, body):
    record = find_promotion(connection, body.promotion_id)
    hero = configured_catalog(connection).get(body.product, {}) if body.product else {}
    if body.product and not hero.get("active"):
        raise HTTPException(422, "Choose a published product for the campaign image.")
    return record, {**hero, "image": body.image or hero.get("image"),
                    "name": body.image_alt or hero.get("name", "The Velune collection"), "preview_text": body.preview_text}


@app.post("/api/admin/email/preview", dependencies=[Depends(require_permission("marketing"))])
def preview_campaign(body: CampaignInput, db=Depends(mongo)):
    with database() as connection:
        record, hero = campaign_content(connection, body)
    return {"html": promo_email(record, body.title, body.intro, hero, local_preview=True)[2],
            "audience": db.velune_users.count_documents(campaign_audience(body))}


def campaign_audience(body):
    filters = dict(SUBSCRIBERS)
    if body.audience_country:
        filters["country"] = body.audience_country
    if body.audience_emails:
        filters["_id"] = {"$in": list({str(email).lower() for email in body.audience_emails})}
    return filters


@app.post("/api/admin/email/campaigns", status_code=202, dependencies=[Depends(require_permission("marketing"))])
def send_campaign(body: CampaignInput, db=Depends(mongo)):
    identifier = str(body.id)
    subscribers = {row["_id"]: row["marketing_token"] for row in db.velune_users.find(campaign_audience(body), {"marketing_token": 1})}
    with database(write=True) as connection:
        existing = connection.execute("SELECT subscribers, staff FROM email_campaigns WHERE id = ?", (identifier,)).fetchone()
        if existing:
            return {"id": identifier, **dict(existing)}
        record, hero = campaign_content(connection, body)
        if record["status"] != "Active":
            raise HTTPException(422, "Choose an active promotion before sending a campaign.")
        staff = [email for email in recipients(connection) if email not in subscribers] if body.staff_copy else []
        if (body.audience_country or body.audience_emails) and not subscribers:
            raise HTTPException(422, "No subscribed customers match this audience.")
        if not subscribers and not staff:
            raise HTTPException(422, "There are no subscribers or staff recipients yet.")
        connection.execute("INSERT INTO email_campaigns VALUES (?, ?, ?, ?, ?, ?)",
                           (identifier, body.promotion_id, body.title, datetime.now(UTC).isoformat(), len(subscribers), len(staff)))
        for email, token in subscribers.items():
            queue(connection, identifier + ":" + email, email, promo_email(record, body.title, body.intro, hero, token),
                  kind="marketing", campaign_id=identifier)
        copy = promo_email(record, body.title, body.intro, hero)
        for email in staff:
            queue(connection, identifier + ":" + email, email, copy, kind="staff", campaign_id=identifier)
    return {"id": identifier, "subscribers": len(subscribers), "staff": len(staff)}


CUSTOMER_FIELDS = {"_id": 1, "name": 1, "phone": 1, "country": 1, "verified_at": 1}


def customer_summary(user):
    return {"email": user["_id"], "name": user["name"], "country": user.get("country"),
            "phone": user.get("phone"), "verified_at": user.get("verified_at")}


@app.get("/api/admin/customers", dependencies=[Depends(require_permission("orders"))])
def admin_customers(page: int = 1, q: str = "", db=Depends(mongo)):
    if not 1 <= page <= 100000 or len(q) > 100:
        raise HTTPException(422, "Invalid customer search.")
    phrase = re.escape(q.strip())
    query = {"$or": [{field: {"$regex": phrase, "$options": "i"}} for field in ("name", "_id")]} if phrase else {}
    rows = list(db.velune_users.find(query, CUSTOMER_FIELDS).sort("_id", 1).skip((page - 1) * 25).limit(26))
    return {"customers": [customer_summary(user) for user in rows[:25]], "has_more": len(rows) > 25}


@app.get("/api/admin/customers/detail", dependencies=[Depends(require_permission("orders"))])
def admin_customer(email: EmailStr, page: int = 1, db=Depends(mongo)):
    if not 1 <= page <= 100000:
        raise HTTPException(422, "Invalid order page.")
    user = db.velune_users.find_one({"_id": str(email).lower()}, CUSTOMER_FIELDS)
    if user is None:
        raise HTTPException(404, "Customer not found.")
    with database() as connection:
        rows = connection.execute(
            """SELECT receipt FROM orders WHERE lower(json_extract(delivery, '$.email')) = ?
               ORDER BY rowid DESC LIMIT 21 OFFSET ?""",
            (user["_id"], (page - 1) * 20),
        ).fetchall()
        orders = order_images([read_receipt(row["receipt"], admin=True) for row in rows[:20]], connection)
    return {**customer_summary(user), "recent_orders": orders, "has_more": len(rows) > 20}
