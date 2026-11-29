# Game Session Dashboard

A React/Next.js dashboard for browsing game sessions, viewing player photos and
scores, and watching game videos where available. A separate Express API reads
session data from PostgreSQL and demonstrates live updates over WebSockets.

## Getting Started

### Prerequisites

- Node.js 22 LTS and npm.
- Docker with Docker Compose (for example, Docker Desktop).
- Ports 3000 (frontend), 3001 (API/WebSocket), and 5432 (PostgreSQL) available.

From the project root, install dependencies:

```bash
npm install
```

### Local PostgreSQL

Start Docker Desktop (or another Docker engine), then run from the project root:

```bash
npm run db:setup
npm run db:up
npm run db:status
```

The TypeScript setup script creates a git-ignored `.env` with a randomly
generated password and a server-only `DATABASE_URL`, using owner-only file
permissions. It never prints credentials and refuses to overwrite an existing
`.env`. If you already have one, add `POSTGRES_PASSWORD` and a matching
`DATABASE_URL` using `postgresql://app:<URL-encoded-password>@localhost:5432/app`.
Never prefix the connection variable with `NEXT_PUBLIC_`.

PostgreSQL 17 listens only on `127.0.0.1:5432`, with database `app` and user
`app`. Port 5432 must be available. Wait for `db:status` to show `healthy`
before connecting.

- `npm run db:shell` opens a SQL console.
- `npm run db:logs` follows database logs.
- `npm run db:down` stops the service without deleting database data.

Data is stored in the `postgres_data` Docker volume and survives container
recreation. Deleting this volume erases the database. Changing
`POSTGRES_PASSWORD` after the volume is initialized does not change the
existing database role's password.

### Database schema and API

Once PostgreSQL is healthy, run:

```bash
npm run db:migrate
npm run db:seed
```

Migrations in `db/migrations` run transactionally and are tracked in
`schema_migrations`. Re-running `db:migrate` skips applied files; add a new
numbered SQL file instead of editing an applied migration. Concurrent migration
runs are serialized using a transaction-scoped advisory lock.

`db:seed` is optional and inserts demo sessions `abc-123` and `abc-124`, players,
and scores without overwriting existing records. It is safe to repeat.
Tables separate session metadata, player profiles, and each player's score per
session. The initial summaries are calculated from the seeded scores:
`abc-123` has two players averaging 7.5; `abc-124` has three averaging 10.

The Express API runs on port 3001, independently of Next.js:

- `GET /health` checks database connectivity; returns 503 if unavailable.
- `GET /match-summaries` calculates player counts and average scores.
- `GET /sessions/:id` loads the requested session, or returns 404.

Server-side database code loads `.env*` through `@next/env` and uses a
bounded `pg` connection pool. Keep database imports out of client components.
Database errors return generic responses without exposing SQL or credentials.

The WebSocket endpoint remains a per-connection demo: it loads the requested
session from PostgreSQL, then simulates changes **in memory only**. These
changes are neither persisted nor shared between viewers.

There are no gameplay write HTTP endpoints, due to time constraints. However,
if I had been able to add them I would have made the UI automatically accept
and update scores once the textbox (or similar) lost focus. I'd have either
handled this via the Express API, or (if I was feeling brave) implement this
functionality via the Websocket API.

The session page's existing Next.js cache can also retain
an earlier snapshot; frontend cache invalidation is not part of this integration.

Run database integration tests against a running, migrated local database:

```bash
npm run test:db
```

Tests create unique fixtures inside a transaction and roll them back, preserving
existing records. Use a development database, not production. This Docker
configuration is for local development only.

### Run the application

Keep two terminals open in the project root. Start the API first.

Terminal 1 — Express API and WebSocket server:

```bash
npm run api
```

Terminal 2 — Next.js frontend:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and select a match to view its
players and simulated score updates. The demo seeds are needed to see example
matches in a fresh database.

The API accepts a `PORT` override, but frontend HTTP and WebSocket URLs currently
point to `localhost:3001`; update those URLs if changing the port or deploying.

### Checks

```bash
npm run lint
npx tsc --noEmit
npm run test:db
```

The database tests require PostgreSQL and applied migrations, as described above.

## Design decisions and production considerations

### Frontend performance optimisation

Match history and initial session data are fetched in Server Components, keeping
database credentials and initial fetching logic out of the browser.

The live session view is a Client Component because it needs state and a WebSocket.

Session fetching uses `use cache` to reuse results, but without explicit
invalidation it can serve stale data. A production version would define freshness
rules for active versus completed matches and invalidate cached data after writes.

WebSockets avoid repeated polling, although the demo sends a full snapshot every
two seconds rather than incremental changes. I would measure Core Web Vitals,
bundle size, and React render costs before adding further optimisations.

### Efficient handling of images/video

Player photos use `next/image` with explicit dimensions to reserve layout space
and use its default optimisation and lazy-loading behaviour.

Game video is embedded from a video provider rather than streamed through the API; a missing
URL displays a fallback message instead of an empty iframe. The iframe currently
loads eagerly and has fixed dimensions. I would add lazy loading or a
click-to-load poster and responsive sizing, and use a CDN for production media.

### What I would do differently at scale

Paginate match history, examine query plans and indexes, and consider maintained
summary aggregates if calculating them on every request becomes expensive.

Size database pools across all API instances, not just per process.

Replace per-viewer simulation timers with an authoritative game service that persists
updates and publishes session-scoped events through shared messaging
infrastructure.

Send incremental updates, handle slow consumers, and add reconnection with backoff and snapshot resynchronisation.

Add metrics, structured logs, tracing, and tested database backups. 

Deploy the frontend, long-lived Express/WebSocket service, and managed PostgreSQL separately as appropriate;
deploying only Next.js does not deploy this backend.

### Security concerns in this solution

SQL lookups use parameters; credentials are git-ignored and server-only, database
errors are generic, and Docker exposes PostgreSQL only on loopback. These are
baseline protections, not production hardening.

The API and WebSocket have no authentication, session-level authorisation, origin checks, or rate limiting.

WebSocket validation checks the initial session ID, but there is no comprehensive
runtime schema validation. Stored video URLs are not restricted to trusted hosts.

Local HTTP/WS traffic is unencrypted, and the Docker-created database role is
privileged. The WebSocket payload limit alone does not prevent resource abuse.

### How I would address these in production

Use HTTPS/WSS, authenticate HTTP requests and WebSocket upgrades, and authorise
access to each session.

Check WebSocket origins against an allowlist, validate payloads and IDs with runtime schemas, and limit connection counts and message rates.

Allow only approved HTTPS video embed hosts and apply a Content Security
Policy including `frame-src`.

If cookie-authenticated writes are introduced, add CSRF protection. 

Store and rotate credentials through a secret manager, use a least-privilege runtime database role separate from migrations, and keep the database private with encrypted connections.

Add dependency scanning and security monitoring without logging secrets.

## Exercise scope and limitations

Session reads are database-backed, but score changes are simulated and not
persisted. The API uses `GET /match-summaries` for the overview rather than
`GET /sessions`; the example `POST /sessions` and `PATCH /sessions/:id` routes
from the brief are not implemented. There is no manual score-editing workflow.
Those writes would need validation, authorisation, transactions, and real-time
notification before this could act as a shared game-management system.