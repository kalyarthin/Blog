# Prisma Express Blog

A full-stack editorial blog and community platform built with **Node.js**, **Express**, **Prisma ORM 7**, **PostgreSQL**, and **EJS**, featuring an isolated **Private Admin Ops Console** on a dedicated loopback port.

---

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Runtime & Module System** | Node.js (ES Modules), `tsx` | Native ESM execution (`"type": "module"`) |
| **Web Framework** | Express `^4.19.2` | Dual HTTP servers (Public Blog + Private Admin Console) |
| **Templating & UI** | EJS `^3.1.10`, Bootstrap 5, Bootstrap Icons | Server-rendered views + client-side Post Studio & admin helpers |
| **Database** | PostgreSQL (`pg` `^8.20.0`) | Primary relational store + session store |
| **ORM & Migrations** | Prisma `^7.8.0`, `@prisma/client`, `@prisma/adapter-pg` | Type-safe queries, Prisma 7 driver adapter, SQL migrations |
| **Authentication & Sessions** | `express-session`, `connect-pg-simple`, `bcryptjs`, OAuth 2.0 (Google & Facebook) | PostgreSQL-backed sessions (`user_sessions`), bcrypt password hashing, PKCE + `state` OAuth |
| **Security** | `helmet`, `express-rate-limit`, custom CSRF middleware, HTML sanitizer | CSP & security headers, brute-force/mutation rate limits, timing-safe CSRF tokens, XSS sanitization |
| **Testing & Dev Tooling** | `node --test`, `nodemon` | Built-in Node test runner (`tests/*.test.js`) and hot-reload dev server |

---

## System Architecture

The application runs as a **modular monolith** exposing two isolated Express instances from `app.js`:

```mermaid
flowchart LR
  User["Reader / Author Browser"] -->|HTTP :3000| PublicApp["Public Blog App (app.js)"]
  Admin["Admin Browser"] -->|HTTP 127.0.0.1:4000| AdminApp["Private Admin Ops Console (adminApp.js)"]

  PublicApp --> Middleware["Helmet CSP + Session + CSRF + i18n"]
  AdminApp --> AdminMW["Helmet CSP + noindex + Session + CSRF + requireAdmin"]

  Middleware --> Routes["routes/ -> controllers/ -> models/"]
  AdminMW --> AdminRoutes["routes/adminRoutes.js -> adminController.js -> adminModel.js"]

  Routes --> Prisma["Prisma Client (@prisma/adapter-pg)"]
  AdminRoutes --> Prisma
  Prisma --> PG[("PostgreSQL (blogtesting)")]

  PublicApp -.->|"OAuth 2.0 + PKCE"| OAuth["Google / Facebook OAuth"]
```

### Key Architectural Boundaries
- **Public vs. Admin Isolation:** Public routes (`http://localhost:3000`) have zero admin routes mounted. The Ops Console (`http://127.0.0.1:4000/private-admin`) binds strictly to loopback (`127.0.0.1`), uses a separate session cookie (`admin_console.sid`), sends `X-Robots-Tag: noindex, nofollow, noarchive`, and re-verifies `role === "ADMIN"` against PostgreSQL on every request.
- **MVC + Domain Models:** `routes/` map endpoints, `controllers/` handle validation, auth/CSRF, and HTTP responses, and `models/` encapsulate Prisma queries.
- **Persistent Audit Trail:** User and admin actions (`USER_LOGIN`, `POST_CREATE`, `POST_REPOST`, `ADMIN_USER_ROLE`, `ADMIN_USER_DELETE`, etc.) are recorded in `ActivityLog` and viewable in `/private-admin/logs` and per-user history pages.

---

## Database Schema (Prisma + PostgreSQL)

Core entities defined in [prisma/schema.prisma](prisma/schema.prisma):

```mermaid
erDiagram
  User ||--o{ Post : "authors"
  User ||--o{ OAuthAccount : "links"
  User ||--o{ Comment : "writes"
  User ||--o{ PostLike : "loves"
  User ||--o{ PostSave : "saves"
  User ||--o{ PostReport : "reports"
  User ||--o{ Follow : "follows / followed_by"
  User ||--o{ Notification : "receives / acts"
  User ||--o{ ProfileView : "views / viewed"
  User ||--o{ ActivityLog : "actor / target"
  Post ||--o{ Comment : "has"
  Post ||--o{ PostLike : "receives"
  Post ||--o{ PostSave : "saved_in"
  Post ||--o{ PostReport : "flagged_by"
  Comment ||--o{ Comment : "replies"
  Comment ||--o{ CommentReaction : "has"
  Category ||--o{ Post : "categorizes (by name)"
```

---

## Project Structure

```text
├── app.js                  # Public Express server (:3000) & Admin server bootstrap (:4000)
├── adminApp.js             # Isolated Private Admin Ops Console Express app
├── prisma7.config.ts       # Prisma 7 CLI & seed configuration
├── prisma/
│   ├── schema.prisma       # PostgreSQL data models & indexes
│   ├── migrations/         # Versioned SQL migrations
│   └── seed.js             # Seed script (admin, writers, categories, sample posts)
├── controllers/            # Route handlers (auth, home, post, profile, admin)
├── models/                 # Prisma data-access layer (user, post, category, admin, activityLog)
├── middleware/             # authMiddleware (requireAuth, requireAdmin) & csrfMiddleware
├── routes/                 # Express routers (home, auth, post, admin)
├── lib/                    # htmlSanitizer, oauth, validators, i18n, urlHelper, prisma, adminConfig
├── views/                  # EJS templates (public pages, auth, post studio, admin console)
├── public/                 # Static assets (css, js, images)
└── tests/                  # Integration & unit tests (admin, app, htmlSanitizer, oauth)
```

---

## Getting Started

### 1. Prerequisites
- **Node.js** `20+` (tested with Node `22.x`)
- **PostgreSQL** `14+` running locally (or a reachable Postgres connection string)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and update the values for your environment:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (e.g. `postgresql://postgres:password@localhost:5432/blogtesting?schema=public`) |
| `SESSION_SECRET` | Yes (prod) | Secret for signing public session cookies |
| `ADMIN_SESSION_SECRET` | Optional | Separate secret for admin session cookies (falls back to `SESSION_SECRET`) |
| `PORT` / `HOST` | Optional | Public server port and host (defaults: `3000`, `localhost`) |
| `ADMIN_PORT` / `ADMIN_HOST` | Optional | Admin console port and host (defaults: `4000`, `127.0.0.1`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth 2.0 credentials (callback: `/auth/google/callback`) |
| `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` | Optional | Facebook OAuth 2.0 credentials (callback: `/auth/facebook/callback`) |
| `APP_URL` / `OAUTH_CALLBACK_BASE_URL` | Optional | Public canonical URL for Open Graph links and OAuth callbacks |

### 4. Set Up the Database & Seed Data
```bash
npx prisma migrate deploy
npm run db:generate
npm run db:seed
```

Seeded accounts created by `prisma/seed.js` (default password: `123456`):
- **Admin:** `admin@gmail.com` (`Editorial Admin`, role `ADMIN`)
- **Writers:** `sulin@gmail.com`, `kalyarmin@gmail.com`, `maythu@gmail.com`, `nyanhtoo@gmail.com`

### 5. Run the Application
```bash
npm run dev
```

Once running:
- **Public Blog:** `http://localhost:3000`
- **Private Admin Dashboard:** `http://127.0.0.1:4000/private-admin`

---

## Available Scripts & Usage

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts both Public (`:3000`) and Private Admin (`127.0.0.1:4000`) servers with `nodemon` + `tsx` |
| `npm test` | Runs all automated tests sequentially (`node --test --test-concurrency=1 tests/*.test.js`) |
| `npm run db:generate` | Generates Prisma Client into `generated/prisma` |
| `npm run db:migrate` | Runs Prisma migrate CLI commands |
| `npm run db:seed` | Seeds categories, admin account, writer accounts, and initial posts |
| `npm run db:studio` | Opens Prisma Studio to inspect and edit database records |

---

## How to Use

### Public Blog (`http://localhost:3000`)
- **Browse & Search:** Filter posts by category, search by keyword, or switch language (`EN` / `MY`) from the navbar.
- **Create & Edit Posts:** Sign in (email/password or Google/Facebook OAuth) and open **Write** (`/posts/new`) to use the Post Studio rich editor, cover upload/URL, tags, and visibility (`PUBLIC` / `ONLY_ME`).
- **Engage:** Love, Save, Comment (with nested replies), Repost to your profile, Share, Follow authors, or Report inappropriate posts.
- **Profile & Settings:** Manage bio, profile details with per-field privacy controls, notifications, and account preferences.

### Private Admin Ops Console (`http://127.0.0.1:4000/private-admin`)
- **Overview:** View real-time metrics, category distribution, and quick moderation links.
- **Moderation Queue (`/reports`):** Triage reported posts (dismiss reports, hide to `ONLY_ME`, or delete).
- **Posts (`/posts`):** Search, filter by category/visibility/reported status, sort (`Newest`, `Oldest`, `Most Loved`, `Most Reported`, `Title A → Z` / `Z → A`), paginate (`5`–`50`/pg), toggle visibility, or delete posts.
- **Categories (`/categories`):** Create, rename (cascades to posts), and delete unused categories.
- **Comments (`/comments`) & Members (`/users`):** Moderate comments, promote/demote roles, inspect per-user activity timelines (`/users/:id/history`), and delete non-admin accounts.
- **Activity Logs (`/logs`):** Filter chronological user and administrative audit events.

---

## Security & Accessibility

- **Security:** Session cookies (`HttpOnly`, `SameSite=Lax`, `Secure` in production), timing-safe CSRF protection, Helmet CSP, SSRF IP/host checks on external image URLs, `express-rate-limit` on auth & admin mutations, and HTML allowlist sanitization for rich posts.
- **Accessibility (WCAG 2.2 AA):** Semantic landmarks (`<header>`, `<nav>`, `<main id="main-content">`, `<footer>`), skip-to-content links on public & admin layouts, `:focus-visible` keyboard indicators, `aria-live` status regions, and `prefers-reduced-motion` support.
