import json
import os
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import mongomock
import phonenumbers
from fastapi.testclient import TestClient
from openpyxl import load_workbook

import auth
import main
import receipt_images
from seed_admin import seed_owner

EMAIL = "shopper@example.com"
PASSWORD = "Dawn gardens 38! paper"
NEW_PASSWORD = "Midnight petals 62! oak"


class ReceiptImageTests(TestCase):
    def test_missing_local_image_uses_storefront_in_a_backend_only_deploy(self):
        temporary = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(receipt_images, "LOCAL_IMAGES", Path(temporary)))
        self.enterContext(patch.dict(os.environ, {"PUBLIC_STORE_URL": "https://shop.example.com"}))
        with patch.object(receipt_images, "remote_image", return_value=b"thumbnail") as fetch:
            images = receipt_images.receipt_thumbnails([
                {"image": "/images/shirt.jpg"},
                {"image": "/images/shirt.jpg"},
                {"image": "/images/../private.jpg"},
            ])
        self.assertEqual(images, {"/images/shirt.jpg": b"thumbnail"})
        fetch.assert_called_once_with("https://shop.example.com/images/shirt.jpg")

    def test_local_image_is_used_without_contacting_storefront(self):
        self.enterContext(patch.dict(os.environ, {"PUBLIC_STORE_URL": "https://shop.example.com"}))
        with patch.object(receipt_images, "remote_image") as fetch:
            images = receipt_images.receipt_thumbnails([{"image": "/images/shirt.jpg"}])
        self.assertTrue(images["/images/shirt.jpg"].startswith(b"\xff\xd8"))
        fetch.assert_not_called()


class StoreTests(TestCase):
    def setUp(self):
        temporary = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(main, "DATABASE", Path(temporary) / "test.sqlite3"))
        self.enterContext(patch.dict(os.environ, {
            "AUTH_SECRET": "f" * 48,
            "EMAIL_WORKER_DISABLED": "1",
            "MAIL_RELAY_URL": "https://relay.example.com/api/send",
            "MAIL_RELAY_KEY": "m" * 40,
        }))
        self.mailer = self.enterContext(patch.object(auth, "send_code"))
        self.db = mongomock.MongoClient(tz_aware=True).test_velune
        main.app.dependency_overrides[auth.mongo] = lambda: self.db
        self.addCleanup(main.app.dependency_overrides.pop, auth.mongo)
        self.client = self.enterContext(TestClient(main.app))

    def post(self, endpoint, **body):
        return self.client.post("/api/auth/" + endpoint, json=body)

    def register(self, phone=None):
        response = self.post(
            "register", name="Velune Shopper", email=EMAIL,
            country="GB", phone=phone, password=PASSWORD,
        )
        self.assertEqual(response.status_code, 202, response.text)
        self.assertNotIn("code", response.json())
        return response.json()["challenge"], self.mailer.call_args.args[2]

    def verify(self, challenge, code):
        return self.post("verify-email", challenge=challenge, code=code)

    def test_verification_is_required_and_code_can_only_be_used_once(self):
        challenge, code = self.register()
        self.assertEqual(self.post("login", email=EMAIL, password=PASSWORD).status_code, 401)
        self.assertEqual(self.verify(challenge, f"{(int(code) + 1) % 1_000_000:06d}").status_code, 400)
        signed_in = self.verify(challenge, code)
        self.assertEqual(signed_in.status_code, 200)
        self.assertIn("no-store", signed_in.headers["Cache-Control"])
        self.assertEqual(signed_in.json()["user"]["country"], "GB")
        self.assertIsNone(signed_in.json()["user"]["phone"])
        self.assertEqual(self.verify(challenge, code).status_code, 400)

        token = signed_in.json()["session"]
        self.assertIsNone(self.db.velune_sessions.find_one({"_id": token}))
        self.assertTrue(self.db.velune_users.find_one({"_id": EMAIL})["password_hash"].startswith("$argon2id$"))
        headers = {"Authorization": "Bearer " + token}
        self.assertEqual(self.client.get("/api/auth/me", headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/api/auth/logout", headers=headers).status_code, 204)
        self.assertEqual(self.client.get("/api/auth/me", headers=headers).status_code, 401)

    def test_retry_limits_and_expired_code(self):
        challenge, code = self.register()
        self.assertEqual(self.post("resend", challenge=challenge).status_code, 429)
        wrong = f"{(int(code) + 1) % 1_000_000:06d}"
        for _ in range(auth.MAX_ATTEMPTS):
            self.assertEqual(self.verify(challenge, wrong).status_code, 400)
        self.assertEqual(self.verify(challenge, code).status_code, 400)

        second, code = self.register()
        self.db.velune_challenges.update_one(
            {"_id": auth.digest("challenge", second)},
            {"$set": {"code_expires_at": auth.now() - timedelta(seconds=1)}},
        )
        self.assertEqual(self.verify(second, code).status_code, 400)

    def test_resend_replaces_the_code(self):
        with patch.object(auth.secrets, "randbelow", side_effect=[111111, 222222]):
            challenge, original = self.register()
            self.db.velune_challenges.update_one(
                {"_id": auth.digest("challenge", challenge)},
                {"$set": {"resend_at": auth.now() - timedelta(seconds=1)}},
            )
            self.assertEqual(self.post("resend", challenge=challenge).status_code, 200)
        self.assertEqual(self.verify(challenge, original).status_code, 400)
        self.assertEqual(self.verify(challenge, "222222").status_code, 200)

    def test_password_reset_revokes_sessions_and_normalizes_optional_phone(self):
        phone = phonenumbers.example_number_for_type("GB", phonenumbers.PhoneNumberType.MOBILE)
        local = phonenumbers.format_number(phone, phonenumbers.PhoneNumberFormat.NATIONAL)
        international = phonenumbers.format_number(phone, phonenumbers.PhoneNumberFormat.E164)
        challenge, code = self.register(local)
        registered = self.verify(challenge, code).json()
        self.assertEqual(registered["user"]["phone"], international)
        headers = {"Authorization": "Bearer " + registered["session"]}
        updated = self.client.patch(
            "/api/auth/me", headers=headers, json={"name": "New Name", "country": "GB", "phone": None},
        )
        self.assertEqual(updated.json()["user"]["name"], "New Name")
        self.assertIsNone(updated.json()["user"]["phone"])

        reset = self.post("forgot-password", email=EMAIL)
        code = self.mailer.call_args.args[2]
        self.assertEqual(reset.status_code, 202)
        self.assertEqual(self.post("reset-password", challenge=reset.json()["challenge"], code=code, password=NEW_PASSWORD).status_code, 204)
        self.assertEqual(self.client.get("/api/auth/me", headers=headers).status_code, 401)
        self.assertEqual(self.post("login", email=EMAIL, password=PASSWORD).status_code, 401)
        self.assertEqual(self.post("login", email=EMAIL, password=NEW_PASSWORD).status_code, 200)

    def test_unknown_reset_uses_generic_response_and_validation_redacts_input(self):
        reset = self.post("forgot-password", email="unknown@example.com")
        self.assertEqual(reset.status_code, 202)
        self.mailer.assert_not_called()
        invalid = self.post("register", name="Shopper", email=EMAIL, country="IN", password="too-short")
        self.assertEqual(invalid.status_code, 422)
        self.assertNotIn("too-short", invalid.text)

    def test_market_controls_prices_shipping_and_receipt_currency(self):
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 2}]
        quote = self.client.post("/api/quote", json={"items": items, "country": "US", "promo": "VELUNE10"}).json()
        self.assertEqual(quote["currency"], "USD")
        self.assertEqual(quote["items"][0]["unit_price"], 2174)
        self.assertEqual(quote["subtotal"], 4348)
        self.assertEqual(quote["discount"], 434)
        self.assertEqual(quote["shipping"], 795)
        self.assertEqual(quote["total"], 4709)
        checkout = {
            "items": items, "country": "US", "promo": "VELUNE10", "payment": "pay_on_delivery",
            "request_id": str(uuid4()),
            "delivery": {"name": "Demo Shopper", "email": EMAIL, "address": "123 Example Street", "city": "Boston", "state": "MA", "postcode": "02108"},
        }
        order = self.checkout(checkout)
        self.assertEqual(order.status_code, 201, order.text)
        receipt = self.client.get("/api/me/orders/" + order.json()["id"], headers=self.shopper_headers()).json()
        self.assertEqual(receipt["total"], quote["total"])
        self.assertEqual(receipt["currency"], "USD")
        self.assertEqual(self.checkout(checkout).json()["id"], receipt["id"])
        self.assertEqual(self.client.post("/api/quote", json={"items": items, "country": "ZZ"}).status_code, 422)

    def test_legacy_receipt_keeps_its_original_inr_price(self):
        receipt = main.read_receipt('{"currency":"INR","subtotal":100,"discount":10,"shipping":99,"total":189,"items":[{"unit_price":100,"quantity":1}]}')
        self.assertEqual(receipt["total"], 18900)
        self.assertEqual(receipt["items"][0]["unit_price"], 10000)
        self.assertEqual(receipt["currency"], "INR")

    def test_admin_auth_and_storefront_visibility(self):
        with self.subTest("MongoDB-backed owner"):
            seed_owner(self.db, "owner@example.com", PASSWORD)
            login = self.client.post("/api/admin/login", json={"email": "owner@example.com", "password": PASSWORD})
            self.assertEqual(login.status_code, 200)
            admin_headers = {"Authorization": "Bearer " + login.json()["session"]}
            self.assertEqual(self.client.get("/api/admin/products").status_code, 401)
            self.assertEqual(self.client.get("/api/admin/orders").status_code, 401)
            customer_session = auth.issue_session(self.db, {
                "_id": EMAIL, "name": "Shopper", "country": "IN", "credential_version": 1,
            })["session"]
            customer_headers = {"Authorization": "Bearer " + customer_session}
            self.assertEqual(self.client.get("/api/admin/products", headers=customer_headers).status_code, 401)
            self.assertEqual(self.client.get("/api/auth/me", headers=admin_headers).status_code, 401)

            products = self.client.get("/api/admin/products", headers=admin_headers).json()
            item = next(product for product in products if product["slug"] == "petal-face-oil")
            variant = item["variants"][0]
            changes = {
                "name": "Updated oil", "description": item["description"], "price": 1100, "active": True,
                "variants": [{"name": variant["name"], "stock": 5, "expected": variant["stock"]}],
            }
            path = "/api/admin/products/" + item["slug"]
            saved = self.client.patch(path, headers=admin_headers, json=changes)
            self.assertEqual(saved.status_code, 200, saved.text)
            self.assertEqual(saved.json()["variants"][0]["stock"], 5)
            self.assertEqual(self.client.patch(path, headers=admin_headers, json=changes).status_code, 409)
            basket = {"items": [{"slug": item["slug"], "option": variant["name"], "quantity": 1}]}
            self.assertEqual(self.client.post("/api/quote", json=basket).json()["subtotal"], 110000)
            changes["active"] = False
            changes["variants"][0]["expected"] = 5
            self.assertEqual(self.client.patch(path, headers=admin_headers, json=changes).status_code, 200)
            self.assertFalse(any(product["slug"] == item["slug"] for product in self.client.get("/api/products").json()))
            self.assertEqual(self.client.post("/api/quote", json=basket).status_code, 422)

            self.assertEqual(self.client.post("/api/admin/logout", headers=admin_headers).status_code, 204)
            self.assertEqual(self.client.get("/api/admin/me", headers=admin_headers).status_code, 401)

    def test_admin_order_review_is_private(self):
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        order = self.checkout({
            "items": items, "payment": "pay_on_delivery", "request_id": str(uuid4()),
            "delivery": {"name": "Demo Shopper", "email": EMAIL, "address": "123 Example Street",
                         "city": "Delhi", "state": "Delhi", "postcode": "110001"},
        })
        self.assertEqual(order.status_code, 201)
        order_id = order.json()["id"]
        path = "/api/admin/orders/" + order_id
        self.assertEqual(self.client.patch(path, json={"reviewed": True}).status_code, 401)
        with self.subTest("MongoDB-backed owner"):
            seed_owner(self.db, "owner@example.com", PASSWORD)
            login = self.client.post("/api/admin/login", json={"email": "owner@example.com", "password": PASSWORD})
            self.assertEqual(login.status_code, 200)
            headers = {"Authorization": "Bearer " + login.json()["session"]}
            reviewed = self.client.patch(path, headers=headers, json={"reviewed": True})
            self.assertEqual(reviewed.status_code, 200)
            self.assertTrue(reviewed.json()["reviewed"])
            admin_orders = self.client.get("/api/admin/orders", headers=headers).json()["orders"]
            self.assertTrue(admin_orders[0]["reviewed"])
            public_receipt = self.client.get("/api/me/orders/" + order_id, headers=self.shopper_headers()).json()
            self.assertNotIn("reviewed", public_receipt)
            self.assertIn("delivery", public_receipt)

    def owner_headers(self):
        seed_owner(self.db, "owner@example.com", PASSWORD)
        login = self.client.post("/api/admin/login", json={"email": "owner@example.com", "password": PASSWORD})
        self.assertEqual(login.status_code, 200)
        return {"Authorization": "Bearer " + login.json()["session"]}

    def shopper_headers(self, email=EMAIL):
        self.db.velune_users.update_one({"_id": email}, {"$setOnInsert": {
            "name": "Velune Shopper", "country": "IN", "credential_version": 1,
        }}, upsert=True)
        token = auth.issue_session(self.db, self.db.velune_users.find_one({"_id": email}))["session"]
        return {"Authorization": "Bearer " + token}

    def checkout(self, body):
        return self.client.post("/api/orders", json=body, headers=self.shopper_headers())

    def sample_checkout(self, items, **extra):
        return {
            "items": items, "payment": "pay_on_delivery", "request_id": str(uuid4()),
            "delivery": {"name": "Demo Shopper", "email": EMAIL, "address": "123 Example Street",
                         "city": "Delhi", "state": "Delhi", "postcode": "110001"},
            **extra,
        }

    def test_product_crud_updates_store_without_rewriting_receipts(self):
        headers = self.owner_headers()
        base = "/api/admin/products"
        draft = {
            "slug": "test-cap", "name": "Sample Cap", "category": "Accessories",
            "description": "An example listing.", "image": "https://res.cloudinary.com/demo/image/upload/v1/cap.jpg", "alt": "Sample image",
            "color": "Black", "price": 800, "active": False, "variants": [{"name": "Small", "stock": 4}],
        }
        created = self.client.post(base, headers=headers, json=draft)
        self.assertEqual(created.status_code, 201, created.text)
        path = base + "/test-cap"
        self.assertEqual(self.client.post(base, headers=headers, json=draft).status_code, 409)
        self.assertEqual(self.client.get(path, headers=headers).json()["name"], "Sample Cap")
        self.assertFalse(any(item["slug"] == "test-cap" for item in self.client.get("/api/products").json()))

        update = {**draft, "active": True, "price": 900, "removed_variants": [{"name": "Small", "expected": 4}],
                  "variants": [{"name": "Medium", "stock": 5}]}
        published = self.client.patch(path, headers=headers, json=update)
        self.assertEqual(published.status_code, 200, published.text)
        self.assertEqual(published.json()["variants"], [{"name": "Medium", "stock": 5}])
        items = [{"slug": "test-cap", "option": "Medium", "quantity": 1}]
        receipt = self.checkout(self.sample_checkout(items))
        self.assertEqual(receipt.status_code, 201, receipt.text)
        order_id = receipt.json()["id"]
        self.assertEqual(self.client.delete(path, headers=headers).status_code, 204)
        self.assertEqual(self.client.get(path, headers=headers).status_code, 404)
        self.assertEqual(self.client.post("/api/quote", json={"items": items}).status_code, 422)
        self.assertEqual(self.client.get("/api/me/orders/" + order_id, headers=self.shopper_headers()).json()["items"][0]["name"], "Sample Cap")
        self.assertEqual(self.client.post(base, headers=headers, json=draft).status_code, 409)

    def test_promotion_crud_and_redemption_count(self):
        headers = self.owner_headers()
        base = "/api/admin/promotions"
        promo = {"code": " sample15 ", "kind": "percent", "value": 15, "min_subtotal": 1000, "max_uses": 1}
        created = self.client.post(base, headers=headers, json=promo)
        self.assertEqual(created.status_code, 201, created.text)
        record = created.json()
        self.assertEqual(record["code"], "SAMPLE15")
        path = base + "/" + str(record["id"])
        self.assertEqual(self.client.post(base, headers=headers, json=promo).status_code, 409)
        self.assertEqual(self.client.get(path, headers=headers).json()["status"], "Active")

        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        basket = {"items": items, "promo": "sample15"}
        self.assertEqual(self.client.post("/api/quote", json=basket).json()["discount"], 28350)
        self.assertEqual(self.client.get(path, headers=headers).json()["used"], 0)
        smaller = [{"slug": "petal-face-oil", "option": "30 ml", "quantity": 1}]
        self.assertEqual(self.client.post("/api/quote", json={**basket, "items": smaller}).status_code, 422)
        scheduled = {**promo, "starts_at": (auth.now() + timedelta(days=3)).isoformat()}
        self.assertEqual(self.client.patch(path, headers=headers, json=scheduled).json()["status"], "Scheduled")
        self.assertEqual(self.client.post("/api/quote", json=basket).status_code, 422)
        promo.update(kind="fixed", value=300, active=False)
        self.assertEqual(self.client.patch(path, headers=headers, json=promo).json()["status"], "Disabled")
        self.assertEqual(self.client.post("/api/quote", json=basket).status_code, 422)
        promo["active"] = True
        self.assertEqual(self.client.patch(path, headers=headers, json=promo).status_code, 200)
        self.assertEqual(self.client.post("/api/quote", json={**basket, "country": "US"}).json()["discount"], 345)

        checkout = self.sample_checkout(items, promo="sample15")
        receipt = self.checkout(checkout)
        self.assertEqual(receipt.status_code, 201, receipt.text)
        self.assertEqual(receipt.json()["discount"], 30000)
        self.assertEqual(self.checkout(checkout).json()["id"], receipt.json()["id"])
        self.assertEqual(self.client.get(path, headers=headers).json()["used"], 1)
        self.assertEqual(self.client.post("/api/quote", json=basket).status_code, 422)
        self.assertEqual(self.client.delete(path, headers=headers).status_code, 204)
        self.assertEqual(self.client.get(path, headers=headers).status_code, 404)
        self.assertEqual(self.checkout(checkout).json()["id"], receipt.json()["id"])

    def test_product_image_upload_validates_and_uses_cloudinary_server_side(self):
        from unittest.mock import AsyncMock

        from admin_media import httpx as media_httpx

        headers = self.owner_headers()
        path = "/api/admin/media/image"
        self.assertEqual(self.client.post(path).status_code, 401)
        url = "https://res.cloudinary.com/demo/image/upload/v123/product.png"
        response = media_httpx.Response(200, json={"secure_url": url})
        request = AsyncMock(return_value=response)
        client = AsyncMock()
        client.__aenter__.return_value.post = request
        settings = {"CLOUDINARY_CLOUD_NAME": "demo", "CLOUDINARY_API_KEY": "test-key", "CLOUDINARY_API_SECRET": "test-secret"}
        with patch.dict(os.environ, settings), patch.object(media_httpx, "AsyncClient", return_value=client):
            png_headers = {**headers, "Content-Type": "image/png"}
            rejected = self.client.post(path, headers=png_headers, content=b"not a PNG")
            self.assertEqual(rejected.status_code, 422)
            request.assert_not_called()
            uploaded = self.client.post(path, headers=png_headers, content=b"\x89PNG\r\n\x1a\n")
            self.assertEqual(uploaded.status_code, 201, uploaded.text)
            self.assertEqual(uploaded.json(), {"url": url})
            self.assertEqual(request.call_args.kwargs["auth"], ("test-key", "test-secret"))

    def test_categories_are_persisted_and_renames_update_published_products(self):
        headers = self.owner_headers()
        base = "/api/admin/categories"
        created = self.client.post(base, headers=headers, json={"name": "Footwear"})
        self.assertEqual(created.status_code, 201, created.text)
        category_id = created.json()["id"]
        path = base + "/" + str(category_id)
        self.assertIn("Footwear", self.client.get("/api/categories").json())
        self.assertEqual(self.client.post(base, headers=headers, json={"name": "footwear"}).status_code, 409)
        product = {
            "slug": "sample-shoe", "name": "Sample shoe", "category": "Footwear",
            "image": "https://res.cloudinary.com/demo/image/upload/v1/shoe.jpg",
            "alt": "Sample shoe", "color": "Black", "description": "Sample listing.",
            "price": 500, "active": True, "variants": [{"name": "36", "stock": 4}],
        }
        self.assertEqual(self.client.post("/api/admin/products", headers=headers, json={**product, "image": "/images/demo.jpg"}).status_code, 422)
        self.assertEqual(self.client.post("/api/admin/products", headers=headers, json=product).status_code, 201)
        renamed = self.client.patch(path, headers=headers, json={"name": "Shoes"})
        self.assertEqual(renamed.status_code, 200, renamed.text)
        self.assertEqual(renamed.json()["products"], 1)
        products = self.client.get("/api/products").json()
        self.assertEqual(next(item for item in products if item["slug"] == product["slug"])["category"], "Shoes")
        self.assertNotIn("Footwear", self.client.get("/api/categories").json())
        self.assertEqual(self.client.delete(path, headers=headers).status_code, 409)
        self.assertEqual(self.client.delete("/api/admin/products/sample-shoe", headers=headers).status_code, 204)
        self.assertEqual(self.client.delete(path, headers=headers).status_code, 204)

    def test_category_rename_preserves_seed_product_fields_and_variants(self):
        headers = self.owner_headers()
        categories = self.client.get("/api/admin/categories", headers=headers).json()
        clothing = next(category for category in categories if category["name"] == "Clothing")
        before = self.client.get("/api/admin/products/sunday-shirt", headers=headers).json()
        response = self.client.patch("/api/admin/categories/" + str(clothing["id"]), headers=headers, json={"name": "Apparel"})
        self.assertEqual(response.status_code, 200)
        after = self.client.get("/api/admin/products/sunday-shirt", headers=headers).json()
        self.assertEqual(after, {**before, "category": "Apparel"})

    def test_image_copy_uses_round_robin_keys_and_retries_provider_limit(self):
        import json
        from unittest.mock import AsyncMock

        import groq_copy

        headers = self.owner_headers()
        path = "/api/admin/media/copy"
        self.assertEqual(self.client.post(path).status_code, 401)
        output = {"title": "Gold-Tone Hoops", "description": "A pair of hoops with a polished finish."}
        success = groq_copy.httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(output)}}]})
        request = AsyncMock(side_effect=[groq_copy.httpx.Response(429), success, success, success])
        client = AsyncMock()
        client.__aenter__.return_value.post = request
        with patch.dict(os.environ, {"GROQ_API_KEYS": '["one","two","three"]', "GROQ_API_KEY": ""}),                 patch.object(groq_copy, "_position", 0), patch.object(groq_copy.httpx, "AsyncClient", return_value=client):
            endpoint_headers = {**headers, "Content-Type": "image/png"}
            for _ in range(3):
                response = self.client.post(path, headers=endpoint_headers, content=b"\x89PNG\r\n\x1a\n")
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json(), output)
        attempts = [call.kwargs["headers"]["Authorization"] for call in request.call_args_list]
        self.assertEqual(attempts, ["Bearer one", "Bearer two", "Bearer two", "Bearer three"])

    def test_inventory_editor_rejects_stale_stock_and_updates_checkout(self):
        headers = self.owner_headers()
        path = "/api/admin/inventory/sunday-shirt"
        initial = self.client.get("/api/admin/products/sunday-shirt", headers=headers).json()
        variant = next(option for option in initial["variants"] if option["name"] == "S")
        change = {"option": "S", "stock": 2, "expected": variant["stock"]}
        self.assertEqual(self.client.patch(path, json=change).status_code, 401)
        saved = self.client.patch(path, json=change, headers=headers)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self.client.patch(path, json=change, headers=headers).status_code, 409)
        quote = self.client.post("/api/quote", json={"items": [{"slug": "sunday-shirt", "option": "S", "quantity": 3}]})
        self.assertEqual(quote.status_code, 409)

    def test_fulfillment_cancellation_restocks_once_and_keeps_details_private(self):
        headers = self.owner_headers()
        path = "/api/admin/products/sunday-shirt"
        def stock():
            options = self.client.get(path, headers=headers).json()["variants"]
            return next(option["stock"] for option in options if option["name"] == "S")

        initial = stock()
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 2}]
        order = self.checkout(self.sample_checkout(items)).json()
        order_path = "/api/admin/orders/" + order["id"]
        self.assertEqual(stock(), initial - 2)
        self.assertEqual(self.client.get(order_path).status_code, 401)
        private = self.client.get(order_path, headers=headers).json()
        self.assertEqual(private["delivery"]["email"], EMAIL)
        fulfillment = order_path + "/fulfillment"
        self.assertEqual(self.client.patch(fulfillment, headers=headers, json={"stage": "delivered", "expected": "unfulfilled"}).status_code, 422)
        change = {"stage": "cancelled", "expected": "unfulfilled"}
        self.assertEqual(self.client.patch(fulfillment, headers=headers, json=change).status_code, 200)
        self.assertEqual(self.client.patch(fulfillment, headers=headers, json=change).status_code, 409)
        self.assertEqual(stock(), initial)
        receipt = self.client.get("/api/me/orders/" + order["id"], headers=self.shopper_headers()).json()
        self.assertEqual(receipt["status"], "Order cancelled")
        self.assertIn("delivery", receipt)
        self.assertNotIn("timeline", receipt)
        private = self.client.get(order_path, headers=headers).json()
        self.assertEqual(private["timeline"][0]["stage"], "cancelled")
        filtered = self.client.get("/api/admin/orders", params={"stage": "cancelled", "q": EMAIL}, headers=headers).json()
        self.assertEqual([item["id"] for item in filtered["orders"]], [order["id"]])

    def test_customer_directory_excludes_secrets_and_links_order_history(self):
        headers = self.owner_headers()
        self.db.velune_users.insert_one({
            "_id": EMAIL, "name": "Velune Shopper", "country": "IN", "verified_at": auth.now(),
            "password_hash": "never-return-this", "credential_version": 1,
        })
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        order = self.checkout(self.sample_checkout(items)).json()
        self.assertEqual(self.client.get("/api/admin/customers").status_code, 401)
        result = self.client.get("/api/admin/customers", params={"q": " SHOPPER "}, headers=headers)
        self.assertEqual(result.status_code, 200)
        self.assertEqual([person["email"] for person in result.json()["customers"]], [EMAIL])
        self.assertNotIn("password_hash", result.text)
        detail = self.client.get("/api/admin/customers/detail", params={"email": EMAIL}, headers=headers)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["recent_orders"][0]["id"], order["id"])
        self.assertNotIn("never-return-this", detail.text)

    def test_checkout_requires_customer_and_stores_one_private_pdf(self):
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        body = self.sample_checkout(items)
        self.assertEqual(self.client.post("/api/orders", json=body).status_code, 401)
        headers = self.shopper_headers()
        wrong_owner = self.shopper_headers("other@example.com")
        self.assertEqual(self.client.post("/api/orders", json=body, headers=wrong_owner).status_code, 422)
        self.assertEqual(self.checkout({**body, "expected_total": 1}).status_code, 409)
        transaction = self.checkout(body)
        self.assertEqual(transaction.status_code, 201, transaction.text)
        order = transaction.json()
        self.assertEqual(order["payment"], "pay_on_delivery")
        self.assertEqual(order["status"], "Order placed")
        path = "/api/me/orders/" + order["id"]
        self.assertEqual(self.client.get("/api/orders/" + order["id"]).status_code, 404)
        self.assertEqual(self.client.get(path, headers=wrong_owner).status_code, 404)
        self.assertEqual(self.client.get(path + "/receipt").status_code, 401)
        self.assertEqual(self.client.get(path + "/receipt", headers=wrong_owner).status_code, 404)
        receipt = self.client.get(path + "/receipt", headers=headers)
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(receipt.headers["content-type"], "application/pdf")
        self.assertIn("attachment", receipt.headers["content-disposition"])
        self.assertIn("no-store", receipt.headers["cache-control"])
        self.assertTrue(receipt.content.startswith(b"%PDF"))
        self.assertEqual(self.checkout(body).json()["id"], order["id"])
        self.assertEqual(self.client.get(path + "/receipt", headers=headers).content, receipt.content)
        self.assertEqual(len(self.client.get("/api/me/orders", headers=headers).json()["orders"]), 1)
        self.assertEqual(self.client.get("/api/me/orders", headers=wrong_owner).json()["orders"], [])

    def test_checkout_accepts_pasted_and_local_digit_postal_codes(self):
        from addressing import normalize_postcode, postcode_error

        samples = (
            ("IN", " ५६० ००१ ", "560001"),
            ("IN", "５６０００１", "560001"),
            ("US", "02108 1234", "02108-1234"),
            ("GB", "sw1a1aa", "SW1A 1AA"),
            ("CA", "m5v3l9", "M5V 3L9"),
            ("AU", "0200", "0200"),
        )
        for country, entered, canonical in samples:
            with self.subTest(country=country, entered=entered):
                self.assertEqual(normalize_postcode(country, entered), canonical)
                self.assertIsNone(postcode_error(country, canonical))

        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        checkout = self.sample_checkout(items)
        checkout["delivery"]["postcode"] = " ५६० ००१ "
        order = self.checkout(checkout)
        self.assertEqual(order.status_code, 201, order.text)
        path = "/api/me/orders/" + order.json()["id"]
        details = self.client.get(path, headers=self.shopper_headers()).json()
        self.assertEqual(details["delivery"]["postcode"], "560001")

        checkout["request_id"] = str(uuid4())
        checkout["delivery"]["postcode"] = "56001"
        invalid = self.checkout(checkout)
        self.assertEqual(invalid.status_code, 422)
        self.assertIn("6-digit PIN code for India", invalid.json()["detail"])

    def test_address_suggestions_are_country_scoped_and_support_aliases(self):
        regions = self.client.get("/api/addresses/suggestions", params={"country": "IN", "field": "region", "q": "kar"}).json()
        self.assertIn({"city": "", "region": "Karnataka"}, regions)
        cities = self.client.get("/api/addresses/suggestions", params={
            "country": "IN", "field": "city", "q": "Bangalore", "region": "Karnataka",
        }).json()
        self.assertIn({"city": "Bengaluru", "region": "Karnataka"}, cities)
        self.assertNotIn({"city": "", "region": "Karnataka"}, self.client.get("/api/addresses/suggestions", params={
            "country": "CA", "field": "region", "q": "kar",
        }).json())

    def test_postal_lookup_returns_locations_and_retains_manual_entry(self):
        import addressing

        response = addressing.httpx.Response(
            200, request=addressing.httpx.Request("GET", "https://api.postalpincode.in/pincode/560001"),
            json=[{"PostOffice": [{"District": "Bengaluru", "State": "Karnataka"}]}],
        )
        addressing.postal_places.cache_clear()
        self.addCleanup(addressing.postal_places.cache_clear)
        with patch.object(addressing.httpx, "get", return_value=response) as get:
            found = self.client.get("/api/addresses/postal-code", params={"country": "IN", "postcode": "５６０ ００１"}).json()
            self.assertEqual(found, {"postcode": "560001", "places": [{"city": "Bengaluru", "region": "Karnataka"}]})
            self.assertEqual(get.call_args.args[0], "https://api.postalpincode.in/pincode/560001")

        uk_url = "https://api.postcodes.io/postcodes/SW1A1AA"
        uk_response = addressing.httpx.Response(
            200, request=addressing.httpx.Request("GET", uk_url),
            json={"result": {"bua": "City of Westminster", "country": "England", "region": "London"}},
        )
        with patch.object(addressing.httpx, "get", return_value=uk_response) as get:
            found = self.client.get("/api/addresses/postal-code", params={"country": "GB", "postcode": "sw1a1aa"}).json()
            self.assertEqual(found, {"postcode": "SW1A 1AA", "places": [{"city": "London", "region": "England"}]})
            self.assertEqual(get.call_args.args[0], uk_url)

        addressing.postal_places.cache_clear()
        with patch.object(addressing.httpx, "get", side_effect=addressing.httpx.ConnectError("test error")):
            fallback = self.client.get("/api/addresses/postal-code", params={"country": "IN", "postcode": "560001"}).json()
            self.assertTrue(fallback["unavailable"])
            self.assertEqual(fallback["places"], [])

    def test_address_book_reuses_defaults_and_is_private(self):
        owner, stranger = self.shopper_headers(), self.shopper_headers("another@example.com")
        url = "/api/me/addresses"
        address = {
            "label": "Home", "name": "Velune Shopper", "country": "IN", "address": "20 Museum Road",
            "city": "Bengaluru", "state": "Karnataka", "postcode": "560 001",
        }
        self.assertEqual(self.client.get(url).status_code, 401)
        home = self.client.post(url, headers=owner, json=address)
        self.assertEqual(home.status_code, 201, home.text)
        self.assertEqual(home.json()["postcode"], "560001")
        work = self.client.post(url, headers=owner, json={**address, "label": "Work"}).json()
        target = url + "/" + work["id"]
        self.assertEqual(self.client.get(url, headers=stranger).json(), [])
        self.assertEqual(self.client.put(target, headers=stranger, json=address).status_code, 404)
        updated = self.client.put(target, headers=owner, json={**address, "label": "Office"})
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(self.client.post(target + "/default", headers=owner).status_code, 200)
        saved = self.client.get(url, headers=owner)
        self.assertIn("no-store", saved.headers["Cache-Control"])
        self.assertEqual(saved.json()[0]["label"], "Office")
        self.assertTrue(saved.json()[0]["is_default"])
        self.assertEqual(self.client.delete(target, headers=stranger).status_code, 404)
        self.assertEqual(self.client.delete(target, headers=owner).status_code, 200)
        self.assertTrue(self.client.get(url, headers=owner).json()[0]["is_default"])

    def test_checkout_address_save_retry_does_not_create_another_address(self):
        headers = self.shopper_headers()
        request_id = str(uuid4())
        path = "/api/me/addresses?request_id=" + request_id
        address = {"label": "Work", "name": "Velune Shopper", "country": "IN", "address": "Museum Road",
                   "house": "24B", "phone": "8123456789", "city": "Bengaluru", "state": "Karnataka",
                   "postcode": "560 001"}
        first = self.client.post(path, headers=headers, json=address)
        self.assertEqual(first.status_code, 201, first.text)
        self.assertEqual(first.json()["id"], request_id)
        self.assertEqual(self.client.post(path, headers=headers, json=address).json(), first.json())
        self.assertEqual(self.client.post(path, headers=headers, json={**address, "label": "Home"}).status_code, 409)
        self.assertEqual(len(self.client.get("/api/me/addresses", headers=headers).json()), 1)

    def test_delivery_rules_and_order_progress_use_real_authorization(self):
        admin = self.owner_headers()
        market_url = "/api/admin/delivery-markets/IN"
        rules = self.client.get("/api/admin/delivery-markets", headers=admin).json()
        self.assertIn("Karnataka", next(market["region_options"] for market in rules if market["code"] == "IN"))
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        self.assertEqual(self.client.patch(market_url, json={"enabled": False}).status_code, 401)
        self.assertEqual(self.client.patch(market_url, headers=admin, json={"enabled": False}).status_code, 200)
        self.assertEqual(self.client.post("/api/quote", json={"items": items}).status_code, 422)
        self.assertEqual(self.client.patch(market_url, headers=admin, json={"enabled": True, "regions": ["Karnataka"]}).status_code, 200)
        self.assertEqual(self.checkout(self.sample_checkout(items)).status_code, 422)
        payload = self.sample_checkout(items)
        payload["delivery"].update(state="karnataka", city="Bengaluru", postcode="560001")
        placed = self.checkout(payload)
        self.assertEqual(placed.status_code, 201, placed.text)
        identifier = placed.json()["id"]
        path = "/api/admin/orders/" + identifier + "/fulfillment"
        for expected, stage in (("unfulfilled", "processing"), ("processing", "shipped"), ("shipped", "out_for_delivery")):
            response = self.client.patch(path, headers=admin, json={
                "expected": expected, "stage": stage, "carrier": "Local courier", "tracking_number": "REF-123",
            })
            self.assertEqual(response.status_code, 200, response.text)
        viewed = self.client.get("/api/me/orders/" + identifier, headers=self.shopper_headers()).json()
        self.assertEqual(viewed["status"], "Out for delivery")
        self.assertEqual([event["stage"] for event in viewed["progress"]], ["processing", "shipped", "out_for_delivery"])
        self.assertTrue(all("by" not in event for event in viewed["progress"]))
        self.assertEqual(viewed["tracking"], {"carrier": "Local courier", "number": "REF-123"})

    def test_street_lookup_does_not_return_other_countries_and_reverse_validates_coordinates(self):
        import geocoding

        path = "/api/addresses"
        owner = self.shopper_headers()
        road = {"properties": {
            "street": "Museum Road", "housenumber": "20", "countrycode": "IN", "state": "Karnataka",
            "city": "Bengaluru", "postcode": "560001",
        }}
        body = {"q": "Museum Road", "country": "IN", "city": "Bengaluru"}
        self.assertEqual(self.client.post(path + "/street", json=body).status_code, 401)
        with patch.dict(os.environ, {"GEOAPIFY_API_KEY": ""}), patch.object(geocoding, "lookup", return_value=[road, {"properties": {**road["properties"], "countrycode": "GB"}}]) as lookup:
            places = self.client.post(path + "/street", headers=owner, json=body).json()
            self.assertEqual([(place["house"], place["address"]) for place in places], [("20", "Museum Road")])
            self.assertEqual(lookup.call_args.args[1]["countrycode"], "in")
            found = self.client.post(path + "/reverse", headers=owner, json={"latitude": 12.975581, "longitude": 77.605611})
            self.assertEqual(found.json()["postcode"], "560001")
            self.assertEqual(lookup.call_args.args[1]["lat"], 12.97558)
            self.assertEqual(self.client.post(path + "/reverse", headers=owner, json={"latitude": 100, "longitude": 77}).status_code, 422)

    def test_configured_geoapify_uses_country_postcode_and_location_accuracy(self):
        import geocoding

        item = {"country_code": "in", "street": "Museum Road", "housenumber": "20", "city": "Bengaluru",
                "state": "Karnataka", "postcode": "560001", "result_type": "building", "distance": 12}
        owner = self.shopper_headers()
        with patch.dict(os.environ, {"GEOAPIFY_API_KEY": "test-configured-key"}), patch.object(geocoding, "geoapify", return_value=[item]) as geo:
            autocomplete = self.client.post("/api/addresses/street", headers=owner, json={
                "country": "IN", "q": "Museum", "city": "Bengaluru", "postcode": "560 001",
            })
            self.assertEqual(autocomplete.json()[0]["provider"], "geoapify")
            self.assertEqual(geo.call_args.args[1]["filter"], "countrycode:in")
            self.assertIn("560001", geo.call_args.args[1]["text"])
            coarse = self.client.post("/api/addresses/reverse", headers=owner, json={
                "latitude": 12.975581, "longitude": 77.605611, "accuracy": 400,
            }).json()
            self.assertTrue(coarse["approximate"])
            self.assertEqual(coarse["address"], "")
            self.assertEqual(coarse["postcode"], "560001")
            self.assertEqual(geo.call_args.args[1]["lat"], 12.976)

    def test_detailed_delivery_and_order_photos_are_preserved(self):
        owner = self.shopper_headers()
        admin = self.owner_headers()
        phone = phonenumbers.example_number_for_type("IN", phonenumbers.PhoneNumberType.MOBILE)
        local_phone = phonenumbers.format_number(phone, phonenumbers.PhoneNumberFormat.NATIONAL)
        expected_phone = phonenumbers.format_number(phone, phonenumbers.PhoneNumberFormat.E164)
        items = [{"slug": "sunday-shirt", "option": "S", "quantity": 1}]
        payload = self.sample_checkout(items)
        payload["delivery"].update(address="Museum Road", house="24B", building="Second floor", landmark="Opposite the museum", phone=local_phone)
        invalid = {**payload, "delivery": {**payload["delivery"], "phone": "123"}}
        self.assertEqual(self.client.post("/api/orders", headers=owner, json=invalid).status_code, 422)
        invalid = {**payload, "delivery": {**payload["delivery"], "house": ""}}
        self.assertEqual(self.client.post("/api/orders", headers=owner, json=invalid).status_code, 422)
        saved = self.client.post("/api/me/addresses", headers=owner, json={**payload["delivery"], "label": "Home", "country": "IN"})
        self.assertEqual(saved.status_code, 201, saved.text)
        self.assertEqual(saved.json()["phone"], expected_phone)
        placed = self.client.post("/api/orders", headers=owner, json=payload)
        self.assertEqual(placed.status_code, 201, placed.text)
        order = placed.json()
        pdf = self.client.get("/api/me/orders/" + order["id"] + "/receipt", headers=owner)
        self.assertIn(b"/Subtype /Image", pdf.content)
        photograph = order["items"][0]["image"]
        detail_url = "/api/me/orders/" + order["id"]
        self.assertEqual(self.client.get(detail_url, headers=owner).json()["delivery"]["phone"], expected_phone)
        self.assertEqual(self.client.get("/api/admin/orders/" + order["id"], headers=admin).json()["delivery"]["house"], "24B")
        self.assertEqual(self.client.post("/api/orders", headers=owner, json=payload).json()["id"], order["id"])
        with main.database(write=True) as db:
            existing = db.execute("SELECT receipt FROM orders WHERE id = ?", (order["id"],)).fetchone()
            historical = json.loads(existing["receipt"])
            historical["items"][0].pop("image")
            db.execute("UPDATE orders SET receipt = ? WHERE id = ?", (json.dumps(historical), order["id"]))
        self.assertEqual(self.client.get("/api/me/orders", headers=owner).json()["orders"][0]["items"][0]["image"], photograph)
        self.assertEqual(self.client.get(detail_url, headers=owner).json()["items"][0]["image"], photograph)
    def test_customer_cancellation_creates_private_staff_and_customer_emails_once(self):
        admin = self.owner_headers()
        owner = self.shopper_headers()
        outsider = self.shopper_headers("outsider@example.com")
        settings = self.client.put("/api/admin/email/recipients", headers=admin,
                                   json={"recipients": ["ops@example.com", "OPS@example.com"]})
        self.assertEqual(settings.json()["recipients"], ["ops@example.com"])
        payload = self.sample_checkout([{"slug": "sunday-shirt", "option": "S", "quantity": 1}])
        order = self.client.post("/api/orders", headers=owner, json=payload).json()
        self.assertEqual(self.client.post("/api/orders", headers=owner, json=payload).status_code, 201)
        path = "/api/me/orders/" + order["id"]
        self.assertEqual(self.client.post(path + "/cancel", headers=outsider, json={"reason": "Ordered twice"}).status_code, 404)
        for _ in range(2):
            self.assertEqual(self.client.post(path + "/cancel", headers=owner, json={"reason": "<test> Ordered twice"}).status_code, 200)
        details = self.client.get("/api/admin/orders/" + order["id"], headers=admin).json()
        self.assertEqual(details["cancellation"]["source"], "customer")
        self.assertEqual(details["cancellation"]["reason"], "<test> Ordered twice")
        with main.database() as connection:
            jobs = list(connection.execute("SELECT * FROM email_outbox ORDER BY rowid"))
        self.assertEqual([job["recipient"] for job in jobs], [EMAIL, "ops@example.com", "owner@example.com"] * 2)
        self.assertIn("<img", jobs[0]["html_body"])
        self.assertIn("&lt;test&gt; Ordered twice", jobs[-1]["html_body"])

    def test_campaign_only_queues_opted_in_customers_and_staff(self):
        admin = self.owner_headers()
        opted_in = self.shopper_headers()
        self.shopper_headers("no-offers@example.com")
        self.db.velune_users.update_many({}, {"$set": {"verified_at": auth.now()}})
        self.client.patch("/api/auth/me", headers=opted_in, json={
            "name": "Shopper", "country": "IN", "marketing_opt_in": True,
        })
        campaign = {"id": str(uuid4()), "promotion_id": 1, "title": "Your Velune offer", "intro": "Shop the latest edit."}
        for _ in range(2):
            response = self.client.post("/api/admin/email/campaigns", headers=admin, json=campaign)
            self.assertEqual(response.status_code, 202, response.text)
            self.assertEqual(response.json()["subscribers"], 1)
        with main.database() as connection:
            jobs = list(connection.execute("SELECT * FROM email_outbox WHERE campaign_id = ?", (campaign["id"],)))
        subscribed = next(job for job in jobs if job["kind"] == "marketing")
        self.assertEqual(subscribed["recipient"], EMAIL)
        self.assertIn("Unsubscribe from offers", subscribed["html_body"])
        self.assertEqual(len(jobs), 2)
        token = self.db.velune_users.find_one({"_id": EMAIL})["marketing_token"]
        self.assertEqual(self.client.post("/api/auth/unsubscribe", json={"token": token}).status_code, 204)
        self.assertFalse(self.db.velune_users.find_one({"_id": EMAIL})["marketing_opt_in"])
    def test_avatar_upload_resizes_and_updates_only_the_signed_in_account(self):
        from io import BytesIO
        from PIL import Image
        from unittest.mock import AsyncMock

        owner = self.shopper_headers()
        picture = BytesIO()
        Image.new("RGB", (640, 400), "#eeddef").save(picture, "PNG")
        url = "https://res.cloudinary.com/example/image/upload/v1/velune/avatars/image.jpg"
        with patch("customer_media.store_image", new_callable=AsyncMock, return_value={"url": url}) as upload:
            result = self.client.post("/api/me/avatar", headers={**owner, "Content-Type": "image/png"}, content=picture.getvalue())
            self.assertEqual(result.status_code, 201, result.text)
            self.assertEqual(Image.open(BytesIO(upload.call_args.args[1])).size, (512, 512))
        self.assertEqual(self.client.get("/api/auth/me", headers=owner).json()["user"]["avatar"], url)
        with patch("customer_media.delete_avatar"):
            self.assertIsNone(self.client.delete("/api/me/avatar", headers=owner).json()["avatar"])

    def test_invalid_geoapify_uses_photon(self):
        import geocoding
        from fastapi import HTTPException

        owner = self.shopper_headers()
        place = {"properties": {"countrycode": "IN", "street": "Museum Road", "city": "Bengaluru"}}
        with patch.dict(os.environ, {"GEOAPIFY_API_KEY": "invalid"}), \
                patch.object(geocoding, "geoapify", side_effect=HTTPException(503)), \
                patch.object(geocoding, "lookup", return_value=[place]):
            data = self.client.post("/api/addresses/street", headers=owner, json={"country": "IN", "q": "Museum"}).json()
            self.assertEqual(data[0]["provider"], "photon")

    def test_staff_invitation_permissions_revocation_and_order_recipients(self):
        import re
        from admin_auth import deliver_message

        owner = self.owner_headers()
        staff_api = "/api/admin/staff"
        manager = "manager@example.com"
        body = {"email": manager, "role": "manager", "permissions": ["catalog"]}
        with patch("admin_auth.deliver_message", autospec=deliver_message, return_value=True) as relay:
            invited = self.client.post(staff_api + "/invite", headers=owner, json=body)
        self.assertEqual(invited.status_code, 202, invited.text)
        link_token = re.search(r"#token=([A-Za-z0-9_-]{43})", relay.call_args.args[3])[1]
        self.assertNotIn(link_token, invited.text)
        pending = self.client.get(staff_api, headers=owner).json()["staff"]
        self.assertEqual([item["status"] for item in pending], ["active", "invited"])
        self.assertNotIn(link_token, str(pending))
        self.assertEqual(self.client.post("/api/admin/login", json={"email": manager, "password": PASSWORD}).status_code, 401)
        payload = {"token": link_token, "password": PASSWORD}
        self.assertEqual(self.client.post(staff_api + "/accept", json=payload).status_code, 204)
        self.assertEqual(self.client.post(staff_api + "/accept", json=payload).status_code, 400)
        login = self.client.post("/api/admin/login", json={"email": manager, "password": PASSWORD})
        self.assertEqual(login.status_code, 200, login.text)
        manager_headers = {"Authorization": "Bearer " + login.json()["session"]}
        self.assertEqual(self.client.get("/api/admin/products", headers=manager_headers).status_code, 200)
        self.assertEqual(self.client.get("/api/admin/orders", headers=manager_headers).status_code, 403)
        self.assertEqual(self.client.post("/api/admin/media/copy", headers=manager_headers).status_code, 415)
        self.assertEqual(self.client.get(staff_api, headers=manager_headers).status_code, 403)

        updated = self.client.patch(staff_api, params={"email": manager}, headers=owner,
                                    json={"role": "manager", "permissions": ["orders"], "enabled": True})
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(self.client.get("/api/admin/products", headers=manager_headers).status_code, 403)
        self.assertEqual(self.client.get("/api/admin/orders", headers=manager_headers).status_code, 200)
        self.client.put("/api/admin/email/recipients", headers=owner, json={"recipients": [manager]})
        response = self.checkout(self.sample_checkout([{"slug": "sunday-shirt", "option": "S", "quantity": 1}]))
        self.assertEqual(response.status_code, 201, response.text)
        detail = self.client.get("/api/admin/orders/" + response.json()["id"], headers=owner).json()
        self.assertEqual(sorted(row["recipient"] for row in detail["mail"]), sorted([EMAIL, manager, "owner@example.com"]))
        self.assertTrue(all(row["status"] == "queued" for row in detail["mail"]))
        for enabled in (False, True):
            changed = self.client.patch(staff_api, params={"email": manager}, headers=owner,
                                        json={"role": "manager", "permissions": ["orders"], "enabled": enabled})
            self.assertEqual(changed.status_code, 200)
            self.assertEqual(self.client.get("/api/admin/me", headers=manager_headers).status_code, 401)
        primary = self.client.patch(staff_api, params={"email": "owner@example.com"}, headers=owner,
                                    json={"role": "manager", "permissions": [], "enabled": False})
        self.assertEqual(primary.status_code, 409)

    def test_product_gallery_and_home_visibility_persist(self):
        owner = self.owner_headers()
        api = "/api/admin/products/sunday-shirt"
        product = self.client.get(api, headers=owner).json()
        gallery = [product["image"], "/images/bag.jpg"]
        variants = [{**item, "expected": item["stock"]} for item in product["variants"]]
        updated = self.client.patch(api, headers=owner, json={**product, "variants": variants, "images": gallery, "show_on_home": False})
        self.assertEqual(updated.status_code, 200, updated.text)
        public = next(row for row in self.client.get("/api/products").json() if row["slug"] == "sunday-shirt")
        self.assertEqual(public["images"], gallery)
        self.assertFalse(public["show_on_home"])

    def test_photo_descriptions_follow_images_and_publication_preserves_stock(self):
        owner = self.owner_headers()
        api = "/api/admin/products/sunday-shirt"
        product = self.client.get(api, headers=owner).json()
        cover, alternate = product["image"], "/images/bag.jpg"
        gallery = [alternate, cover]
        metadata = [
            {"url": cover, "alt": "  The shirt from the front  ", "caption": "Original view"},
            {"url": alternate, "alt": "The shirt styled with a bag", "caption": "A closer look"},
        ]
        variants = [{**item, "expected": item["stock"]} for item in product["variants"]]
        changes = {**product, "image": alternate, "images": gallery, "photo_details": metadata, "variants": variants,
                   "homepage_priority": 20, "materials_and_care": "Wash cold.", "fit_notes": "Relaxed fit."}
        saved = self.client.patch(api, headers=owner, json=changes)
        self.assertEqual(saved.status_code, 200, saved.text)
        result = saved.json()
        self.assertEqual(result["images"], gallery)
        self.assertEqual([photo["url"] for photo in result["photo_details"]], gallery)
        self.assertEqual(result["alt"], metadata[1]["alt"])
        self.assertEqual(result["photo_details"][1]["alt"], metadata[0]["alt"].strip())
        self.assertEqual(result["homepage_priority"], 20)
        self.assertEqual(result["fit_notes"], "Relaxed fit.")
        bad = {**changes, "photo_details": metadata + [{"url": "/images/hero.jpg"}]}
        self.assertEqual(self.client.patch(api, headers=owner, json=bad).status_code, 422)

        path = api + "/publication"
        unpublish = {"active": False, "expected": True}
        self.assertEqual(self.client.patch(path, json=unpublish).status_code, 401)
        self.assertEqual(self.client.patch(path, headers=owner, json=unpublish).status_code, 200)
        self.assertEqual(self.client.patch(path, headers=owner, json=unpublish).status_code, 200)
        self.assertEqual(self.client.patch(api, headers=owner, json={**changes, "expected_active": True}).status_code, 409)
        self.assertFalse(any(item["slug"] == product["slug"] for item in self.client.get("/api/products").json()))
        quote = self.client.post("/api/quote", json={"items": [{"slug": product["slug"], "option": variants[0]["name"], "quantity": 1}]})
        self.assertEqual(quote.status_code, 422)
        self.assertEqual(self.client.patch(path, headers=owner, json={"active": True, "expected": False}).status_code, 200)
        restored = self.client.get(api, headers=owner).json()
        self.assertEqual(restored["variants"], product["variants"])
        self.assertEqual(restored["photo_details"], result["photo_details"])
        self.assertEqual(restored["materials_and_care"], "Wash cold.")

    def test_auth_appearance_public_read_and_catalog_admin_write(self):
        public = "/api/auth-appearance"
        admin = "/api/admin/auth-appearance"
        defaults = self.client.get(public).json()
        self.assertEqual(defaults["layout"], "image-left")
        self.assertEqual(self.client.get(admin).status_code, 401)
        self.assertEqual(self.client.put(admin, json={"layout": "form-only"}).status_code, 401)
        owner = self.owner_headers()
        saved = self.client.put(admin, headers=owner, json={
            "layout": "image-right", "image": "/images/trench.jpg", "image_alt": "Velune trench coat",
            "heading": "The new collection", "focal_point": "top", "show_mobile_image": False,
        })
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self.client.get(public).json(), saved.json())
        invalid = self.client.put(admin, headers=owner, json={"image": "https://example.com/untrusted.jpg"})
        self.assertEqual(invalid.status_code, 422)
        self.assertEqual(self.client.get(public).json()["image"], "/images/trench.jpg")

    def test_homepage_settings_and_admin_order_date_filter(self):
        owner = self.owner_headers()
        homepage = "/api/admin/homepage"
        self.assertEqual(self.client.put(homepage, json={"layout": "banner"}).status_code, 401)
        saved = self.client.put(homepage, headers=owner, json={
            "layout": "catalog", "section_order": ["collections", "promotions", "featured", "services"],
            "hero": {"title": "The holiday edit", "image": "/images/bag.jpg", "eyebrow": "Winter collection",
                     "action_label": "Shop the tote", "destination": "product", "destination_value": "studio-bag"},
            "offer": {"title": "Holiday offer", "text": "This weekend", "enabled": False},
            "category_tiles": {"Accessories": {"title": "Finishing touches", "image": "/images/hero.jpg", "destination": "offers"}},
            "category_order": ["Accessories", "Clothing"],
            "featured_products": ["studio-bag", "sunday-shirt"],
            "featured_link": {"enabled": False},
            "collections_link": {"action_label": "Find a new favourite", "destination": "in-stock"},
            "shortcuts": {"delivery": {"title": "Shipping details"}, "favourites": {"enabled": False}},
            "show_featured": False, "show_services": False, "featured_count": 4,
        })
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self.client.get("/api/homepage").json(), saved.json())
        self.assertEqual(saved.json()["hero"]["destination_value"], "studio-bag")
        self.assertEqual(saved.json()["section_order"][0], "collections")
        self.assertEqual(saved.json()["category_tiles"]["Accessories"]["image"], "/images/hero.jpg")
        self.assertEqual(saved.json()["featured_products"], ["studio-bag", "sunday-shirt"])
        self.assertEqual(saved.json()["category_order"], ["Accessories", "Clothing"])
        self.assertEqual(saved.json()["collections_link"]["action_label"], "Find a new favourite")
        self.assertFalse(saved.json()["featured_link"]["enabled"])
        self.assertEqual(saved.json()["shortcuts"]["delivery"]["title"], "Shipping details")
        duplicate = self.client.put(homepage, headers=owner, json={"featured_products": ["studio-bag", "studio-bag"]})
        self.assertEqual(duplicate.status_code, 422)
        bad = self.client.put(homepage, headers=owner, json={"hero": {"destination": "product"}})
        self.assertEqual(bad.status_code, 422)
        bad_order = self.client.put(homepage, headers=owner, json={"section_order": ["collections", "collections"]})
        self.assertEqual(bad_order.status_code, 422)
        self.assertEqual(self.client.get("/api/homepage").json(), saved.json())
        result = self.checkout(self.sample_checkout([{"slug": "sunday-shirt", "option": "S", "quantity": 1}])).json()
        day = result["placed_at"][:10]
        orders = "/api/admin/orders"
        filtered = self.client.get(orders, headers=owner, params={"start": day, "end": day}).json()
        self.assertEqual([order["id"] for order in filtered["orders"]], [result["id"]])
        excluded = self.client.get(orders, headers=owner, params={"end": "2001-01-01"}).json()
        self.assertEqual(excluded["orders"], [])
        self.assertEqual(self.client.get(orders, headers=owner, params={"start": day, "end": "2001-01-01"}).status_code, 422)

    def test_street_geocoder_retries_without_city_when_provider_returns_unusable_results(self):
        import geocoding

        owner = self.shopper_headers()
        road = {"properties": {"street": "MG Road", "countrycode": "IN", "city": "Bengaluru", "postcode": "560001"}}
        with patch.dict(os.environ, {"GEOAPIFY_API_KEY": "configured-key"}), \
                patch.object(geocoding, "geoapify", return_value=[{"country_code": "in", "city": "Bengaluru"}]), \
                patch.object(geocoding, "lookup", side_effect=[[], [road]]) as photon:
            response = self.client.post("/api/addresses/street", headers=owner, json={
                "q": "MG Road", "country": "IN", "city": "Wrong city",
            })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()[0]["provider"], "photon")
        self.assertNotIn("Wrong city", photon.call_args.args[1]["q"])

    def test_product_colour_persists_and_rejects_invalid_values(self):
        owner = self.owner_headers()
        api = "/api/admin/products/sunday-shirt"
        product = self.client.get(api, headers=owner).json()
        variants = [{**item, "expected": item["stock"]} for item in product["variants"]]
        settings = {**product, "variants": variants, "color_hex": "#c6a179", "color_group": "sunday-shirt"}
        updated = self.client.patch(api, headers=owner, json=settings)
        self.assertEqual(updated.status_code, 200, updated.text)
        self.assertEqual(updated.json()["color_hex"], "#C6A179")
        self.assertEqual(self.client.patch(api, headers=owner, json={**settings, "color_hex": "rgb(255,0,0)"}).status_code, 422)
        self.assertEqual(self.client.patch(api, headers=owner, json={**settings, "color_group": "Sunday Shirt!"}).status_code, 422)

        for field in ("color_hex", "color_group"):
            del settings[field]
        self.assertEqual(self.client.patch(api, headers=owner, json=settings).status_code, 200)
        public = next(row for row in self.client.get("/api/products").json() if row["slug"] == "sunday-shirt")
        self.assertEqual(public["color_hex"], "#C6A179")
        self.assertEqual(public["color_group"], "sunday-shirt")

    def test_mail_worker_delivers_individually_and_records_relay_acceptance(self):
        import store_mail

        with main.database(write=True) as connection:
            store_mail.queue(connection, "test-order:mail", EMAIL, ("Velune receipt", "Order text", "<p>Order HTML</p>"))
        with patch.object(store_mail, "deliver_message", return_value=True) as send:
            self.assertTrue(store_mail.send_next(main.database))
            self.assertFalse(store_mail.send_next(main.database))
        self.assertEqual(send.call_args.args[1:], (EMAIL, "Velune receipt", "Order text", "<p>Order HTML</p>"))
        self.assertIn("identifier", send.call_args.kwargs)
        with main.database() as connection:
            self.assertEqual(connection.execute("SELECT status FROM email_outbox").fetchone()["status"], "sent")
    def test_inventory_crud_and_bulk_stock_rollback(self):
        owner = self.owner_headers()
        base = "/api/admin/inventory"
        slug = "sunday-shirt"
        self.assertEqual(self.client.post(f"{base}/{slug}/variants", headers=owner, json={"name": "Tall", "stock": 0}).status_code, 201)
        record = self.client.get("/api/admin/products/" + slug, headers=owner).json()
        initial = next(item["stock"] for item in record["variants"] if item["name"] == "S")
        row = {"slug": slug, "option": "Tall", "stock": 3, "expected": 0}
        other = {"slug": slug, "option": "S", "stock": 4, "expected": initial + 1}
        self.assertEqual(self.client.patch(base, headers=owner, json={"changes": [row, other]}).status_code, 409)
        self.assertEqual(self.client.patch(base, headers=owner, json={"changes": [row]}).status_code, 200)
        self.assertEqual(self.client.delete(f"{base}/{slug}/variants?option=Tall", headers=owner).status_code, 409)
        self.assertEqual(self.client.patch(base, headers=owner, json={"changes": [{**row, "stock": 0, "expected": 3}]}).status_code, 200)
        self.assertEqual(self.client.delete(f"{base}/{slug}/variants?option=Tall", headers=owner).status_code, 204)
        listing = self.client.get("/api/admin/products/" + slug, headers=owner).json()
        self.assertNotIn("Tall", [item["name"] for item in listing["variants"]])

    def test_category_transfer_and_campaign_artwork_preview(self):
        owner = self.owner_headers()
        categories = self.client.get("/api/admin/categories", headers=owner).json()
        source = next(row for row in categories if row["name"] == "Clothing")
        replacement = self.client.post("/api/admin/categories", headers=owner, json={"name": "Wardrobe"}).json()
        response = self.client.delete(f'/api/admin/categories/{source["id"]}?move_to={replacement["id"]}', headers=owner)
        self.assertEqual(response.status_code, 204, response.text)
        self.assertEqual(self.client.get("/api/admin/products/sunday-shirt", headers=owner).json()["category"], "Wardrobe")
        preview = self.client.post("/api/admin/email/preview", headers=owner, json={
            "id": str(uuid4()), "title": "Seasonal offer", "intro": "Shop this collection.", "promotion_id": 1,
            "image": "/images/bag.jpg", "image_alt": "A brown bag", "preview_text": "Open for details",
        })
        self.assertEqual(preview.status_code, 200, preview.text)
        self.assertIn("/images/bag.jpg", preview.json()["html"])
        self.assertIn("Open for details", preview.json()["html"])
        with main.database() as connection:
            self.assertEqual(connection.execute("SELECT count(*) FROM email_outbox").fetchone()[0], 0)

    def test_assistant_uses_live_cart_and_private_chat_history(self):
        public_api = "/api/catalog/assistant"
        private_api = "/api/me/assistant"
        chats_api = private_api + "/chats"
        shopper = self.shopper_headers()
        other = self.shopper_headers("other-assistant@example.com")
        bag = [{"slug": "sunday-shirt", "option": "S", "quantity": 2}]

        with patch("main.check_limit"), patch("main.ask_catalog") as model:
            bought = self.client.post(public_api, json={"question": "What is in my bag?", "country": "US", "bag": bag})
            self.assertEqual(bought.json()["products"], ["sunday-shirt"])
            self.assertIn("USD 43.48", bought.json()["answer"])
            self.assertIn("2 × **The Sunday Shirt** (S)", bought.json()["answer"])
            empty = self.client.post(public_api, json={"question": "How much is it?", "topic": "bag"})
            self.assertIn("bag is empty", empty.json()["answer"])

            created = self.client.post(chats_api, headers=shopper)
            self.assertEqual(created.status_code, 201, created.text)
            chat = created.json()
            isolated = self.client.post(chats_api, headers=shopper).json()
            path = chats_api + "/" + chat["id"]
            question = {"question": "What is in my bag?", "chat_id": chat["id"], "bag": bag}
            denied = self.client.post(private_api, headers=other, json=question)
            self.assertEqual(denied.status_code, 404)
            self.assertEqual(self.client.get(path, headers=other).status_code, 404)
            self.assertEqual(self.client.delete(path, headers=other).status_code, 404)
            self.assertEqual(self.client.get(chats_api, headers=other).json(), [])

            answer = self.client.post(private_api, headers=shopper, json=question)
            self.assertEqual(answer.status_code, 200, answer.text)
            self.assertEqual(answer.json()["chat"]["title"], question["question"])
            self.assertIn("no-store", answer.headers["Cache-Control"])
            prior = self.client.get(path, headers=shopper).json()
            self.assertEqual(prior["replies"][0]["id"], answer.json()["turn_id"])
            self.assertEqual(prior["replies"][0]["topic"], "bag")
            self.assertEqual(self.client.get(chats_api + "/" + isolated["id"], headers=shopper).json()["replies"], [])
            model.assert_not_awaited()
            model.return_value = {"answer": "Catalog reply", "products": [], "source": "catalog"}
            for identifier, prompt in ((chat["id"], "I prefer silver"),
                                       (chat["id"], "Can you suggest something for me?"),
                                       (isolated["id"], "Can you suggest something for me?")):
                self.assertEqual(self.client.post(private_api, headers=shopper, json={
                    "chat_id": identifier, "question": prompt,
                }).status_code, 200)
            contexts = [call.args[-1]["recent_shopping_questions"] for call in model.await_args_list]
            self.assertEqual(contexts, [[], ["I prefer silver"], []])

            self.assertEqual(self.client.delete(path, headers=shopper).status_code, 200)
            self.assertEqual(self.client.get(path, headers=shopper).status_code, 404)
            with main.database() as connection:
                self.assertEqual(connection.execute("SELECT count(*) FROM assistant_turns WHERE chat_id = ?", (chat["id"],)).fetchone()[0], 0)

    def test_workbook_import_is_validated_before_writes_and_category_icon_is_public(self):
        headers = self.owner_headers()
        category = self.client.post("/api/admin/categories", headers=headers, json={"name": "Studio", "icon": "gift"})
        self.assertEqual(category.status_code, 201, category.text)
        self.assertEqual(self.client.get("/api/category-icons").json()["Studio"], "gift")
        template = Path(main.__file__).resolve().parent.parent / "frontend/public/templates/velune-product-import.xlsx"
        workbook = load_workbook(template)
        sheet = workbook["Products"]
        details = ["test-studio", "Studio Bag", "Studio", "A canvas tote.", 1400, "Sand",
                   "https://res.cloudinary.com/demo/image/upload/v1/bag.jpg", "Sand canvas tote"]
        sheet.append(details + ["Small", 4, "Yes"])
        sheet.append(details + ["Large", 8, "Yes"])
        upload = BytesIO()
        workbook.save(upload)
        workbook.close()
        data = {**headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
        preview = self.client.post("/api/admin/product-import", headers=data, content=upload.getvalue())
        self.assertEqual(preview.json(), {"products": 1, "variants": 2, "imported": 0, "errors": []})
        self.assertEqual(self.client.get("/api/admin/products/test-studio", headers=headers).status_code, 404)
        applied = self.client.post("/api/admin/product-import?commit=true", headers=data, content=upload.getvalue())
        self.assertEqual(applied.json()["imported"], 1)
        retry = self.client.post("/api/admin/product-import?commit=true", headers=data, content=upload.getvalue())
        self.assertEqual(retry.json()["imported"], 0)
        self.assertEqual(retry.json()["errors"][0]["row"], 2)

    def test_checkout_threshold_fulfillment_delay_and_sales(self):
        owner = self.owner_headers()
        self.client.put("/api/admin/email/recipients", headers=owner, json={"recipients": ["stock-owner@example.com"]})
        inventory = self.client.get("/api/admin/products/sunday-shirt", headers=owner).json()
        stock = next(item["stock"] for item in inventory["variants"] if item["name"] == "S")
        adjusted = self.client.patch("/api/admin/inventory/sunday-shirt", headers=owner,
                                     json={"option": "S", "stock": 4, "expected": stock})
        self.assertEqual(adjusted.status_code, 200, adjusted.text)
        response = self.checkout(self.sample_checkout([{"slug": "sunday-shirt", "option": "S", "quantity": 1}]))
        self.assertEqual(response.status_code, 201, response.text)
        order = response.json()
        path = "/api/admin/orders/" + order["id"]
        progress = self.client.patch(path + "/fulfillment", headers=owner, json={"stage": "processing", "expected": "unfulfilled"})
        self.assertEqual(progress.status_code, 200, progress.text)
        estimate = (auth.now().date() + timedelta(days=7)).isoformat()
        body = {"expected_stage": "processing", "expected_date": estimate, "note": "Weather delay at the courier depot."}
        response = self.client.patch(path + "/delivery", headers=owner, json=body)
        self.assertTrue(response.json()["updated"], response.text)
        self.assertFalse(self.client.patch(path + "/delivery", headers=owner, json=body).json()["updated"])
        receipt = self.client.get("/api/me/orders/" + order["id"], headers=self.shopper_headers()).json()
        self.assertEqual(receipt["expected_delivery_date"], estimate)
        self.assertEqual(receipt["delivery_updates"][-1]["note"], body["note"])
        with main.database() as connection:
            units = connection.execute("SELECT stock FROM inventory WHERE slug = 'sunday-shirt' AND option = 'S'").fetchone()
            self.assertEqual(units["stock"], 3)
            events = [dict(row) for row in connection.execute("SELECT recipient, kind, text_body FROM email_outbox WHERE kind IN ('stock','delivery')")]
        self.assertEqual([row["kind"] for row in events], ["stock", "delivery", "delivery"])
        self.assertEqual(events[0]["recipient"], "stock-owner@example.com")
        self.assertEqual(events[-1]["recipient"], EMAIL)
        self.assertIn(estimate, events[-1]["text_body"])
        day = order["placed_at"][:10]
        for group in ("month", "year"):
            report = self.client.get("/api/admin/sales", headers=owner, params={"start": day, "end": day, "group": group, "currency": order["currency"]})
            self.assertEqual(report.status_code, 200, report.text)
            self.assertEqual(report.json()["totals"]["sales"], order["total"])
            self.assertEqual(report.json()["periods"][0]["orders"], 1)

    def test_campaign_targeting_matches_only_selected_subscribers(self):
        owner = self.owner_headers()
        self.client.put("/api/admin/email/recipients", headers=owner, json={"recipients": ["staff@example.com"]})
        for email, country, opted_in in [("one@example.com", "IN", True), ("two@example.com", "US", True),
                                         ("three@example.com", "IN", False)]:
            self.db.velune_users.insert_one({"_id": email, "name": email, "country": country, "verified_at": auth.now(),
                                            "marketing_token": "token-" + email, "marketing_opt_in": opted_in})
        campaign = {"id": str(uuid4()), "promotion_id": 1, "title": "Studio offer", "intro": "See our collection.",
                    "audience_country": "IN", "audience_emails": ["one@example.com", "two@example.com", "three@example.com"],
                    "staff_copy": False}
        preview = self.client.post("/api/admin/email/preview", headers=owner, json=campaign)
        self.assertEqual(preview.json()["audience"], 1)
        sent = self.client.post("/api/admin/email/campaigns", headers=owner, json=campaign)
        self.assertEqual(sent.status_code, 202, sent.text)
        with main.database() as connection:
            queued = connection.execute("SELECT recipient FROM email_outbox WHERE campaign_id = ?", (campaign["id"],)).fetchall()
        self.assertEqual([row["recipient"] for row in queued], ["one@example.com"])

    def test_assistant_navigation_and_order_access(self):
        public_api = "/api/catalog/assistant"
        private_api = "/api/me/assistant"
        with patch("main.check_limit"), patch("main.ask_catalog") as model:
            nav = self.client.post(public_api, json={"question": "Where are my favourites?"})
            self.assertEqual(nav.json()["links"], ["favourites"])
            guest = self.client.post(public_api, json={"question": "Where is my order?"})
            self.assertEqual(guest.json()["links"], ["sign-in"])
            self.assertEqual(self.client.post(private_api, json={"question": "Track my order"}).status_code, 401)

            order = self.checkout(self.sample_checkout([{"slug": "sunday-shirt", "option": "S", "quantity": 1}])).json()
            headers = self.shopper_headers()
            history = self.client.post(private_api, headers=headers, json={"question": "Show my order history"})
            self.assertEqual(history.status_code, 200, history.text)
            self.assertIn("no-store", history.headers["Cache-Control"])
            card = history.json()["orders"][0]
            self.assertEqual(card["id"], order["id"])
            self.assertEqual(card["items"][0]["image"], "/images/shirt.jpg")
            self.assertNotIn(EMAIL, history.text)
            self.assertNotIn("Example Street", history.text)

            by_product = self.client.post(private_api, headers=headers, json={"question": "Find my order for The Sunday Shirt"})
            self.assertEqual(by_product.json()["orders"][0]["id"], order["id"])
            followup = self.client.post(private_api, headers=headers, json={"question": "Has it shipped?", "order_focus": order["id"]})
            self.assertEqual(followup.json()["orders"][0]["id"], order["id"])
            by_reference = self.client.post(private_api, headers=headers, json={"question": "Find order " + order["id"][:8]})
            self.assertEqual(by_reference.json()["orders"][0]["id"], order["id"])

            other = self.client.post(private_api, headers=self.shopper_headers("another@example.com"),
                                     json={"question": "Where is order " + order["id"]})
            self.assertNotIn("orders", other.json())
            self.assertNotIn(order["id"], other.text)
            model.assert_not_awaited()
            model.return_value = {"answer": "Catalog reply", "products": []}
            public_question = self.client.post(private_api, headers=headers, json={
                "question": "What is the Sunday Shirt made from?",
                "order_focus": order["id"],
            })
            self.assertEqual(public_question.json()["answer"], "Catalog reply")
            self.assertNotIn(order["id"], str(model.await_args))

    def test_catalog_assistant_matches_current_catalog_and_follows_up(self):
        with patch("catalog_assistant.configured_keys", return_value=[]):
            response = self.client.post("/api/catalog/assistant", json={"question": "Tell me about The Sunday Shirt", "country": "IN"})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["products"][0], "sunday-shirt")
            followup = self.client.post("/api/catalog/assistant", json={"question": "What size is it?", "country": "IN", "focus": "sunday-shirt"})
            self.assertEqual(followup.json()["products"][0], "sunday-shirt")
