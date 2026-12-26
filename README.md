# Qrint — QR-Based Print Shop Management System

Qrint replaces WhatsApp clutter, USB drives, and exposed personal phone numbers at local xerox/print shops with a single printable shop QR code and a real-time owner order dashboard.

## Features

- **Shop Owner Onboarding & Auth** — Email/password registration with JWT authentication. Owner contact email is strictly private and never shown to customers.
- **Pricing Configuration Engine** — Configure per-page rates for B&W Single/Double, Color Single/Double, currency symbol, and paper size multipliers (`A4`, `Legal`, `A3`). Updates sync live to open customer views.
- **Unique Printable QR Poster Generator** — Generates a unique `/shop/<slug>` URL with high-resolution **A4 PDF**, **A5 Desk Stand PDF**, and **PNG** printable poster exports (via `qrcode.react` + `pdf-lib`).
- **Real-Time Live Order Dashboard** — Powered by Socket.io with audio chime & toast alerts, Kanban Board + Dense Table view toggle, bold print spec badges (`COLOR`, `DOUBLE-SIDED · SHORT EDGE`, `COPIES: 5`, `A3`, `LANDSCAPE`, custom page ranges), in-browser **Preview**, **Download**, and **Direct Print** (`window.print()`).
- **Privacy & Security Cleanup** — 1-click file wipe on completed/cancelled orders, bulk cleanup button, and automatic 24-hour file purging from disk.
- **Frictionless Customer Flow** — No app or login required. Drag-and-drop multi-file upload (`PDF`, `DOCX`, `DOC`, `JPG`, `PNG`, `WEBP`), automatic client-side PDF page counting (`pdf-lib`), batch or per-file customization (including **Flip on Long Edge** vs **Flip on Short Edge** duplex diagrams), live cost estimator, and live order tracking screen with `#Q-104` token numbers.

## Quick Start

```bash
npm install
npm run dev
```

- Frontend (Vite): http://localhost:5173
- Backend (Express + Socket.io + SQLite): http://localhost:3001

### Production Build

```bash
npm run build
npm start
```

### Pre-Seeded Accounts

- **Shop Owner Login:** `owner@qrint.demo` / `qrint1234` (or click **Try Demo Shop** on `/login`)
- **Super Admin Login:** `admin@qrint.demo` / `admin1234` (or click **Try Super Admin Console** on `/login`)
- **Customer QR Ordering View:** `/shop/campus-express`

### Super Admin Module (`/admin`)

- Designate or seed a Super Admin via environment variables:
  ```bash
  SUPER_ADMIN_EMAIL=you@company.com SUPER_ADMIN_PASSWORD=strongpass npm run seed:admin
  ```
- Optional: set `REQUIRE_SHOP_APPROVAL=true` to place newly registered shops into `pending` status until approved in `/admin/shops`.
- Routes: `/admin` (Platform Overview & KPIs), `/admin/shops` (Directory, Approve/Suspend/Delete, Force Open/Close, Rate Card & QR Download), `/admin/maintenance` (Expired >24h & Orphaned file audit + Purge).

## Database & Storage

- Runs out-of-the-box using Node's built-in **`node:sqlite`** (`server/data/qrint.db`) and local protected upload storage (`server/uploads/`).
- A PostgreSQL / Supabase migration schema with Row Level Security and Realtime publication is included in [`supabase/schema.sql`](./supabase/schema.sql) for cloud deployment.
