# Learning Notes

A personal knowledge base for learning notes, built as an installable PWA. Notes live in unlimited nested folders. Each folder holds topics that expand like an accordion and contain rich text, syntax-highlighted code and images. There is also auto-save, global search, and read-only access for regular users.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui · Prisma 7 + PostgreSQL · Auth.js v5 · TipTap 3 · S3-compatible storage · service worker.

---

## Quick start (local development)

Requirements: Node 20+ and Docker.

```bash
# 1. Start PostgreSQL (port 5433) and RustFS, an S3-compatible store (ports 9000/9001)
docker compose up -d

# 2. Configure the environment
cp .env.example .env
#    then set AUTH_SECRET (npx auth secret) plus ADMIN_EMAIL / ADMIN_PASSWORD (min. 12 characters)

# 3. Install dependencies, create the schema, create the admin account and the storage bucket
npm install
npm run db:migrate
npm run db:seed            # or: npm run db:seed:sample  (also adds example folders and topics)

# 4. Run the app
npm run dev                # http://localhost:3000
```

Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Create reader accounts under **Users** in the sidebar.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `AUTH_SECRET` | ✅ | Signs and encrypts session tokens (`npx auth secret`) |
| `AUTH_TRUST_HOST` | prod | `true` when running behind a reverse proxy or on a custom domain |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | seed | Initial admin account (created or updated by `npm run db:seed`) |
| `S3_BUCKET` | prod | Bucket name. **If empty, images go to `./storage` on local disk (dev only).** |
| `S3_ENDPOINT` | non-AWS | e.g. `http://localhost:9000` or an R2 endpoint |
| `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | with S3 | Credentials |
| `S3_FORCE_PATH_STYLE` | MinIO/RustFS | `true` for path-style addressing |

**External services:** a PostgreSQL 14+ database (with the `pg_trgm` extension, which the migration enables) and any S3-compatible object store. Examples: AWS S3, Cloudflare R2, Backblaze B2, MinIO, RustFS. The bucket stays **private**.

## Roles and permissions

| | Admin | Reader (`USER`) |
|---|---|---|
| Browse folders, read topics, view images, search | ✅ | ✅ |
| Create, rename, move, reorder, delete folders and topics | ✅ | ❌ |
| Edit content, upload and delete images | ✅ | ❌ |
| Manage users | ✅ | ❌ |

Permissions are enforced **on the server**:

- Every server action and write API route calls `requireAdmin()` ([src/lib/authz.ts](src/lib/authz.ts)) before doing anything.
- `requireAdmin()` reads the role **from the database**, not from the session token. Demoting or deleting a user takes effect on their very next request.
- The proxy ([src/proxy.ts](src/proxy.ts)) also redirects anonymous visitors to `/login` and keeps non-admins out of `/admin`. The UI hides admin controls from readers, but that is convenience, not security.

## Architecture notes

- **Folders** use an adjacency list (`parentId`), which allows unlimited depth. Breadcrumbs come from a recursive CTE. A move runs in a **serializable** transaction that rejects cycles; a DB `CHECK` constraint also prevents a folder from being its own parent. Deletes cascade through foreign keys. The image objects of deleted topics are then removed from storage.
- **Topics** store TipTap JSON plus a derived `plainText` column, used for search, snippets and word counts.
- **Auto-save** ([src/hooks/use-topic-autosave.ts](src/hooks/use-topic-autosave.ts)):
  - 1 s debounce; requests are serialized and no-op saves are skipped.
  - "Saved" appears only after the DB write is confirmed.
  - Failures are retried with exponential backoff, plus a manual **Retry** button.
  - Every topic has a `version`. A save that started from an outdated version gets a **conflict** (*Load latest* / *Keep mine*) instead of silently overwriting the other change.
  - Saving is paused while offline and resumes on reconnect.
  - Unsaved changes are flushed when you navigate inside the app, and the browser warns before closing the tab.
- **Rich text is sanitised on the server** ([src/lib/content.ts](src/lib/content.ts)). Every document is rebuilt from an allow-list of nodes, marks and attributes. Links must be http(s), mailto or relative. Images must point at `/api/images/<id>`. Depth and size are limited.
- **Images** are checked by magic bytes (the claimed type is not trusted). They are re-encoded to WebP with `sharp`, which strips EXIF/GPS data, limits the longest edge to 2400 px and neutralises polyglot files. Uploads are stored under random keys in private storage and served only to signed-in users through `/api/images/[id]`. SVG is refused.
- **Search** uses Postgres full-text search (a trigger-maintained `tsvector`; the title is weighted above body text) with prefix matching, plus `pg_trgm` substring matching for code-like queries. It covers folder names, titles, body text and code blocks. Results show the folder path with the matches highlighted.
- **PWA** ([public/sw.js](public/sw.js)):
  - Static assets are cache-first; images are cache-first, since image ids never change.
  - Pages are network-first, with a fallback to the cached copy and then to `/offline`.
  - Writes are **never** queued offline, and editing is disabled while offline, so offline edits can't silently overwrite server data.
  - Signing out clears the caches.
- **Security headers:** CSP (`frame-ancestors 'none'`, `object-src 'none'`, same-origin `img-src`/`connect-src`), `X-Frame-Options`, `nosniff` and `Referrer-Policy`.
- **Rate limiting** applies to login (per IP and per account), uploads and search. It is in-memory ([src/lib/rate-limit.ts](src/lib/rate-limit.ts)); replace the store with Redis if you run several instances.

## Testing

```bash
npm run typecheck && npm run lint
npm test                   # unit + integration tests (uses the learning_notes_test database)
npm run build && PORT=3100 npm start          # in a second terminal, then:
E2E_BASE_URL=http://localhost:3100 npm run test:e2e
```

- **Unit:** sanitiser (XSS payloads, link and image rules), image sniffing and re-encoding, rate limiter, tree helpers, validation, time formatting.
- **Integration** (real server actions against a real database): every write action is rejected for readers and anonymous users, and the DB stays unchanged. The role is taken from the DB, not the token. Also covered: unlimited nesting, cycle prevention, cascades, optimistic-concurrency conflicts (including two simultaneous saves), reordering, search with special characters, and user management.
- **HTTP end-to-end:** real logins. Readers call every write server action **directly over HTTP** and are forbidden. Also covered: uploads (including fake image types), security headers, login rate limiting, the manifest and service worker, and real 404s.
- **Browser end-to-end** (Playwright, headless Chromium): editor, syntax highlighting, copy button, auto-save, formatting persistence, search palette, read-only reader view, dark mode, mobile drawer, and drag-and-drop with undo. The run fails if anything is logged to the browser console.

> The integration tests refuse to run unless `DATABASE_URL` points at a database whose name ends in `_test`.
> On Windows, run `npm test` from PowerShell or cmd. Under Git Bash, vitest 5 can fail with `Cannot read properties of undefined (reading 'config')`.

## Production deployment

1. Provision PostgreSQL and an S3-compatible bucket (private).
2. Set the environment variables above, including `AUTH_TRUST_HOST=true` behind a proxy, and serve over **HTTPS** (required for service workers and secure cookies).
3. `npm ci && npm run db:migrate && npm run db:seed && npm run build && npm start`
4. Install the app: Chrome/Edge show an install button in the address bar. On Android use *Add to Home screen*; on iOS use Safari → Share → *Add to Home Screen*.

### Free deployment: Vercel + Supabase

Both services have free tiers that don't require a credit card.

1. **Supabase** ([supabase.com](https://supabase.com)): create a project and note the database password.
   - *Connect* → **Transaction pooler** URI (port 6543): this is `DATABASE_URL`. Add `?pgbouncer=true` to the end.
   - *Connect* → **Session pooler** URI (port 5432): this is `DIRECT_URL`, used only for migrations.
   - *Storage* → create a **private** bucket named `learning-notes`.
   - *Project Settings → Storage → S3 Connection*: copy the endpoint (`https://<ref>.supabase.co/storage/v1/s3`) and region, then create an access key pair.
2. Migrate and seed the production database from your machine:
   ```bash
   DATABASE_URL="<pooler url>" DIRECT_URL="<session url>" npx prisma migrate deploy
   DATABASE_URL="<session url>" ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run db:seed
   ```
3. **Vercel**: run `vercel login`, then `vercel link`. Add these environment variables:
   - `DATABASE_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`
   - `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE=true`

   Then run `vercel --prod`.

Notes on the free tiers:
- Vercel limits request bodies to 4.5 MB, so the browser shrinks larger photos before uploading. Animated GIFs must be under 4 MB.
- The in-memory rate limiter runs separately in each serverless instance, which makes it weaker.
- Supabase pauses free projects after 7 days without activity. Resume the project from its dashboard.

## Keyboard shortcuts

`Ctrl/⌘ K` or `/` search · `↑ ↓ Enter` navigate results · `Ctrl/⌘ S` save now · `?` show all shortcuts. Drag folders in the sidebar by **pressing and holding** a row. Every move shows an **Undo** button.
