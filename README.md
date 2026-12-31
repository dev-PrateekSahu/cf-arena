# ⚔️ CF Arena

[![Live App](https://img.shields.io/badge/Live_App-Vercel-000000?style=for-the-badge&logo=vercel)](https://cf-arena-plum.vercel.app)
[![API Health](https://img.shields.io/badge/API-Render-46E3B7?style=for-the-badge&logo=render&logoColor=black)](https://cf-arena-bcm8.onrender.com/health)
[![Node.js](https://img.shields.io/badge/Node.js_20+-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io/)
[![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)

A real-time competitive programming battle platform built on top of Codeforces. Compete in Elo-ranked 1v1 Lockout duels or custom private lobbies with automated submission tracking, unseen problem selection, and live leaderboards.

- **Live App:** https://cf-arena-plum.vercel.app
- **API Health:** https://cf-arena-bcm8.onrender.com/health

> **Note:** The backend runs on Render's free tier and spins down after 15 minutes of inactivity. The first request after idle may take ~30–50 seconds to wake up.

---

## Features

- **Codeforces Handle Verification:** Challenge-response ownership verification—assigns a random problem and validates a `COMPILATION_ERROR` submission within a 2-minute window via the Codeforces API.
- **Ranked 1v1 Matchmaking:** Redis-backed matchmaking queue with an expanding Elo search window, instant Socket.IO pairing (`matchmaking:found`), and post-match Elo rating updates.
- **Custom Private Lobbies:** Shareable 6-character room codes (TTL-managed in Redis) supporting 2–4 players, custom rating ranges (`800–3500`), tag filters, problem count (`1–10`), duration (`10–180 min`), and automatic host transfer.
- **Unseen Problem Picker:** Syncs the full Codeforces problemset into PostgreSQL and filters out the union of all participants' solved problems (cached in Redis) before starting a match.
- **Live Lockout Arena:** BullMQ background worker auto-polls Codeforces submissions, records first-to-solve claims atomically in PostgreSQL, broadcasts real-time scoreboard updates over Socket.IO, and supports session auto-rejoin on page refresh.
- **Profiles, Match History & Leaderboard:** Paginated global Elo rankings, win/loss/draw stats, per-match Elo deltas, and match history.

---

## Architecture

```text
┌─────────────────────────┐        REST + WebSockets        ┌──────────────────────────────────┐
│  React + Vite Frontend  │ ◄─────────────────────────────► │   Express 5 + Socket.IO Server   │
│   (Tailwind, Vercel)    │       JWT Auth (Bearer/WS)      │            (Render)              │
└─────────────────────────┘                                 └───────────┬─────────────┬────────┘
                                                                        │             │
                              ┌─────────────────────────────────────────┘             │
                              ▼                                                       ▼
               ┌─────────────────────────────┐                         ┌─────────────────────────────┐
               │     PostgreSQL (Neon)       │                         │   Redis + BullMQ (Upstash)  │
               │ • users, cf_verifications   │                         │ • Room lobbies & TTLs       │
               │ • problems (GIN tag index)  │                         │ • Ranked matchmaking queue  │
               │ • matches & participants    │                         │ • CF solved-set cache       │
               └─────────────────────────────┘                         │ • Match sync polling queue  │
                                                                       └──────────────┬──────────────┘
                                                                                      │
                                                                                      ▼
                                                                       ┌─────────────────────────────┐
                                                                       │       Codeforces API        │
                                                                       │ • user.info / user.status   │
                                                                       │ • problemset.problems       │
                                                                       └─────────────────────────────┘
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, Vite, Tailwind CSS v4, React Router, Socket.IO Client, Lucide Icons |
| **Backend** | Node.js (ESM), Express 5, Socket.IO, BullMQ, JWT, bcrypt, `express-rate-limit` |
| **Data & Caching** | PostgreSQL (`pg` on Neon), Redis (`ioredis` on Upstash) |
| **Deployment** | Vercel (Frontend), Render (Backend) |

---

## Key Engineering Highlights

- **Batched Problemset Sync:** Upserts the full Codeforces problemset (`10,000+` problems) into PostgreSQL in multi-row batches of 500 via `INSERT ... ON CONFLICT DO UPDATE`, reducing sync time to a few seconds while staying idempotent.
- **Zero N+1 Match History Queries:** Uses PostgreSQL `json_agg` subqueries and window functions (`ROW_NUMBER() OVER (...)`) to return paginated match histories and consistent global rank tie-breakers in single round-trips.
- **Reconnect-Safe Real-Time State:** WebSocket connections authenticate using the same JWT as REST routes, re-subscribe to `room:` and `match:` channels on reconnect, and compute countdown timers against server `ends_at` timestamps to prevent tab-sleep drift.
- **Concurrency & Rate-Limit Protection:** Prevents double-matching across private rooms and ranked queues, protects REST/Auth endpoints with two-tier rate limiting (`120 req/min` general, `25 req/15 min` auth), and caches Codeforces solved histories in Redis to stay friendly with Codeforces API limits.

---

## API Overview

| Group | Endpoints |
| :--- | :--- |
| **Auth** | `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` |
| **CF Verification** | `POST /api/cf/verify/start`, `POST /api/cf/verify/confirm` |
| **Private Rooms** | `POST /api/rooms`, `GET /api/rooms/:code`, `POST /api/rooms/:code/join`, `POST /api/rooms/:code/leave`, `POST /api/rooms/:code/start` |
| **Ranked Queue** | `POST /api/matchmaking/join`, `POST /api/matchmaking/leave`, `GET /api/matchmaking/status` |
| **Matches** | `GET /api/matches/:id`, `POST /api/matches/:id/sync` |
| **Users & Rankings** | `GET /api/users/me`, `GET /api/users/:username`, `GET /api/users/:username/matches`, `GET /api/leaderboard` |
| **Utility** | `GET /api/problems`, `GET /health` |

---

## Local Setup

### Prerequisites
- Node.js 20+
- PostgreSQL database (local or Neon)
- Redis instance (local or Upstash)

### 1. Clone the repository
```bash
git clone [https://github.com/dev-PrateekSahu/cf-arena.git](https://github.com/dev-PrateekSahu/cf-arena.git)
cd cf-arena
```

### 2. Backend setup
```bash
cd backend
npm install
```

Create `backend/.env`:
```env
PORT=3000
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
REDIS_URL=redis://localhost:6379
JWT_SECRET=your_super_secret_key
FRONTEND_URL=http://localhost:5173
```

Initialize tables and sync the Codeforces problemset:
```bash
node --env-file=.env scripts/initDb.js
node --env-file=.env scripts/syncProblems.js
```

Start the backend server:
```bash
npm run dev
```

### 3. Frontend setup
```bash
cd ../frontend
npm install
```

Create `frontend/.env`:
```env
VITE_API_URL=http://localhost:3000
```

Start the Vite dev server:
```bash
npm run dev
```

Open `http://localhost:5173`.

---

## Roadmap

- [ ] **ICPC Race Mode:** Many-to-many `match_solves` schema supporting multiple solvers per problem with wrong-submission time penalties (`+20 min`).
- [ ] **Spectator Mode:** Public read-only links for live matches.

---

## License

MIT