# Tomato Live — Frontend

Modern, role-based React + Vite + Tailwind CSS operations platform connected directly to the existing **Tomato Live** backend API.

## Tech Stack
- **React 18 + Vite 6** (JavaScript ES Modules)
- **Tailwind CSS 3** (Tomato red design system)
- **React Router DOM 6** (role-based protected routing)
- **Axios** + **TanStack Query v5** (server state, caching, invalidation)
- **React Hook Form + Zod** (form validation)
- **React Leaflet + OpenStreetMap** (interactive live delivery map)
- **Recharts** (analytics charts driven strictly by real fetched order data)
- **Lucide React** + **Sonner** (icons & toast notifications)

## Prerequisites
- Running Tomato Live backend at `http://localhost:5000` (with MongoDB Atlas, Redis Cloud, and background workers).
- Node.js `>= 20`.

## Installation & Local Development

```bash
# Terminal 1 — Backend API & workers (from repo root)
npm run dev
npm run worker:dispatch
npm run worker:expiry
npm run worker:presence

# Terminal 2 — Frontend
cd frontend
cp .env.example .env    # PowerShell: Copy-Item .env.example .env
npm install
npm run dev
```

Frontend runs at **`http://localhost:5173`** and talks to **`VITE_API_BASE_URL=http://localhost:5000`**.

## Environment Variables (`frontend/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:5000` | Tomato Live backend base URL (no secrets allowed in Vite env vars) |

## Scripts

```bash
npm run dev      # Start Vite dev server
npm run build    # Production bundle into dist/
npm run preview  # Preview production bundle locally
npm run lint     # ESLint check
```

## Security Highlights
- **No JWTs in URL query strings:** Live SSE tracking (`GET /api/orders/:id/track`) uses a custom `fetch` + `ReadableStream` client with `Authorization: Bearer <token>` headers and `Last-Event-ID` reconnection.
- **No hardcoded secrets or mock data:** Unavailable backend list/analytics endpoints render explicit notice banners rather than fake data.
- **Idempotency protection:** Order creation sends a visible, regenerable `Idempotency-Key` header.
- **Consent-first geolocation:** Rider GPS updates call `navigator.geolocation` only after clicking *Enable GPS & Go Online* and stop immediately on offline/unmount.
- **Session-scoped token storage:** Tokens are kept in memory and `sessionStorage` (cleared on logout or `401`).

See [FRONTEND_ARCHITECTURE.md](FRONTEND_ARCHITECTURE.md) and [API_INTEGRATION.md](API_INTEGRATION.md) for full details.
