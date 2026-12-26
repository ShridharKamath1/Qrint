# Qrint — QR-Based Print Shop Management System

Qrint replaces WhatsApp clutter, USB drives, and exposed personal phone numbers at local xerox/print shops with a single printable shop QR code, real-time owner order dashboard, and platform-wide Super Admin console.

## Architecture

- **Frontend:** React 19 + Vite + TypeScript + Tailwind CSS v4 + Socket.io Client (Render Static Site)
- **Backend:** Node.js 22+ + Express + Socket.io (Render Free Web Service)
- **Database:** Neon PostgreSQL (`pg`) via `DATABASE_URL`
- **File Storage:** Private Supabase Storage bucket (`qrint-uploads`) accessed strictly server-side via `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`

## Features

- **Shop Owner Onboarding & Auth** — JWT authentication, private contact email, Open/Closed live toggle.
- **Pricing Configuration Engine** — B&W/Color single & duplex rates, currency symbol, and paper size multipliers (`A4`, `Legal`, `A3`), synced live over Socket.io.
- **Printable QR Poster Generator** — Unique `/shop/<slug>` URL with **A4 PDF**, **A5 Desk Stand PDF**, and **PNG** exports.
- **Real-Time Order Dashboard** — Audio chime & toast alerts, Kanban Board + Table views, bold print spec badges, in-browser **Preview**, **Download**, **Direct Print**, and 1-click file wipe.
- **Frictionless Customer Flow** — No app or login required. Drag-and-drop multi-file upload (`PDF`, `DOCX`, `DOC`, `JPG`, `PNG`, `WEBP`), automatic PDF page counting, batch or per-file customization, **Flip on Long Edge** / **Short Edge** duplex options, live cost estimator, and live `#Q-XXX` order tracking.
- **Super Admin Console (`/admin`)** — Role-based access (`super_admin`), platform KPIs, shop approval/suspension/deletion, force Open/Closed toggle, rate card & QR preview modals, and global >24h / orphaned Supabase Storage maintenance purge.

## Local Development

1. Copy `.env.example` to `.env` and fill in `DATABASE_URL`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` (leave `VITE_API_URL` blank locally to use Vite's `/api` proxy).
2. Install dependencies & run the PostgreSQL migration:
   ```bash
   npm install
   npm run db:migrate
   ```
3. Create your initial Super Admin account (no default passwords are seeded):
   ```bash
   SUPER_ADMIN_EMAIL=you@example.com SUPER_ADMIN_PASSWORD=your-strong-password npm run seed:admin
   ```
4. Start backend and frontend together:
   ```bash
   npm run dev
   ```
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:3001

## Scripts

- `npm run dev` — Run Express API + Vite dev server
- `npm run build` — Build production frontend into `dist/`
- `npm run start` — Start production API server (`node server/index.mjs`)
- `npm run db:migrate` — Apply `server/schema.sql` to Neon PostgreSQL
- `npm run seed:admin` — Create/promote a Super Admin using `SUPER_ADMIN_EMAIL` & `SUPER_ADMIN_PASSWORD`
- `npm run typecheck` — Type-check frontend TypeScript

## Free-Tier Production Hosting (Render + Neon + Supabase)

See [`render.yaml`](./render.yaml) and [`.env.example`](./.env.example).

1. **Neon:** Create a free PostgreSQL database and copy the pooled `DATABASE_URL` (`?sslmode=require`).
2. **Supabase:** Create a **private** Storage bucket named `qrint-uploads` and copy `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`.
3. **Render Web Service (`qrint-api`):** Deploy the backend with `NODE_ENV=production`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET=qrint-uploads`, `JWT_SECRET`, and `FRONTEND_URL`.
4. **Render Static Site (`qrint-web`):** Deploy the frontend with `VITE_API_URL=https://<your-api>.onrender.com` and rewrite rule `/* -> /index.html`.
5. **Run migration & seed Super Admin** once against Neon (from local machine or Render shell):
   ```bash
   npm run db:migrate
   SUPER_ADMIN_EMAIL=admin@yourdomain.com SUPER_ADMIN_PASSWORD=strong-password npm run seed:admin
   ```
