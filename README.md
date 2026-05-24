# 🍺 GIMME Price Tracker

Competitor price tracking dashboard for [GIMME](https://www.gimmedelivery.co.nz) — New Zealand's alcohol delivery service.

Track and compare your prices against SuperLiquor, Liquorland, Thirsty Liquor, and The Bottle-O.

---

## Features

- 📊 **Price comparison table** — GIMME vs 4 competitors with % diff badges
- 📅 **Weekly snapshots** — track price changes week-over-week with ↑↓ indicators
- 🔍 **Search & filter** — instant product search, sort by any column
- ✏️ **Add / Edit / Delete** — single items or bulk with checkboxes
- 📤 **CSV import** — bulk upload prices from a spreadsheet
- 📥 **CSV template** — download a ready-to-fill template
- 📱 **Mobile responsive** — works on phone/tablet

---

## Quick Start (local)

### Prerequisites
- Node.js ≥ 18

### Install & Run

```bash
# 1. Install all dependencies
cd server && npm install
cd ../client && npm install

# 2. Start the API server (port 3001)
cd ../server && node server.js

# 3. In another terminal, start the dev frontend (port 5173)
cd client && npm run dev
```

Open http://localhost:5173

### Build for production (serves everything from port 3001)

```bash
cd client && npm run build
cd ../server && node server.js
# Open http://localhost:3001
```

---

## CSV Import Format

Download the template via the "Template" button or create a CSV with these columns:

| product_name | superliquor_price | liquorland_price | thirstyliquor_price | bottleo_price | gimme_price |
|---|---|---|---|---|---|
| Johnnie Walker Black 1L | 79.99 | 82.00 | 78.50 | 81.00 | 75.00 |

- **product_name** is required; price columns are optional (leave blank if unknown)
- Uploading a CSV for an existing product **updates** its prices
- After importing, click **Snapshot** to save a weekly baseline

---

## Weekly Price Tracking Workflow

1. Every Monday (or whenever prices change):
   - Upload your updated CSV via **Import CSV**
   - Click **Snapshot** to freeze the current prices as "this week"
2. The dashboard automatically shows:
   - Last snapshot → current price for each store
   - % change (green ↓ or red ↑)

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/products` | All products with current + last-week prices |
| POST | `/api/products` | Add single product |
| PUT | `/api/products/:id` | Update product |
| DELETE | `/api/products/:id` | Delete single product |
| DELETE | `/api/products/bulk` | Bulk delete `{ ids: [1,2,3] }` |
| POST | `/api/products/bulk` | CSV upload (multipart `file`) |
| POST | `/api/products/snapshot` | Save weekly snapshot |
| GET | `/api/products/history/:id` | Price history for a product |

---

## Deploy

### Railway (recommended)

1. Push to GitHub
2. New project → Deploy from GitHub repo
3. Railway auto-detects the Dockerfile
4. Add a **Volume** mounted at `/app/database` for SQLite persistence

### Render

1. Push to GitHub
2. New Web Service → connect repo
3. Render reads `render.yaml` automatically
4. A 1 GB disk is provisioned at `/app/database`

---

## Stack

| Layer | Tech |
|-------|------|
| Frontend | React 18 + Vite + Tailwind CSS |
| Backend | Node.js + Express |
| Database | SQLite (via better-sqlite3) |
| Deploy | Docker / Railway / Render |
