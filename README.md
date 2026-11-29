This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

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
npm run api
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

The Express API runs on port 3001 (override with `PORT`), independently of Next.js:

- `GET /health` checks database connectivity; returns 503 if unavailable.
- `GET /match-summaries` calculates player counts and average scores.
- `GET /sessions/:id` loads the requested session, or returns 404.

Server-side database code loads `.env*` through `@next/env` and uses a
bounded `pg` connection pool. Keep database imports out of client components.
Database errors return generic responses without exposing SQL or credentials.

The WebSocket endpoint remains a per-connection demo: it loads the requested
session from PostgreSQL, then simulates changes **in memory only**. These
changes are neither persisted nor shared between viewers. There are no gameplay
write endpoints yet. The session page's existing Next.js cache can also retain
an earlier snapshot; frontend cache invalidation is not part of this integration.

Run database integration tests against a running, migrated local database:

```bash
npm run test:db
```

Tests create unique fixtures inside a transaction and roll them back, preserving
existing records. Use a development database, not production. This Docker
configuration is for local development only.

### Next.js

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
