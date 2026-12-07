# Aqua de Legarda

The customer storefront and JSON API use Express and Node's built-in SQLite support.

## Run locally

Requirements: Node.js 22.5+.

In PowerShell, from this folder:

```powershell
npm install
$env:SESSION_SECRET = (node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")
npm start
```

Open [http://localhost:3000](http://localhost:3000). The SQLite database is created as `aqua.db` beside the server on first run. Set `AQUA_DB_PATH` to choose another file. Products are seeded on first run; existing product prices are not overwritten on later starts.

For production, set `NODE_ENV=production` and a persistent, randomly generated `SESSION_SECRET` through the host's secret manager. HTTPS is required in production for secure session cookies.

## API

All API responses use JSON except `POST /api/auth/logout` (204). Authentication uses a signed, HTTP-only, same-site cookie; passwords are stored as salted scrypt hashes.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Server and SQLite readiness |
| `GET` | `/api/products` | Active product catalog and current prices |
| `POST` | `/api/service-area` | Check `{ "address": "..." }` |
| `POST` | `/api/auth/register` | Register with `{ name, email, password, phone, address }` |
| `POST` | `/api/auth/login` | Sign in with `{ email, password }` |
| `GET` | `/api/auth/me` | Get the signed-in customer |
| `POST` | `/api/auth/logout` | Clear the session cookie |
| `POST` | `/api/orders` | Place an authenticated order |
| `GET` | `/api/orders/mine` | List the signed-in customer's latest 50 orders |

Order requests use `{ items: [{ productId, quantity }], fulfillment, address, emptyContainers, paymentMethod }`. Product IDs are `slim`, `round`, and `dispenser`; fulfillment is `delivery` or `pickup`; payment method is `COD` or `GCash`. Prices and totals are calculated by the server, not trusted from the browser.

The current service-area check is a simple address-keyword match for Legarda, Sampaloc, University Belt, San Miguel, and Quiapo; it is not a geocoder. COD and GCash are recorded as order preferences only. No payment provider, delivery dispatch, or automated service-area mapping is connected. This backend is for the current customer storefront; the separate legacy staff portal is not connected.

## Checks

Run the backend and API tests with:

```powershell
npm test
```
