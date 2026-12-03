# Procurement API — Modules 1–6 (Foundation + Authentication, Requisition Management, Approvals, Ordering & Receiving, Dashboards / Analytics / Search / CSV Export, Overdue Alerts / Complete Audit Timeline / Business-Rule Integration)

Node.js · Express 5 · TypeScript · Prisma 7 (PostgreSQL / Supabase) · JWT in HttpOnly cookies · bcrypt · Zod.

**Module 1:** server foundation, `users` table, authentication, authorization middleware, tests.
**Module 2:** requisitions with line items, server-side Decimal totals, draft editing, submit, archive/restore (see **§11**).
Modules 3 and 4 (approvals, audit log, bulk approval, ordering, receiving: §12–§13) and **Module 5** (dashboards, analytics, advanced search, CSV export: §14) are implemented.

---

## 1. Folder structure

```
backend/
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│       ├── migration_lock.toml
│       ├── 20261202000000_init/migration.sql             # users table + CHECK constraints
│       ├── 20261202000001_enable_rls_users/migration.sql # RLS on users (blocks Supabase Data API)
│       ├── 20261202000002_add_user_department/migration.sql # users.department (NOT NULL DEFAULT '')
│       ├── 20261202000003_add_requisitions/migration.sql    # Module 2: requisitions + requisition_line_items (+ CHECKs)
│       ├── 20261202000004_enable_rls_requisitions/migration.sql # RLS on the two new tables
│       ├── 20261202000005_vendor_submitted_status_line_item_name/migration.sql # vendor_name, PENDING_APPROVAL->SUBMITTED, item_name
│       ├── 20261202000006_add_requisition_decision_statuses/migration.sql     # Module 3: APPROVED / REJECTED enum values
│       ├── 20261202000007_add_approval_workflow/migration.sql                 # Module 3: assignment, decision columns, audit table
│       ├── 20261202000008_add_ordered_received_statuses/migration.sql         # Module 4: ORDERED / RECEIVED enum values
│       └── 20261202000009_add_order_receiving/migration.sql                   # Module 4: order columns, received_quantity, receiving ledger
├── prisma.config.ts            # Prisma CLI config (uses DIRECT_URL)
├── scripts/
│   └── provision-user.ts       # operator-only account creation (the ONLY way to make an APPROVER)
├── src/
│   ├── server.ts               # listen + graceful shutdown
│   ├── app.ts                  # createApp(): middleware order + routes
│   ├── config/env.ts           # Zod-validated environment
│   ├── lib/                    # prisma client, logger
│   ├── middleware/             # auth, errorHandler, security (CORS/CSRF/helmet), rateLimit, requestLogger, validate
│   ├── routes/                 # index, health, auth, requisition, dashboard, analytics, commitment routes
│   ├── controllers/            # thin HTTP layer
│   ├── services/               # auth, password, token, user, requisition, approval (business logic)
│   ├── schemas/                # Zod request schemas: auth.schema.ts, requisition.schema.ts, approval.schema.ts
│   ├── utils/                  # errors, response envelope, cookies, zod helpers, money (exact Decimal)
│   └── types/express.d.ts      # req.user typing
├── tests/                      # Vitest + supertest, real PostgreSQL
├── .env.example                # placeholders only
├── .env.test.example
├── vitest.config.mts
└── tsconfig.json / tsconfig.build.json
```

Layering rule: routes → controllers (HTTP only) → services (logic) → Prisma. Controllers never touch Prisma; services never touch `req`/`res`.

## 2. Install, run, test

Requires Node ≥ 20.11 and a PostgreSQL database.

```bash
cd backend
npm install
cp .env.example .env            # then fill in real values (see §3)
npm run prisma:migrate:deploy   # apply migrations (§4)
npm run dev                     # http://localhost:4000  (API under /api)
```

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with reload (regenerates the Prisma client first) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` / `npm start` | Compile to `dist/` / run compiled server |
| `npm test` | Full test suite (needs `TEST_DATABASE_URL`, see below) |
| `npm run provision:user -- …` | Create an account, including approvers (§6) |

**Tests** run against a real PostgreSQL database. Copy `.env.test.example` to `.env.test` and point it at a **throwaway** database whose name contains `test`. The suite applies every `migration.sql` itself, **drops and recreates the `public` schema**, and refuses to run if the database name does not contain "test" (so it cannot wipe Supabase by accident).

## 3. Environment variables

See `.env.example` (placeholders only). The app validates everything at startup with Zod and exits with a list of problems (names + reasons, never values). Notable rules:

- `JWT_SECRET` ≥ 32 chars.
- `FRONTEND_ORIGIN` must be exact origin(s) — wildcards, paths and trailing slashes are rejected.
- `COOKIE_SAMESITE=none` requires `COOKIE_SECURE=true`; production forces `COOKIE_SECURE=true` and `BCRYPT_ROUNDS ≥ 10`.
- `DATABASE_URL` = runtime (Supabase **transaction pooler**, port 6543). `DIRECT_URL` = Prisma CLI/migrations (direct connection, port 5432). Don't put `sslmode=` in `DATABASE_URL` (startup fails if you do, because node-postgres would let it override `DATABASE_SSL`); use `DATABASE_SSL=require` for Supabase. Use the session pooler (port 5432) for `DIRECT_URL` if your network has no IPv6.

## 4. Prisma schema & migrations

**Model** (`users`): `id` (uuid, DB-generated) · `name` · `email` (unique, stored lowercase) · `password_hash` · `role` (`REQUESTER`|`APPROVER`, default `REQUESTER`) · `approval_limit` (`DECIMAL(14,2)`, nullable) · `created_at` · `updated_at` (timestamptz).

**Rules enforced by the database** (hand-written CHECK constraints in the migration; Prisma can't express them):
- `email = lower(email)`
- `char_length(btrim(name)) >= 2`
- APPROVER ⇒ `approval_limit IS NOT NULL AND >= 0`; REQUESTER ⇒ `approval_limit IS NULL` (a NULL limit can never silently mean "unlimited")

**Supabase Data API:** Supabase exposes `public` tables over REST to anyone holding the anon key, and tables created by SQL migrations have RLS off. The second migration enables RLS on `users` (no policies) and revokes `anon`/`authenticated` privileges, so password hashes are not readable that way. This API connects as the table owner (`postgres`), which bypasses RLS. **Every future table must do the same** (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`), or switch the Data API off in the Supabase dashboard (Settings -> API).

```bash
# Apply committed migrations (production / Supabase / CI). Uses DIRECT_URL.
npm run prisma:migrate:deploy
npx prisma migrate status

# Create a NEW migration after editing schema.prisma (needs a shadow DB; use local Postgres, not Supabase)
npm run prisma:migrate:dev -- --name <change>
```

> **Important:** the initial migration was hand-written to match what Prisma generates, because the sandbox it was built in could not download Prisma's schema engine. It was validated by applying it to PostgreSQL 16 (the test suite does this on every run) but **`prisma migrate deploy` itself has not been executed yet.** Run it once against your Supabase database, then run `npx prisma migrate status` and confirm "Database schema is up to date".

## 5. API documentation

Base path `/api`. Matches the frontend contract (`frontend/src/types/api.ts`).

**Success envelope:** `{ "data": T, "message"?: string, "meta": { "timestamp": string, "requestId": string } }`
**Error envelope:** `{ "code": string, "message": string, "status": number, "details"?: { [field]: string[] }, "requestId": string }`

All **non-GET** requests must send `X-Requested-With: XMLHttpRequest` (and, if the browser sends `Origin`, it must be an allowed origin) or they get `403 CSRF_REJECTED`. The session is the HttpOnly cookie `procurement_session`; clients use `credentials: 'include'`.

`User` object returned: `{ id, name, email, initials, role, department, approvalLimit?, createdAt }`. `department` is always a string (`""` when never set); it is accepted as an optional field on register (trimmed, max 100) and via `provision:user --department`.

Response shapes (verified against the running server): login/register -> `data: { user, expiresAt }`; **`GET /auth/me` -> `data: User` (the user directly, no `user` wrapper)**; logout -> `data: { loggedOut: true }`. `approvalLimit` is present only for approvers, as a JSON number (see Known limitations).

| Method & path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `GET /health` | none | — | `200 { status:"ok", uptimeSeconds, timestamp }` | — |
| `GET /health/ready` | none | — | `200 { status:"ok", database:"up" }` | `503 DATABASE_UNAVAILABLE` |
| `POST /auth/register` | none | `{ name, email, password, department? }` (**strict**) | `201 { user, expiresAt }` + cookie. Always `REQUESTER`. | `400 VALIDATION_ERROR` (incl. any `role`/`approvalLimit` key), `409 EMAIL_ALREADY_REGISTERED`, `403 REGISTRATION_DISABLED`, `429 RATE_LIMITED` |
| `POST /auth/login` | none | `{ email, password, rememberMe? }` | `200 { user, expiresAt }` + cookie | `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `429 RATE_LIMITED` |
| `POST /auth/logout` | none (idempotent) | — | `200 { loggedOut: true }` + clears cookie | — |
| `GET /auth/me` | cookie | — | `200 User` | `401 UNAUTHENTICATED` / `INVALID_SESSION` |

All `/api/auth/*` responses carry `Cache-Control: no-store`.

Other errors: `404 NOT_FOUND`, `400 INVALID_JSON`, `413 PAYLOAD_TOO_LARGE`, `500 INTERNAL_ERROR` (generic message in production).

**Session behaviour**
- `rememberMe: false` (default) → browser-session cookie (no `Max-Age`), JWT valid `SESSION_TTL_HOURS` (12h).
- `rememberMe: true` → `Max-Age` = `REMEMBER_ME_TTL_DAYS` (7d), JWT same lifetime.
- Cookie: `HttpOnly; Path=/; SameSite=<COOKIE_SAMESITE>`; `Secure` in production.
- JWT (HS256, issuer-checked) carries **only the user id**. Role and approval limit are re-read from the database on every authenticated request, so they can't be forged or go stale.
- Login errors are identical for "unknown email" and "wrong password", and an unknown email still burns a bcrypt compare (no enumeration by message or timing).
- Register/login are rate limited per IP; only *failed* attempts count.

**Middleware for later modules**
```ts
import { authenticate, requireRole } from './middleware/auth';
router.post('/x/approve', authenticate, requireRole('APPROVER'), handler);
// `req.user` is { id, name, email, role, approvalLimit: Prisma.Decimal | null, … } — never the hash.
```
Approval-limit comparisons in later modules must use `Prisma.Decimal` (`req.user.approvalLimit.gte(total)`), never `Number`.

## 6. Account provisioning (no self-service approvers)

Public registration can only ever create a `REQUESTER`. The request schema is strict, the role is hard-coded server-side, and the DB constraint forbids a requester having a limit. Approvers are created by an operator with shell access and the database URL:

```bash
PROVISION_PASSWORD='Str0ngPassw0rd' npm run provision:user -- \
  --name "Dana Approver" --email dana@company.com --role APPROVER --limit 25000.00
```

- The password comes from `PROVISION_PASSWORD` or a hidden prompt — never a CLI argument.
- `--limit` is an exact decimal string (≤ 12 integer digits, ≤ 2 decimals), required for approvers and rejected for requesters.
- To disable public sign-up entirely: `ALLOW_PUBLIC_REGISTRATION=false`.

## 7. Verification results

Executed in the build sandbox (Node 22, PostgreSQL 16.15, Prisma 7.10.1):

| Check | Result |
|---|---|
| `tsc --noEmit` (src + scripts + tests) | ✅ no errors |
| `npm run build` (`tsc -p tsconfig.build.json`) | ✅ |
| `vitest run` against local PostgreSQL | ✅ **82 passed / 82**, 9 files |
| Mutation check (weakened strict schema, CSRF check, `requireRole`) | ✅ each made the relevant tests fail; restored afterwards |
| Compiled server (`node dist/server.js`) + `curl` with a cookie jar: health, ready, login, `/me`, wrong password, role-injection on register, logout, `/me` after logout, missing CSRF header | ✅ as documented in §5; log contained no passwords/JWTs/cookies |
| `provision-user` script: create approver, duplicate, approver w/o limit, weak password | ✅ |

Test coverage by requirement: health · login success/invalid (incl. enumeration parity) · duplicate registration (incl. concurrent race) · password hashing (bcrypt, salting, DB stores hash only) · protected route without auth · role authorization (403/401 ordering) · logout + cookie clearing + session dead afterwards · plus CSRF/CORS, JWT tampering (wrong secret, `alg=none`, expired, wrong issuer, forged role claim, deleted user), env validation, DB CHECK constraints, exact-decimal storage, rate limiter.

**Not executed (recommended before relying on it):**
- `prisma migrate deploy` / `migrate status` / `migrate dev` (schema engine could not be downloaded in the sandbox).
- Any connection to a real Supabase instance (TLS via `DATABASE_SSL=require`, pooler on port 6543 with the `pg` adapter).
- Deployment to Render/Vercel; cross-site cookie behaviour in real browsers.
- Running the actual Next.js frontend against this API.
- `npm ci` from a clean checkout on your machine.

### Audit addendum (2026-12-02)

Independent re-audit of Module 1. No frontend source was available to the auditor.

**Reproducibility of the original "82 passed".** Re-run from a fresh unzip of the original delivery: `npm ci` then `npm test` -> **82 / 82 passed (9 files)** against PostgreSQL 16. Preconditions: Node >= 20.11; a throwaway database whose name contains `test` and `TEST_DATABASE_URL` set in `.env.test` (otherwise the suite stops immediately with a clear message); network access to `binaries.prisma.sh` for `npm test`'s `pretest: prisma generate` (blocked in the auditor's sandbox, worked around there with `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true`, which affects only the sandbox). The README's mutation-check and curl claims were not re-run as written; the auditor ran equivalent checks of its own changes.

**Current state: 93 / 93 passed (11 files).** `tsc --noEmit`, `prisma validate`, `prisma generate` and `npm run build` pass.

**Changes in the audit:** RLS migration for `users`; `sslmode=` in `DATABASE_URL` rejected at startup; `Cache-Control: no-store` on `/api/auth`; `prisma.config.ts` falls back to `DATABASE_URL` when `DIRECT_URL` is empty; `users.department` added (migration + schema + API + provisioning); deployment guidance (section 10).

**Never tested against a live Supabase project** (everything below ran on a local PostgreSQL 16 only):
- `prisma migrate deploy`, `migrate status`, `migrate dev` (schema engine unavailable) - the three migrations were applied via the test setup and `psql`, not by Prisma.
- TLS to Supabase (`DATABASE_SSL=require`/`verify`) and the pg driver against the real pooler.
- The transaction pooler on port 6543 with the `pg` adapter (prepared-statement behaviour, connection limits).
- Session pooler / direct connection for `DIRECT_URL` (including IPv6-only direct host).
- The RLS migration on Supabase's real `postgres` role and real `anon`/`authenticated` roles (simulated locally with look-alike roles only), and the Data API itself.
- `gen_random_uuid()` and `timestamptz` behaviour on Supabase's PostgreSQL version.
- Real-browser cookie behaviour, Vercel/Render deployment, and the actual frontend source.

## 8. Status

**Done (Module 3):** approver assignment, approve / reject (assigned approver only, approval limit, row-locked + guarded updates), bulk approval with per-item results, append-only audit history (§12).

**Done (Module 2):** requisitions + line items (item name, quantity, unit price, calculated total), vendor name, Decimal totals, draft edit, submit (`DRAFT` -> `SUBMITTED`), archive/restore, REQUESTER-only creation, per-owner authorization (§11).

**Done (Module 1):** Express foundation (modular layout, Zod env validation, central error handler, structured request logging with redaction, helmet, cookie-parser, explicit-origin CORS, CSRF header/Origin check, body-size limit, graceful shutdown) · `GET /api/health` (+ `/ready`) · Prisma/Supabase config · `users` model + migration · register/login/logout/me · bcrypt · JWT cookies · `authenticate` + `requireRole` · provisioning script · tests.

**Done (Module 5):** role dashboards, weekly trends, status distribution, spend, overdue commitments, richer requisition search / filters / sorting, secure CSV export of open commitments (§14).

**Pending (later modules):** escalation, free-form comments, notifications / overdue alerts, demo seed data, deployment config.
**Frontend endpoints not implemented (outside the four requested):** `POST /auth/sso`, `POST /auth/forgot-password`, `PATCH /auth/profile`, `POST /auth/change-password` — they currently return a JSON 404.

## 9. Known limitations

1. **Logout is client-side revocation only.** JWTs are stateless; a copied token stays valid until it expires (12h / 7d). Fix when needed: add a `token_version` column checked in `authenticate`.
2. **Rate-limit state is in memory** — per instance, reset on restart. Use a shared store if you scale out.
3. **`approvalLimit` is sent as a JSON number** because the frontend types it as `number`. It is exact in the database (`DECIMAL(14,2)`) and values ≤ 12 integer digits survive a float round-trip for display, but the server must never do approval arithmetic on that float.
4. **Public registration is on by default** (creates requesters only). Set `ALLOW_PUBLIC_REGISTRATION=false` for a closed deployment.
5. **Register signs the user in** (sets the session cookie). Reasonable default; trivial to change.
6. **Cross-site cookies are not a reliable deployment.** See "Deployment: keep the frontend and API on one site" below.
7. **`npm audit`** reports 3 high findings, all one issue: a ReDoS in `effect`, a transitive dependency of the Prisma CLI's config loader (`prisma` → `@prisma/config` → `effect`). The suggested fix is a breaking downgrade to Prisma 6.12, which I did not apply. This repo's code does not use that library directly; I did not analyse reachability inside Prisma. Re-check when Prisma ships a fix.
8. **Prisma 7 notes:** the client is generated into `src/generated/` (git-ignored) and the build relies on TypeScript's `rewriteRelativeImportExtensions` because the generated code imports `./x.ts`. If you change the Prisma/TS version, re-run `npm run build && node dist/server.js` once.
9. Email is case-normalised to lowercase; no email verification or password-reset flow exists.
10. **Render deploy hint (untested):** build `npm ci --include=dev && npm run build && npm run prisma:migrate:deploy`, start `npm start`, set `TRUST_PROXY=1`, `NODE_ENV=production`, and the same-site cookie settings below.

## 10. Deployment: keep the frontend and API on one site

**The problem.** A browser treats `https://myapp.vercel.app` and `https://myapi.onrender.com` as *different sites* (`vercel.app` and `onrender.com` are public suffixes, so each project is its own site). The session cookie set by the API is then a **third-party cookie** from the frontend's point of view. It needs `SameSite=None; Secure`, and even then: Safari (ITP) and Firefox (Total Cookie Protection) block or partition it by default, Chrome blocks it in Incognito or when the user chooses to, and Brave blocks it. Users would see "login works, then `/me` returns 401" depending on their browser. The `Partitioned` (CHIPS) attribute is not set here and would not fix Safari. This is the browser's model, not a bug in the backend.

**Recommended (reliable): one registrable domain, two subdomains.** Buy/use a custom domain and attach it to both services:

| Service | Host |
|---|---|
| Vercel (frontend) | `https://app.example.com` |
| Render (API) | `https://api.example.com` |

`app.example.com` and `api.example.com` are the same site, so the cookie is first-party in every browser.

```bash
# Render environment
NODE_ENV=production
FRONTEND_ORIGIN=https://app.example.com     # exact origin, no trailing slash
COOKIE_SAMESITE=lax                         # NOT none
# COOKIE_SECURE defaults to true in production
# COOKIE_DOMAIN is not needed (host-only cookie on api.example.com is sent to that host)
TRUST_PROXY=1                               # Render = 1 hop; otherwise all users share one rate-limit bucket
DATABASE_SSL=require
```
Frontend: `NEXT_PUBLIC_API_URL` (or equivalent) = `https://api.example.com/api`, and every request uses `credentials: 'include'`.

**Alternative: proxy through the frontend host** (Next.js `rewrites` from `/api/*` to the Render URL). The browser only talks to the Vercel origin, so the cookie is first-party there. Set `FRONTEND_ORIGIN` to the Vercel origin and `COOKIE_SAMESITE=lax`. Caveats: untested here; the API sees Vercel's IP, so `TRUST_PROXY=1` would rate-limit all users together unless the forwarded-for chain is handled; and Vercel rewrites add latency.

**Not recommended:** `*.vercel.app` + `*.onrender.com` with `COOKIE_SAMESITE=none`. The backend supports it (the env check enforces `Secure`), but expect broken logins in Safari/Firefox.

Verified in the audit sandbox: the production + `lax` + `https://app.example.com` configuration emits `Set-Cookie: ...; HttpOnly; Secure; SameSite=Lax`, CORS headers only for that exact origin, and no CORS headers for any other origin. **Not verified:** real browsers, real Vercel/Render, real DNS/TLS.


## 11. Module 2 — Requisition Management

Layering is unchanged: `requisition.routes` → `requisition.controller` → `requisition.service` → Prisma. Every route needs a session (`authenticate`), responses carry `Cache-Control: no-store`, and all mutations need `X-Requested-With: XMLHttpRequest` (existing CSRF rule). Responses use the existing envelopes.

### Data model (migrations `20261202000003`, `20261202000004`, `20261202000005`)

- `requisitions`: `id`, `number` (serial, shown as `REQ-000042`), `title`, `description`, `department`, `vendor_name` (`VARCHAR(150)`, default `''`), `priority` (`LOW|MEDIUM|HIGH|URGENT`), `status` (`DRAFT|SUBMITTED`), `needed_by` (date), `total_amount` `DECIMAL(14,2)`, `requester_id` → users (RESTRICT), `submitted_at`, `archived_at`, timestamps.
- `requisition_line_items`: `requisition_id` (CASCADE), `line_number`, `item_name` (product / item name, required, `VARCHAR(255)`), `description` (optional extra detail, default `''`), `quantity` `DECIMAL(12,3)`, `unit`, `unit_price` `DECIMAL(14,2)`, `line_total` `DECIMAL(14,2)`, unique `(requisition_id, line_number)`.
- Database CHECKs (hand-written): title >= 3 chars; line `item_name` not blank; total >= 0; quantity > 0; unit price >= 0; **`line_total = round(quantity * unit_price, 2)`**; a non-DRAFT (i.e. `SUBMITTED`) requisition must have `submitted_at` and a total > 0; DRAFT must not have `submitted_at`.
- RLS enabled (no policies) on both tables and `anon`/`authenticated` privileges revoked, as required by §4.
- Archive is a flag (`archived_at`), independent of `status`, so restoring brings the draft back exactly as it was.

### Money rules

All arithmetic is exact `Decimal` in `src/utils/money.ts` (a 40-digit, half-up clone, because Prisma's default 20-digit precision is too small for quantity x price). `line_total = round_half_up(quantity x unit_price, 2)`; `total_amount` = exact sum of line totals. Clients **cannot** send totals: `totalAmount`, `lineTotal`, `status`, `requesterId`, `archivedAt`, `submittedAt`, `requisitionNumber` are rejected with `400 VALIDATION_ERROR` ("This field is not allowed."). Input amounts may be a JSON number or a decimal string; quantity <= 9 whole + 3 decimal digits (> 0), unit price <= 12 whole + 2 decimals (>= 0). Totals above 999,999,999,999.99 return `400 AMOUNT_TOO_LARGE`. Amounts are returned as JSON numbers (same convention as `approvalLimit`); the database holds the exact value.

### Endpoints

| Method & path | Who | Body / query | Success | Errors |
|---|---|---|---|---|
| `POST /requisitions` | **`REQUESTER` only** (owns it) | `{ title, description?, department?, vendorName?, priority?, neededBy?, lineItems?[{ itemName, description?, quantity, unit?, unitPrice }] }` | `201` full requisition (DRAFT) | `403 FORBIDDEN` (APPROVER), `400 VALIDATION_ERROR`, `400 AMOUNT_TOO_LARGE` |
| `GET /requisitions` | signed in | `page, pageSize(<=100), status, archived=active\|archived\|all, mine, q, sortBy, sortOrder` | `200 { items, page, pageSize, total, totalPages }` (rows have `lineItemCount`, no `lineItems`) | `400 VALIDATION_ERROR` |
| `GET /requisitions/:id` | owner; approvers also for non-draft | — | `200` requisition with `lineItems` | `404 REQUISITION_NOT_FOUND`, `400` bad id |
| `PUT` / `PATCH /requisitions/:id` | owner only | any of the create fields (>= 1). `lineItems`, when present, **replaces** all lines; send a line's `id` to keep it | `200` requisition | `403 NOT_REQUISITION_OWNER`, `409 REQUISITION_NOT_DRAFT`, `409 REQUISITION_ARCHIVED`, `400` |
| `POST /requisitions/:id/submit` | owner only | — | `200` status `SUBMITTED` | `400 REQUISITION_NOT_SUBMITTABLE` (no lines / zero total / past needed-by), `409` not draft / archived, `403`, `404` |
| `POST /requisitions/:id/archive` | owner only | — | `200` `isArchived: true` | `409 REQUISITION_NOT_DRAFT`, `409 REQUISITION_ALREADY_ARCHIVED`, `403`, `404` |
| `POST /requisitions/:id/restore` | owner only | — | `200` `isArchived: false` | `409 REQUISITION_NOT_ARCHIVED`, `403`, `404` |

Requisition object: `{ id, requisitionNumber, title, description, department, vendorName, priority, status ("DRAFT"|"SUBMITTED"), neededBy ("YYYY-MM-DD"|null), totalAmount, lineItemCount, requester{id,name,email,department}, isArchived, archivedAt, submittedAt, createdAt, updatedAt, lineItems?[{id,lineNumber,itemName,description,quantity,unit,unitPrice,lineTotal}] }`.

**Line items.** Each line has a required product/item name (`itemName`), an optional free-text `description`, a `quantity`, a `unit` (default `each`), a `unitPrice` and a **server-calculated `lineTotal`** (`quantity x unitPrice`, half-up to 2 decimals; never accepted from the client). `vendorName` is a single supplier name on the requisition (optional, trimmed, max 150 chars, empty string when not given; also matched by the list `q` search). It is not required to submit.

### Business and authorization rules

- **Visibility:** you always see your own requisitions. An `APPROVER` also sees other people's *submitted* requisitions (never their drafts). Anything else is `404` (not `403`), so ids cannot be probed.
- **Ownership:** only the creator can edit, submit, archive or restore. A user who can *see* a requisition but does not own it (an approver) gets `403 NOT_REQUISITION_OWNER`.
- **Roles:** only a `REQUESTER` can create a requisition; an `APPROVER` receives `403 FORBIDDEN`. The role check runs before body validation, so an approver gets 403 even for an invalid body. Edit/submit/archive/restore remain owner-only. (Approver assignment and approve / reject are Module 3, §12.)
- **Status lifecycle:** `DRAFT` -> `SUBMITTED` (Module 3 adds the final `APPROVED` / `REJECTED`, §12). (The earlier `PENDING_APPROVAL` value was renamed to `SUBMITTED`; the API no longer accepts or returns it, including as a `status` list filter.)
- **Edit:** DRAFT and not archived only. A past `neededBy` is rejected when it is *changed*; an old draft can still be re-saved with its unchanged date.
- **Submit:** requires >= 1 line item, total > 0, `neededBy` not in the past. The total is recomputed from the stored lines at submit time.
- **Archive:** DRAFT only (submitted requisitions cannot be archived); archived drafts cannot be edited or submitted until restored.
- **Concurrency:** every mutation locks the row (`SELECT ... FOR UPDATE`) inside a transaction and re-checks the current state, so edit/submit/archive races cannot corrupt totals or double-submit.
- "Today" for the needed-by check is the server's UTC date.

### Migrate

```bash
npm run prisma:migrate:deploy      # applies 20261202000003, 20261202000004 and 20261202000005 (uses DIRECT_URL)
npx prisma migrate status
```

**Migration `20261202000005_vendor_submitted_status_line_item_name`** is additive and data-preserving; the earlier migrations are not edited, so databases that already applied them upgrade in place:

1. `requisitions.vendor_name` added (`NOT NULL DEFAULT ''`, existing rows get `''`).
2. `ALTER TYPE requisition_status RENAME VALUE 'PENDING_APPROVAL' TO 'SUBMITTED'`: existing submitted rows are kept and now read `SUBMITTED`; the submitted-state CHECK continues to apply.
3. `requisition_line_items.item_name` added and backfilled from the old `description`, then set `NOT NULL`; `description` becomes optional (default `''`); the old description-not-blank CHECK is replaced by an item-name-not-blank CHECK.

**API-breaking changes for clients:** status value `SUBMITTED` (was `PENDING_APPROVAL`); line items must send `itemName` (what used to be the required `description`); `POST /requisitions` is 403 for approvers.

> The Module 2 migrations are hand-written to match Prisma's output (same approach as Module 1). They were applied to PostgreSQL 16 by the test suite, but `prisma migrate deploy` / `migrate dev` / `migrate diff` could not be run in the build sandbox (schema engine download blocked). After deploying, run `npx prisma migrate status`, and `npx prisma migrate dev --create-only` once locally: it should report no pending schema changes.

### Frontend assumptions to check

The frontend source was not available. Field names, the status/priority enum values, the list envelope (`data.items` + paging fields) and `PUT`/`PATCH` for edits are reasonable defaults, not a verified contract. Adjust `src/schemas/requisition.schema.ts` / `toPublicRequisition` in `src/services/requisition.service.ts` if your types differ.

### Module 2 tests (`tests/requisition.*.test.ts`, `tests/db.requisitions.constraints.test.ts`)

Money arithmetic (float traps, half-up rounding, full-width operands) · create (success, REQUESTER-only (approver 403), vendor name, line item name and calculated totals, exact DB storage, requester from session, department default, numbering, server-owned fields rejected, every numeric/date/enum validation, amount overflow, atomicity, 401, CSRF) · read/list (own vs others, approver visibility, pagination, filters, search, sort, bad query) · update (replace lines, partial PATCH, id preservation, rollback on invalid input, foreign line ids, past-date rule, owner/approver/state rules) · submit (success, recompute, each refusal, auth) · archive/restore (flag, list filters, intact restore, 409s, ownership) · database CHECKs, FK behaviour, RLS · migration upgrade of legacy data (`tests/db.migration.upgrade.test.ts`) · concurrency (deterministic row-lock test, double submit, edit-vs-submit invariant).

### Corrections round (vendor, REQUESTER-only create, SUBMITTED, line item name) — verification results

Run on 2026-12-02 in the build sandbox (PostgreSQL 16, Prisma 7.10.1), after the changes, against a real PostgreSQL test database:

| Check | Result |
|---|---|
| Baseline on the unmodified ZIP (before any change) | 166 / 166 tests passed, `tsc --noEmit` clean |
| `npx tsc --noEmit` after the changes | passed, no errors |
| `npx prisma validate` | passed |
| `npm run build` | passed |
| `npm test` (`vitest run`, real PostgreSQL) | **177 passed / 177**, 19 files |

New or changed coverage in this round: `vendorName` create / default / trim / length / update / clear; approver `POST /requisitions` -> 403 (valid and invalid body, nothing created); line item `itemName` required, trimmed and length-limited, optional `description`, calculated `lineTotal` and total (including half-up 49.975 -> 49.98); status is `SUBMITTED` end to end (service, list filter, DB CHECK, enum labels are exactly `DRAFT, SUBMITTED`); `tests/db.migration.upgrade.test.ts` replays migrations 1-4 in an isolated schema with legacy data (a `PENDING_APPROVAL` row and a description-only line), applies migration 5 and asserts the row is `SUBMITTED`, the line's `item_name` equals the old description, `vendor_name` is `''`, and the submitted-state CHECK still works. One existing test (`requisition.read`) created a draft *as an approver* through the API; since that is now forbidden, the approver's own row is seeded directly so the "you always see your own rows" rule is still covered.

**Not rerun in this round:** the mutation checks and the compiled-server `curl` walkthrough listed in the Module 2 results below were done before this round and were not repeated against the new code. Also still not run: `prisma migrate deploy|status|dev|diff` (schema-engine download is blocked in the sandbox; `prisma generate` / `validate` used `PRISMA_SCHEMA_ENGINE_BINARY` pointing at a dummy executable, a sandbox-only workaround), a live Supabase database, and the real frontend. Run `npx prisma migrate status` and `npx prisma migrate dev --create-only` once on a machine with network access to confirm Prisma reports no drift.

### Module 2 verification results (original round, before the corrections above; counts are historical)

Run on 2026-12-02 in the build sandbox (Node 22, PostgreSQL 16, Prisma 7.10.1):

| Check | Result |
|---|---|
| `npm run typecheck` (`tsc --noEmit`, src + scripts + tests) | passed, no errors |
| `npm run build` | passed |
| `npx prisma validate` | passed |
| `npm test` (`vitest run`, real PostgreSQL) | **166 passed / 166**, 18 files (the 93 Module 1 tests are unchanged and still pass; 73 new) |
| Mutation checks (owner check removed, approver draft visibility widened, row lock removed, float arithmetic, half-down rounding, archived-edit guard removed, empty-submit guard removed, foreign-line-id guard removed) | every mutant made at least one test fail; restored afterwards |
| Migrations 3 and 4 applied with `psql` on top of a database already holding Module 1 data | applied cleanly, existing rows intact, RLS on |
| Compiled server (`node dist/server.js`) + `curl` cookie-jar run: register, create, rejected client total, PATCH, archive, edit-while-archived, restore, submit, edit-after-submit, list, unauthenticated | behaved as documented in §11 |

**Not executed:** `prisma migrate deploy` / `migrate status` / `migrate dev` / `migrate diff` (the Prisma schema engine cannot be downloaded in the sandbox; `prisma generate` and `validate` were run with `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true`, a sandbox-only workaround). Therefore the hand-written migration SQL has not been diffed by Prisma against `schema.prisma`. Also not run: a live Supabase database, the real Next.js frontend, `npm ci` on your machine.

## 12. Module 3 — Approval Workflow & Approver Assignment

Lifecycle: `DRAFT` → `SUBMITTED` → `APPROVED` | `REJECTED`. Only `SUBMITTED` requisitions can be assigned, approved or rejected; `APPROVED` / `REJECTED` are final (and, like any non-draft, can no longer be edited, re-submitted or archived).

All routes are under `/api/requisitions`, need a session (and the CSRF header on POST), and use the usual envelope `{ data, message?, meta }`. Errors are `{ code, status, message, details? }` as everywhere else.

### Endpoints

| Method & path | Who | Request body | Success | Errors |
|---|---|---|---|---|
| `GET /:id/eligible-approvers` | owner, or current approver | — | `200` `data: [{ id, name, email, department, approvalLimit }]` (approvers whose limit >= total, not the requester, by name) | `403 NOT_AUTHORIZED_TO_ASSIGN`, `404`, `409 REQUISITION_NOT_SUBMITTED` |
| `POST /:id/assign-approver` | the requester who owns it, or the currently assigned approver (hand-over) | `{ approverId (uuid), comment? (<=1000) }` | `200` full requisition with `assignedApprover`, `assignedAt` | `400 VALIDATION_ERROR`, `400 INVALID_APPROVER` (not an approver / unknown / is the requester), `400 APPROVER_LIMIT_INSUFFICIENT`, `403 NOT_AUTHORIZED_TO_ASSIGN`, `404`, `409 REQUISITION_NOT_SUBMITTED`, `409 APPROVER_ALREADY_ASSIGNED` |
| `POST /:id/approve` | `APPROVER` role | `{ comment? (<=1000) }` | `200` full requisition, `status: "APPROVED"`, `decidedAt`, `decidedBy`, `decisionComment` | `403 FORBIDDEN` (requester), `403 SELF_APPROVAL_FORBIDDEN`, `403 NOT_ASSIGNED_APPROVER`, `403 APPROVAL_LIMIT_EXCEEDED`, `404`, `409 REQUISITION_NOT_SUBMITTED`, `409 CONCURRENT_MODIFICATION` |
| `POST /:id/reject` | `APPROVER` role | `{ reason }` **required**, trimmed, 3–1000 chars | `200` full requisition, `status: "REJECTED"`, `decisionComment` = reason | as approve except no limit error; `400 VALIDATION_ERROR` for a missing / blank / short reason |
| `POST /bulk-approve` | `APPROVER` role | `{ ids: uuid[] (1–50, no duplicates), comment? }` | `200` `data: { total, succeeded, failed, results[] }` (below) | `400 VALIDATION_ERROR`, `403 FORBIDDEN` (requester) |
| `GET /:id/history` | anyone who can see the requisition | — | `200` `data: { items: AuditEvent[] }` oldest first | `404` |

`GET /api/requisitions` additionally accepts `status=APPROVED|REJECTED` and `assignedToMe=true` (approver inbox).

**Requisition object (additive only).** Every Module 2 field is unchanged; Module 3 adds `assignedApprover: {id,name,email,department}|null`, `assignedAt`, `decidedAt`, `decidedBy: {…}|null`, `decisionComment`, and widens `status` to `"DRAFT"|"SUBMITTED"|"APPROVED"|"REJECTED"`. A frontend that ignores the new fields keeps working.

**Audit event.**
```json
{ "id": "…", "eventType": "APPROVER_ASSIGNED | APPROVED | REJECTED",
  "actor": { "id": "…", "name": "Alan Approver", "role": "APPROVER" },
  "previousStatus": "SUBMITTED", "newStatus": "REJECTED",
  "comment": "reason / comment / assignment note or null",
  "assignedApprover": { "id": "…", "name": "…" } , "previousAssignedApprover": null,
  "createdAt": "2026-12-03T10:15:00.000Z" }
```
`assignedApprover` / `previousAssignedApprover` are only set on `APPROVER_ASSIGNED`. `actor.name` / `role` are snapshots taken when the event happened.

**Bulk result.**
```json
{ "total": 3, "succeeded": 2, "failed": 1,
  "results": [
    { "id": "…", "success": true,  "requisition": { "…full requisition, status APPROVED…" } },
    { "id": "…", "success": false, "error": { "code": "NOT_ASSIGNED_APPROVER", "message": "…", "status": 403 } },
    { "id": "…", "success": true,  "requisition": { "…": "…" } } ] }
```
Always HTTP 200 once the request itself is valid (the batch was processed); the truth per item is in `results`, which has exactly one entry per requested id, in request order.

### Business rules (all enforced on the backend)

- **Assignment authorization:** only the owner or the currently assigned approver may assign. Another requester gets `404` (it is not visible to them); an unrelated approver gets `403`. The target must be an `APPROVER`, must not be the requisition's own requester, and must have `approvalLimit >= total` (equal is fine). Assigning the same approver again is `409` (no duplicate event). Re-assignment is allowed while `SUBMITTED` and keeps the earlier events.
- **Decision checks, in this order:** requisition visible (else 404) → you are not its requester (`SELF_APPROVAL_FORBIDDEN`) → it is assigned to you (`NOT_ASSIGNED_APPROVER`; an unassigned requisition cannot be approved by anyone) → still `SUBMITTED` (`REQUISITION_NOT_SUBMITTED`) → **approve only:** total <= your limit **as it is now**, read inside the transaction (`APPROVAL_LIMIT_EXCEEDED`). Requesters are stopped earlier by the `APPROVER` role guard (403 `FORBIDDEN`).
- **The limit caps approvals, not rejections.** An approver can always reject a requisition above their limit (rejecting can only stop spend). Say if you want rejection capped too.
- **Rejection reason is mandatory** (Zod, and again as a database CHECK), stored on the requisition (`decision_comment`) and permanently in the audit event.
- **Concurrency:** every state change runs in one transaction that first locks the requisition row (`SELECT … FOR UPDATE`), re-checks the CURRENT state, then writes with a guarded `UPDATE … WHERE id AND status='SUBMITTED' AND assigned_approver_id=<you>`; if that matches no row the caller gets `409 CONCURRENT_MODIFICATION`. Two simultaneous decisions therefore produce exactly one winner and one decision event.
- **Bulk approval** runs each id in its **own** transaction, one after another, through the same code path as single approval. A failure rolls back only that id. An unexpected error (e.g. a database fault) is reported for that id as `INTERNAL_ERROR` (details are logged, not leaked) and never as a success. Duplicate ids in one request are rejected with 400 so that results always match the request. It is not all-or-nothing by design (the spec asks for per-item outcomes).
- **Audit history is append-only:** one event per assignment / approval / rejection with actor (id + snapshot of name and role), timestamp, previous and new status and comment. A database trigger rejects every `UPDATE` and `DELETE` on the table, foreign keys are `RESTRICT` (a requisition or user with history cannot be deleted), and CHECK constraints limit which transitions can be recorded. The audit row and the requisition change commit or roll back together and share one timestamp.

### Migrations (incremental; no earlier migration edited)

1. `20261202000006_add_requisition_decision_statuses` — `ALTER TYPE requisition_status ADD VALUE 'APPROVED'`, `'REJECTED'`. Separate on purpose: PostgreSQL cannot use a new enum value in the transaction that adds it, and the next migration's CHECKs reference them.
2. `20261202000007_add_approval_workflow` — new enum `audit_event_type`; `requisitions` gains `assigned_approver_id`, `assigned_at`, `decided_at`, `decided_by_id`, `decision_comment` (all NULL for existing rows) with FKs to `users` and an index; new table `requisition_audit_events`; CHECKs (draft has no approver; approver and timestamp travel together; final status ⇔ decision metadata; rejection needs a reason of 3+ chars, written with `COALESCE` so a NULL cannot slip through; legal audit transitions only); the append-only trigger; RLS enabled and anon/authenticated revoked, as for the other tables.

Existing data is preserved (a draft and a `SUBMITTED` requisition simply gain NULL columns); this is exercised by `tests/db.migration.module3.test.ts`.

### Module 3 tests

`tests/approval.assign.test.ts` (assignment, eligibility, authorization, eligible list) · `tests/approval.decision.test.ts` (approve / reject, self-approval, assigned-approver rule, approval limit, invalid transitions, mandatory reason, history) · `tests/approval.bulk.test.ts` (all-success, mixed failures with exact codes cross-checked against the database, an injected database failure mid-batch, idempotent repeat, validation) · `tests/approval.concurrency.test.ts` (parallel approve/approve, approve/reject, 8-way race, assign-vs-approve, concurrent assigns, overlapping bulk requests) · `tests/db.approval.constraints.test.ts` (append-only trigger, CHECKs, RLS) · `tests/db.migration.module3.test.ts` (upgrade of existing data).

Three existing test files (plus the shared `resetDatabase` helper, which now also truncates the audit table) were adapted because Module 3 legitimately changes what they assert, not because behaviour regressed: the invalid-status example in `requisition.read` (`APPROVED` is now valid; `PENDING_APPROVAL` and `BOGUS` are used instead), the enum-label list in `db.requisitions.constraints` (now four labels), and the Module 2 migration-upgrade test (it now replays only the migrations before the one it tests).

### Verification results (2026-12-03, sandbox: PostgreSQL 16, Prisma 7.10.1, real database)

| Check | Result |
|---|---|
| `npm run typecheck` | passed (exit 0) |
| `npm run build` | passed (exit 0) |
| `npm test` | **259 passed, 0 failed**, 25 files (177 before Module 3 + 82 new); run three times in a row with identical results |
| Mutation check | with the row lock and the guarded-UPDATE conditions removed, 5 of the 7 concurrency tests failed; with the code restored (verified identical) all pass, so those tests do detect races |

Two real defects were caught by the new database tests while building this and fixed before delivery: a NULL rejection reason passing the CHECK (fixed with `COALESCE`), and Prisma masking the append-only trigger message behind a generic foreign-key error (fixed by using the default exception code).

**Not run:** `prisma migrate deploy|status|diff` (the schema-engine download is blocked in the sandbox; `prisma generate` / `validate` used `PRISMA_SCHEMA_ENGINE_BINARY` pointing at a dummy executable, a sandbox-only workaround), a live Supabase database, the compiled server under `curl`, and the real Next.js frontend. Run `npx prisma migrate status` and `npx prisma migrate dev --create-only` once where the network is open to confirm Prisma reports no drift.

### Module 3 limitations

1. **No approver administration.** There is no role above `APPROVER`, so assignment is limited to the owner and the current approver. An approver who is not assigned cannot pick a requisition up for themselves, and if the assigned approver is unavailable the requester must re-assign.
2. **No auto-assignment on submit,** and no notification (email / push) when assigned or decided. Submitting (Module 2) is unchanged, and it is not itself written to the audit trail (the requisition keeps `submittedAt`).
3. **Single-step approval.** No multi-level or escalation chains, delegation windows, or re-opening a decided requisition (all later modules).
4. **Bulk approve only** (no bulk reject) and capped at 50 ids per request; items run sequentially, so a very slow batch holds one request open.
5. **History has no pagination or filtering** (a requisition has few events); it is read-only through the API.
6. **`approvalLimit` changes are not audited** and no endpoint changes it; the limit is read live at decision time, so a lowered limit takes effect immediately.
7. Audit timestamps use the application clock (one value per transaction, taken after the lock is held). Across several API servers, clock skew could in theory reorder two events within the same millisecond.


---

## 13. Module 4 — Order & Receiving Management

Lifecycle is now `DRAFT -> SUBMITTED -> APPROVED -> ORDERED -> RECEIVED` (or `SUBMITTED -> REJECTED`). `RECEIVED` is never set by a client: the backend sets it when the last outstanding quantity arrives.

### Endpoints (all under `/api/requisitions`, cookie session, same `{ data, message?, meta }` envelope and `{ code, message, details }` errors)

| Method & path | Who | Result |
|---|---|---|
| `POST /:id/order` | `APPROVER` role | `200` + the updated requisition (`status: "ORDERED"`) |
| `POST /:id/receive` | owning requester, or the approver who placed the order | `201` + `{ receipt, requisition }` |
| `GET /:id/receiving-history` | anyone who can see the requisition | `200` + `{ requisitionStatus, items: Receipt[], progress }` |

**Order body (all optional, strict):** `{ purchaseOrderNumber?: string<=100, expectedDeliveryDate?: "YYYY-MM-DD" (not in the past), notes?: string<=1000 }`. The order date (`orderedAt`) and `orderedBy` are server-owned; sending them is a `400`.

**Receive body:** `{ items: [{ lineItemId: uuid, quantity: positive decimal (<= 9 digits, 3 decimals; number or string), comment?: <=500 }], receivedAt?: ISO-8601 date-time, comment?: <=1000, idempotencyKey?: 8-100 chars }`. One request is one delivery and may cover several line items (each line at most once). `receivedAt` defaults to now, may not be in the future and may not precede the order. The receiver is always the signed-in caller.

**Requisition object (additive only).** New fields: `orderedAt`, `orderedBy`, `purchaseOrderNumber`, `expectedDeliveryDate`, `orderNotes`, `receivedAt`; each line item gains `receivedQuantity` and `outstandingQuantity` (the line's `quantity` is the ordered quantity); `status` widens to include `"ORDERED" | "RECEIVED"`, and `?status=ORDERED|RECEIVED` works on the list endpoint. Audit `GET /:id/history` now also returns `ORDERED` and `RECEIVED` events.

**Receipt object:** `{ id, receivedAt, recordedAt, receivedBy: {id,name,role}, comment, lines: [{ id, lineItem: {id,lineNumber,itemName,unit}, quantity, comment }] }`. `progress.lines[]` gives `orderedQuantity / receivedQuantity / outstandingQuantity / status (NOT_RECEIVED | PARTIALLY_RECEIVED | FULLY_RECEIVED)` per line and `progress.isFullyReceived`.

### Business rules (all enforced on the backend)

- Only an `APPROVED` requisition can be ordered: `409 REQUISITION_NOT_APPROVED` otherwise; ordering twice (or after receiving) is `409 REQUISITION_ALREADY_ORDERED`. Drafts stay invisible to approvers (`404`).
- Receiving needs `ORDERED`: `409 REQUISITION_NOT_ORDERED` before that, `409 REQUISITION_ALREADY_RECEIVED` after completion.
- Quantity must be positive (`400 VALIDATION_ERROR`, field `items.N.quantity`) and may not exceed what is still outstanding on that line (`409 RECEIVED_QUANTITY_EXCEEDS_ORDERED`, with a per-field message saying how much is outstanding). Unknown / foreign line items are `400 INVALID_LINE_ITEM`.
- Duplicates: the same line twice in one delivery is `400`; re-sending an `idempotencyKey` for the same requisition is `409 DUPLICATE_RECEIPT` and records nothing. (Without a key, two identical requests are two real deliveries; the client should send a key if it can retry.)
- A delivery is all-or-nothing: if any line is invalid nothing is written.
- The requisition becomes `RECEIVED` only when every line has `receivedQuantity = quantity`; otherwise it stays `ORDERED`, however many lines are complete.
- Authorization: not signed in `401`; ordering by a requester `403 FORBIDDEN`; receiving by an approver who did not place the order `403 NOT_AUTHORIZED_TO_RECEIVE`; a requester who does not own the requisition gets `404` (same convention as the other modules). The receive rule lives in one function (`assertMayReceive`) if you want to widen it.

### Concurrency and integrity

Every write runs in one transaction that first takes the requisition's row lock (`SELECT ... FOR UPDATE`), so all receipts for one requisition are serialised and always re-check current state. Each line total is advanced by a guarded `UPDATE ... WHERE received_quantity + qty <= quantity`, and a CHECK constraint (`0 <= received_quantity <= quantity`) is the last backstop. Order uses a guarded `UPDATE ... WHERE status = 'APPROVED'`.

Receiving history is append-only: `requisition_receipts` (one row per delivery) and `requisition_receipt_lines` (one row per line per delivery) have triggers that reject every UPDATE and DELETE, and all foreign keys are `RESTRICT`. A composite foreign key guarantees a receipt line's line item belongs to the receipt's requisition. A trigger refuses receipts for a requisition that is not `ORDERED`. The receiver's name and role are snapshotted on each receipt. There is no edit or "undo receipt" API; a correction would need a new, explicit feature.

### Migrations (incremental; no earlier migration edited)

- `20261202000008_add_ordered_received_statuses`: adds `ORDERED` / `RECEIVED` to `requisition_status` and `audit_event_type` (separate file because a new enum value cannot be used in the transaction that adds it).
- `20261202000009_add_order_receiving`: order columns on `requisitions`; `requisition_line_items.received_quantity`; the two receiving tables; CHECKs; the rewritten `requisitions_decision_state_chk` and `requisition_audit_events_transition_chk` (supersets of the old rules); append-only and "must be ORDERED" triggers; RLS lock-down.

Existing data is unaffected (new columns are NULL / 0).

### Module 4 tests

`tests/order.test.ts` · `tests/receiving.test.ts` (full, partial, fractional, multi-line, validation, status rules, duplicates, authorization, history) · `tests/receiving.concurrency.test.ts` · `tests/db.receiving.constraints.test.ts`. Existing-test changes: the enum-label list in `db.requisitions.constraints` (now six labels) and the `resetDatabase` helper (also truncates the two receiving tables).

### Verification results (sandbox: PostgreSQL 16, Prisma 7.10.1, real database)

| Check | Result |
|---|---|
| `npm run typecheck` | passed (exit 0) |
| `npm run build` | passed (exit 0) |
| `npm test` | **325 passed, 0 failed**, 29 files (259 before Module 4 + 66 new); run three times with identical results |
| Mutation check | with `FOR UPDATE` removed from `lockAndLoad`, 3 of the 7 receiving concurrency tests failed; restored, all pass |

**Not run:** `prisma migrate deploy|status|diff` (schema-engine download blocked in the sandbox; `prisma generate` used `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true`, a sandbox-only workaround), a live Supabase database, and the real frontend. Run `npx prisma migrate status` and `npx prisma migrate dev --create-only` once where the network is open to confirm there is no drift (the new composite foreign keys and unique indexes were hand-written to Prisma's naming convention).

### Module 4 limitations

1. Only the two existing roles exist, so "authorized" is defined as above (any approver may order; owner or orderer may receive). There is no dedicated procurement / warehouse role.
2. No correction or reversal of a receipt, no over-delivery tolerance, no rejected / damaged quantity tracking (use the comment).
3. Ordering does not freeze a separate "ordered quantity": it is the line's `quantity`, which cannot change after submit.
4. No notifications, dashboards, analytics, CSV export or overdue alerts (`expectedDeliveryDate` is stored only).
5. Receiving history is not paginated.

---

## 14. Module 5 — Dashboards, Analytics, Search, Pagination & CSV Export

**No database migration is required.** Every figure is computed live from existing columns (`created_at`, `submitted_at`, `ordered_at`, `expected_delivery_date`, `received_quantity`, the audit table). No mock data, no caching. Modules 1–4 behave as before; all additions are new routes or *optional* query parameters.

### Endpoints (cookie session, standard `{ data, meta }` envelope, `{ code, message, details }` errors, `Cache-Control: no-store`, GET only)

| Method & path | Who | Result |
|---|---|---|
| `GET /api/dashboard/requester` | `REQUESTER` only (`403 FORBIDDEN` otherwise) | my counts + amounts per status, my open / overdue commitments, 5 recent requisitions, 5 latest rejections with reason |
| `GET /api/dashboard/approver` | `APPROVER` only | my queue (assigned, unassigned pool, above-my-limit, oldest 5), my decisions (all-time, last 30 days, 5 recent), pipeline by status, awaiting-order, open / overdue commitments |
| `GET /api/analytics/trends?weeks=12` | both roles | zero-filled weekly series (Monday-start, UTC): `created`, `submitted`, `submittedAmount`, `approved`, `rejected` + totals |
| `GET /api/analytics/status-distribution?archived=active\|archived\|all` | both | all six statuses with `count`, `totalAmount`, `percentage` |
| `GET /api/analytics/spend?weeks=12&top=5` | both | spend = ORDERED + RECEIVED by order date: `summary {orders, committed, received, outstanding}`, weekly series, top departments / vendors |
| `GET /api/analytics/overdue-commitments?page&pageSize` | both | paginated ORDERED requisitions past `expectedDeliveryDate` (most overdue first) with `daysOverdue`, `openLines`, `outstandingValue`; `summary` covers all pages |
| `GET /api/commitments/open/export` | both | streamed CSV of open commitments (see below). Filters: `overdue`, `vendor`, `department`, `priority` |
| `GET /api/requisitions` | unchanged route, new optional params | see "Search" below |

`weeks` is 1–52, `top` 1–25, `pageSize` 1–100; anything else is `400 VALIDATION_ERROR`.

### Authorization and ownership (existing rules, reused)

Visibility is the existing rule: a requester sees only their own requisitions; an approver sees their own plus everyone's non-drafts (never other people's drafts). Prisma queries use `visibleTo()`; the few raw-SQL aggregates use `visibleSql()` (`src/services/scope.ts`), and a test asserts both return identical row sets for every user. Filters can only narrow, never widen (`requesterId=<someone else>` as a requester returns nothing). Dashboards check the role in the route *and* the service. Unauthenticated: `401`.

### Definitions

- **Open commitment**: `ORDERED`, non-archived requisition; its *open lines* are lines with `receivedQuantity < quantity`. **Overdue**: `expectedDeliveryDate` strictly before today (UTC); due today is not overdue; no date is never overdue.
- **Outstanding value** per line = `lineTotal − round_half_up(receivedQuantity × unitPrice, 2)`, so received value + outstanding value always equals the line total exactly. SQL and JS use the same formula (tested to the cent, including half-cent cases).
- **Weeks** start Monday 00:00 UTC; the current week is the last point; empty weeks are returned as zeros.
- Approval trends come from the append-only audit trail (`APPROVED` / `REJECTED` events), so they reflect when decisions were made.

### Search, filters, sorting, pagination (`GET /api/requisitions`)

Everything runs in PostgreSQL (`count` + `findMany` with `skip/take`, `id` tiebreaker so pages never overlap). Original params keep their meaning. New optional params, all AND-ed: `priority`, `department` (case-insensitive exact), `vendor` (case-insensitive contains), `requesterId`, `createdFrom/createdTo`, `neededFrom/neededTo` (inclusive `YYYY-MM-DD`), `minAmount/maxAmount` (exact decimals), `overdue=true`. `q` now also searches PO number and line item names. `sortBy` adds `title`, `status` (lifecycle order), `priority` (LOW→URGENT), `submittedAt`, `expectedDeliveryDate`; the two new nullable sorts put missing dates last in both directions (the existing `neededBy` sort is unchanged). Reversed ranges (`createdFrom > createdTo`, `minAmount > maxAmount`) are `400`.

**Behaviour fix:** Prisma's `contains` / case-insensitive `equals` do not escape `%` and `_`, so `q=%` used to match every row. User text is now escaped (`escapeLike`) for `q`, `vendor` and `department`, so those characters match literally.

### CSV export (`GET /api/commitments/open/export`)

One row per **open line**: Requisition Number, Title, Vendor, Department, Requester, Priority, Purchase Order, Ordered At (UTC), Expected Delivery Date, Overdue, Days Overdue, Line, Item, Unit, **Ordered Quantity, Received Quantity, Outstanding Quantity**, Unit Price, Outstanding Value. Quantities have 3 decimals and money 2, written from exact decimals (never floats). Fully received lines are omitted.

Security and robustness: authentication + the standard visibility rule; per-user rate limit (`RATE_LIMIT_EXPORT_MAX` / `RATE_LIMIT_EXPORT_WINDOW_MINUTES`, default 30 per 15 min, in-memory per instance); `Content-Disposition: attachment`, `no-store`, `nosniff`; **CSV/formula-injection defence** (text starting with `= + - @ TAB CR` is prefixed with `'`); RFC 4180 quoting, CRLF, UTF-8 BOM (Excel); control characters stripped; exports above 10,000 requisitions are refused with `413 EXPORT_TOO_LARGE` (narrow with filters); rows are streamed in keyset batches of 500 (constant memory, backpressure honoured). Validation and permission errors are returned as normal JSON *before* any CSV byte is sent. Each export writes one log line (user, counts, no cell data).

### Files

New: `src/services/{scope,analytics.service,dashboard.service,commitment.service}.ts`, `src/schemas/analytics.schema.ts`, `src/utils/csv.ts`, `src/controllers/dashboard.controller.ts`, `src/routes/{dashboard,analytics,commitment}.routes.ts`. Modified: `routes/index.ts`, `services/requisition.service.ts` (list filters, `escapeLike`, exported `summaryInclude`), `schemas/requisition.schema.ts` (new list params, exported `booleanQuery`), `middleware/rateLimit.ts`, `config/env.ts`, `.env.example`, `vitest.config.mts`.

### Module 5 tests (163 new)

`csv.util` · `dashboard.scope` (401 / 403 matrix, SQL-vs-Prisma visibility parity) · `dashboard.requester` · `dashboard.approver` · `analytics.trends` (Monday boundary, backdating, fixed clock) · `analytics.status-spend` · `analytics.overdue` · `requisition.search` (every filter / sort / pagination / validation / wildcard / injection / visibility) · `commitments.export` (format, exact quantities, RBAC, injection, filters, 1,100-requisition batching, 10,001 cap, rate limiter).

### Module 5 limitations

1. Analytics are live aggregate queries without extra indexes; fine for tens of thousands of requisitions. If it grows, consider indexes on `requisitions(ordered_at)`, `requisitions(status, expected_delivery_date)` and `requisition_audit_events(event_type, created_at)` (not added: "migrations only if required").
2. The export reads in batches without a single snapshot, so a requisition received mid-download may show its older or newer state.
3. The export rate limiter is in-memory (per instance, resets on restart), like the login limiter.
4. "Today" and week boundaries are UTC, not the viewer's time zone.
5. No scheduled reports, alerts or notifications for overdue items (later module).


## 15. Module 6 — Overdue Alerts, Complete Audit Timeline & Business-Rule Integration

### Endpoints (cookie session, standard envelope and error shape, `Cache-Control: no-store`)

| Method + path | Who | Purpose |
|---|---|---|
| `GET /api/alerts/overdue-deliveries?status=active\|dismissed\|all&page&pageSize` | any signed-in user (requesters: own requisitions; approvers: all non-drafts) | Overdue-delivery alerts, most overdue first, with `summary: { active, dismissed }` |
| `POST /api/alerts/overdue-deliveries/:id/dismiss` body `{ comment? }` | APPROVER (not the requisition's own owner) | Dismiss the alert of requisition `:id` |
| `PATCH /api/requisitions/:id/delivery-dates` body `{ neededBy?, expectedDeliveryDate?, comment? }` (`null` clears) | `neededBy`: the owning requester; `expectedDeliveryDate`: the approver who placed the order | Change dates of an ORDERED requisition (needed so alerts can re-arm; not previously possible after submission) |
| `GET /api/requisitions/:id/history` (existing) | unchanged visibility | Now the **complete** timeline; each event gains `details` |

New error codes: `ALERT_NOT_ACTIVE` (409), `ALERT_ALREADY_DISMISSED` (409), `SELF_DISMISSAL_FORBIDDEN` (403), `NOT_AUTHORIZED_TO_CHANGE_DELIVERY_DATE` (403), `REQUISITION_NOT_ORDERED` / `REQUISITION_ALREADY_RECEIVED` (409, delivery dates), plus the usual `VALIDATION_ERROR` (400).

### Alert rules
An alert is **derived** (no alerts table), so it cannot go stale. A requisition has one when it is `ORDERED`, not archived, has at least one open line (`received_quantity < quantity`), and its **due date is strictly before today (UTC)**. The due date is the **earlier of `needed_by` and `expected_delivery_date`** (whichever are set). Due today is not overdue; no date never alerts. Each alert shows the open lines, outstanding quantities and exact outstanding value, `daysOverdue`, and `dueDateSource` (`NEEDED_BY` / `EXPECTED_DELIVERY_DATE` / `BOTH`).

**Dismissal and re-appearance.** `requisitions.due_date_revision` is moved forward by a database trigger whenever `needed_by` or `expected_delivery_date` changes (any code path). A dismissal row stores the revision it was made on, and an alert counts as dismissed only if a dismissal exists for the *current* revision. So any date change re-arms the alert, and it shows again once the (new) due date passes. A partial delivery, re-sending identical dates, or other edits do not. Dismissal is shared (hides the alert for everyone), append-only, one per requisition per revision (unique index), and is written together with an `ALERT_DISMISSED` audit event.

### Audit timeline
New event types: `CREATED`, `EDITED` (only when something changed; `details.changes` has from/to), `SUBMITTED`, `PARTIALLY_RECEIVED` (one per delivery that left items open), `DELIVERY_DATE_CHANGED`, `ALERT_DISMISSED`. The final delivery is still the single `RECEIVED` event. Receipt events carry `details.receiptId` and per-line quantities / `outstandingAfter`. Every event is written in the same transaction as the change it records, so a refused or rolled-back action leaves no history. New columns: `details JSONB` and `seq` (insertion-order tie-breaker). The `GET .../history` response keeps every old field and only adds `details` and new `eventType` values (the frontend's `eventType` union must accept them).

### Business-rule integration
Audited rather than rewritten: ownership, approval limits (checked at assignment *and* decision), mandatory rejection reasons (Zod + DB CHECK), self-approval, and receiving constraints were already enforced by Modules 2–4 and are now covered by one cross-module suite (`tests/business-rules.test.ts`) that also checks refusals have no side effects. Added: a DB CHECK that nobody can be recorded as having decided their own requisition (`NOT VALID`, so old rows are not re-checked), and DB triggers requiring a dismissal to target an ORDERED requisition's current revision.

### Migrations (incremental; no earlier migration edited)
- `20261202000010_add_audit_timeline_event_types` — six enum values (own file: PostgreSQL cannot use a new enum value in the transaction that adds it).
- `20261202000011_add_overdue_alerts_audit_timeline` — `details`/`seq` columns, `due_date_revision` + trigger, `requisition_alert_dismissals` (append-only, RLS lock-down), widened audit transition CHECK, decider CHECK, and a **back-fill** of `CREATED`, `SUBMITTED` and non-final `PARTIALLY_RECEIVED` events (marked `details.backfilled`) for existing requisitions.

### Files
New: `src/services/{audit,alert,delivery-date}.service.ts`, `src/controllers/alert.controller.ts`, `src/routes/alert.routes.ts`, `src/schemas/alert.schema.ts`, `src/utils/clock.ts`. Modified: `prisma/schema.prisma`, `routes/index.ts`, `routes/requisition.routes.ts`, `services/{requisition,receiving,approval,commitment}.service.ts` (commitment: one `export`).

### Module 6 tests (135 new)
`alerts.overdue` · `alerts.dismiss` · `alerts.reappearance` · `alerts.concurrency` · `audit.timeline` · `business-rules` · `db.alerts.constraints` · `db.migration.module6` (upgrade of seeded Module 1–5 data). Existing tests were kept; the only edits were to assertions that counted audit events (see below).

### Verification results
Sandbox: PostgreSQL 16, Prisma 7.10.1, real database, no mocks of the database or services (only the "today" clock is substituted in alert tests). `npm run typecheck`: clean. `npm run build`: clean. `npm test`: **623 passed (488 pre-existing + 135 new)**. The new suites were run three more times in a row without a failure.

Existing tests changed (assertions only, none deleted): `tests/helpers/approval.ts` (`auditEvents` hides the Module 6 event types so older tests keep their meaning; new `fullAuditEvents`), `tests/helpers/db.ts` (truncates the new table), `approval.bulk` / `approval.concurrency` (`decisionEvents` now means APPROVED/REJECTED instead of "not APPROVER_ASSIGNED"), `approval.decision` (two `/history` tests now expect the leading `CREATED`, `SUBMITTED` events).

### Module 6 limitations
1. The original assignment text was not available to me; "all assignment business rules" was interpreted as the rules named in the request plus those already in Modules 2–5. If your assignment has rules beyond these, they are not covered.
2. "Overdue" for alerts (earlier of needed-by / expected date) differs from Module 5's overdue commitments (expected date only). Both are documented; Module 5 was not changed.
3. Ordering is not limited by the orderer's approval limit (any approver may order an approved requisition), as in Module 4.
4. Dismissal is shared, not per user; requesters cannot dismiss. Dates cannot be moved into the past, and only ORDERED requisitions accept date changes.
5. Edits of drafts made before this migration cannot be reconstructed, so back-filled timelines have no `EDITED` events.
6. Alerts are pull-only (no push / email notifications). "Today" is UTC.
7. The assigned-approver rule is not mirrored in the database (a Module 3 test models legacy rows that violate it).
8. One Module 5 test (`analytics.trends`) fails if the PostgreSQL session time zone is not UTC (seen with a non-UTC database in my sandbox; passes on UTC). Not changed.
