# Velune

Velune is a women’s storefront for clothing, accessories, jewellery and beauty. The app uses TanStack Start with React, TypeScript and pnpm. FastAPI uses MongoDB Atlas for customer accounts and SQLite for catalog, inventory, orders, and receipt PDFs.

## Local development

Install Node.js 24, pnpm 12, and uv. uv can download Python 3.14 when needed.

Start FastAPI from the project root in one terminal.

```sh
cd backend
uv sync --locked
uv run --locked uvicorn main:app --reload --port 8000
```

Start TanStack Start in a second terminal.

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

- Storefront at <http://localhost:3000>
- Interactive API docs at <http://127.0.0.1:8000/docs>
- Customer registration and sign-in at <http://localhost:3000/account>

The frontend connects to FastAPI through server functions. To use a different API address, copy `frontend/.env.example` to `frontend/.env`, set `API_BASE_URL`, and restart the frontend. Run `pnpm typecheck` and `pnpm build` from `frontend` to check the source.

## Deployment

The GitHub repository contains both applications. Configure each host from the same `main` branch.

1. In Render, create a Blueprint from the repository root using `render.yaml`. It builds the FastAPI container with uv, serves `/api/health`, and attaches a paid persistent disk for catalog, inventory, order, and email queue data. Enter the database, auth, and relay settings when prompted. Add Cloudinary, Geoapify, and Groq settings from `backend/.env.example` if using those features. Allowlist the Render service's outbound IP ranges in MongoDB Atlas.
   For a service created manually, use Root Directory `backend`, Dockerfile Path `./Dockerfile`, and Docker Build Context `.`. If the service already uses the repository root, leave Root Directory blank and use `./backend/Dockerfile` with Docker Build Context `.`.
2. In Vercel, import the same repository, select `frontend` as the Root Directory, and use Node.js 24 and the TanStack Start framework preset. Set the server-only `API_BASE_URL` to the HTTPS URL from Render. The frontend builds with pnpm and Nitro to support SSR and server functions.
3. Set `PUBLIC_STORE_URL` in Render to the final Vercel storefront URL or its custom domain. Receipt PDFs use this address to load catalog images hosted on the storefront. Configure `ADMIN_HOST` in Vercel only if using a dedicated admin hostname attached to that project.
4. Verify the Render health endpoint, the storefront, and admin sign-in on the deployed URLs. Use the same MongoDB database and auth secret to retain existing accounts and sessions. Render creates a fresh SQLite store unless you separately migrate the existing database onto the persistent disk.

Enter real values in the hosting dashboards. The repository contains example environment files only.

## Accounts

Copy `backend/.env.example` to `backend/.env` for a new checkout. Set `MONGODB_URI`, `DB_NAME`, `AUTH_SECRET` and the mail relay key in the backend environment. Existing setups can use `JWT_SECRET` as the fallback for `AUTH_SECRET`. The auth secret needs a random value of at least 32 bytes. Rotating it invalidates active sessions and verification codes.

The backend needs read/write and index permissions for the Velune collections in the configured database. Allowlist the deployed backend's network in Atlas. On first use, the API initializes expiry indexes for sessions, verification challenges, and rate limits. Passwords are hashed with Argon2id, and verification codes expire after 10 minutes. Sign-up and reset codes are single-use and bound to the browser that requested them. Phone is optional and saved in international format when supplied.

Verification and password reset mail use the configured HTTPS relay. Use the same `MAIL_RELAY_KEY` as the relay project. Check inbox delivery with your own address before launch. The health and authentication probes do not send email.

Serve the production storefront over HTTPS. TanStack Start keeps the session token in a Secure, HttpOnly, SameSite cookie in production and forwards it to FastAPI server-side. Set the production `API_BASE_URL` as a frontend server variable. For per-customer IP limits behind a trusted edge, set `AUTH_CLIENT_IP_HEADER` to a header the edge overwrites and use a matching `AUTH_PROXY_SECRET` on the frontend and backend. Apply request body limits at your ingress.

Run `uv run --locked python -m unittest discover -s tests -v` from `backend`. The tests use a local MongoDB mock and never send email.

## Shopping and checkout

The catalog supports category filters, search, sorting, and product options. The bag and favourites are stored in the browser. The country selector updates the catalog, bag, and checkout currency using the price book and shipping rates in `backend/markets.py`. Customers sign in to place pay-on-delivery orders. FastAPI records the order, stock changes, and immutable branded PDF in one transaction. Customers can download receipts from the confirmation screen or their Orders page.

Pay on delivery is the checkout payment method. The order and fulfillment workflow runs inside Velune. Online payments and carrier dispatch require separate integrations. Seed catalog items are sample data. Use `STORE_DB_PATH` to point the API at a separate SQLite file for testing.

Checkout has local city and region suggestions from [GeoNames](https://www.geonames.org/export) under CC BY 4.0, bundled for supported markets. Postal suggestions use the [Postal PIN Code API](https://www.postalpincode.in/Api-Details) for India, [Postcodes.io](https://postcodes.io/docs/postcode/lookup/) for the UK, and [Zippopotam.us](https://docs.zippopotam.us/) where supported. Postal lookups send only the country and postal code. For street suggestions and location autofill, the signed-in checkout sends street search text and locality, or coordinates granted by the browser, to the configured address provider. Set `GEOAPIFY_API_KEY` in the backend to activate [Geoapify](https://apidocs.geoapify.com/docs/geocoding/) for street and reverse lookup. When the key is absent, [Photon](https://github.com/komoot/photon) uses [OpenStreetMap data](https://www.openstreetmap.org/copyright). `PHOTON_BASE_URL` can select a dedicated Photon instance. Customers confirm nearby addresses before applying them, and coarse browser location fixes suggest an area only. Checkout always supports manual entry, and location access needs a secure context (HTTPS or localhost). Address-book entries are stored in the customer’s MongoDB account. Delivery market settings apply to new checkout quotes and orders, and delivery progress and carrier details are updated from the admin order page.

## Admin

Open <http://localhost:3000/admin/login> for the owner sign-in. The dashboard has separate Products, Promotions, and Orders pages. Create, edit, unpublish, and delete products and manage variant stock. Add or edit promo codes with percentage or fixed discounts, minimum subtotals, schedules, and optional redemption limits. Orders can be marked reviewed and updated through fulfillment. Catalog, promotions, inventory, and orders use SQLite so an order and its promo redemption are recorded in the same transaction.

Choose a photo in the product editor. Saving a new product uploads the file to Cloudinary and records its delivery URL automatically. The editor keeps the existing image when you edit a product without choosing a replacement. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in the backend environment to upload, or supply the Cloudinary connection URL as `CLOUDINARY_URL`. Uploading an image makes it available in Cloudinary immediately. Deleting a listing keeps the image in Cloudinary.

The editor can suggest a title and description from a selected image or a previously uploaded product photo. Review the suggestion before applying it. Set `GROQ_API_KEYS` to a comma-separated list or JSON array of keys. The backend rotates starting keys per worker and retries with up to three keys when the provider is unavailable or rejects a key. Set `GROQ_VISION_MODEL` to override the default vision model.

Manage categories under Categories in the admin. Renaming one updates the products assigned to it. Move products to another category before deleting an in-use category.

Inventory shows stock by variant and checks for concurrent changes before saving. Customers lists verified accounts and shows recent orders that used the customer's email. Order details include a fulfillment history. Cancelling an unshipped order restores stock to variants that still exist. These status changes do not contact carriers or process payments.

You can also use <http://admin.localhost:3000/> locally. To deploy to a real subdomain, add the hostname to your frontend hosting configuration with DNS and HTTPS, then set `ADMIN_HOST` on the frontend server. Its root redirects to `/admin`. From `backend`, run `uv run --locked python seed_admin.py` to seed or rotate the owner login. The script prompts for the password and stores only its Argon2id hash in MongoDB. Rotating the password invalidates every existing admin session.

## Cookies and privacy

The cookie banner lets shoppers keep essentials only or allow the storefront to remember their country and currency. Both choices are available again under Cookie settings in the site footer. The [privacy policy](http://localhost:3000/privacy) describes the account, checkout and browser data the storefront uses.

## Photo credits

The seeded catalog uses [Pexels stock photos](https://www.pexels.com/license/) as illustrative imagery. Replace these with your actual product photos before selling.

- [Homepage editorial](https://www.pexels.com/photo/woman-in-coat-with-bag-posing-in-studio-15597607/)
- [Weekend Trench](https://www.pexels.com/photo/woman-in-trench-coat-and-with-bag-20851622/)
- [Studio Bag](https://www.pexels.com/photo/hands-holding-a-cover-of-a-brown-handbag-20380733/)
- [Everyday Gold Hoops](https://www.pexels.com/photo/elegant-gold-hoop-earrings-on-satin-fabric-29754729/)
- [Petal Face Oil](https://www.pexels.com/photo/luxury-serum-bottle-with-dropper-on-pastel-background-30229016/)
- [Sunday Shirt](https://www.pexels.com/photo/a-woman-wearing-a-white-button-down-shirt-14156552/)
- [After Hours Dress](https://www.pexels.com/photo/elegant-woman-posing-in-black-dress-on-minimalist-background-29771559/)
- [Aureole Necklace](https://www.pexels.com/photo/gold-necklace-in-close-up-photography-13292423/)
- [Arc Shoulder Bag](https://www.pexels.com/photo/black-bag-on-white-background-22434770/)

### Store emails and customer photos

Set the backend's PUBLIC_STORE_URL to the public HTTPS storefront so email links and catalog images work outside local development. Order and cancellation emails go to the customer, all active owners and managers, and the additional staff recipients configured under **Admin → Email campaigns**. Check **Email activity** on the order detail page for the relay status. An accepted message may still be filtered or delayed by the recipient’s mail provider. This page queues active promo codes for verified customers who opted in. Campaign history shows relay acceptance, failures, and skips.

In **Admin → Staff access**, owners can invite another owner or a manager by email and choose the manager’s permissions. The recipient sets their own password via a one-time link that expires after 48 hours. Set `PUBLIC_STORE_URL` to the deployed storefront before sending staff invitations. Disabling a staff account revokes access and stops automatic order emails.

The FastAPI process drains the email queue stored alongside orders. Keep the store database on persistent storage and run the API continuously for queued delivery and retries. Set EMAIL_WORKER_DISABLED=1 in isolated test instances to prevent outgoing mail.

Customer avatars and product galleries use the configured Cloudinary cloud, key and secret. A product can have up to eight images. Its cover is used in listings and emails, and the homepage switch controls eligibility for homepage promotions.
### Catalog assistant

The homepage assistant ranks the published catalog against each question and sends the relevant product data to the configured Groq model. It uses the existing key rotation and falls back to catalog search if Groq is unavailable. Product links and images come from the storefront catalog.
