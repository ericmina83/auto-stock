# auto-stock

Monorepo (pnpm + turbo) with:

- `apps/backend` — NestJS API (Prisma + Postgres)
- `apps/frontend` — Vite + React frontend
- `packages/shared` — shared types/utilities

## Prerequisites

- Node.js + pnpm (`packageManager: pnpm@9.15.4`)
- Docker (this project uses [colima](https://github.com/abiosoft/colima) as the local Docker runtime on macOS)

## 1. Start Docker / Postgres

If you're on macOS using colima, make sure the colima VM is running first:

```bash
colima start
```

Then start the Postgres container defined in [docker-compose.yml](docker-compose.yml):

```bash
docker compose up -d
```

This starts a `postgres:16-alpine` container exposed on `localhost:55432` (not the default 5432, to avoid clashing with any other local Postgres). Data persists in the `auto_stock_pgdata` volume.

Check it's running:

```bash
docker compose ps
```

Stop it with:

```bash
docker compose down
```

## 2. Configure environment variables

Copy the example env file and fill in any optional values (LINE/SMTP notifications, etc.):

```bash
cp .env.example .env
```

`DATABASE_URL` already points at the docker-compose Postgres instance by default.

## 3. Install dependencies

```bash
pnpm install
```

## 4. Run database migrations

```bash
pnpm --filter @auto-stock/backend prisma:migrate
```

## 5. Run the apps

```bash
pnpm dev      # runs all apps via turbo
```

Or individually:

```bash
pnpm --filter @auto-stock/backend dev
pnpm --filter @auto-stock/frontend dev
```

## Other commands

```bash
pnpm build   # build all apps
pnpm lint    # lint all apps
pnpm test    # test all apps
```
