# AO BSSS: Audit Management System

AO BSSS plans, assigns and tracks hospital audits in Bihar. There are two kinds:
Beneficiary Live Audit and Hospital Audit.

It is a single **Next.js** application (web UI and REST API together) backed by **MongoDB**.

## Folder structure

```
HMAS/
├── app/                    The application (Next.js 16, React 19)
│   ├── src/app/            Pages: (auth) login, (admin) admin panel, (team) team-lead panel
│   │   └── api/[...path]/  Single API entry point → src/server
│   ├── src/components/     Shared UI components
│   ├── src/context/        React context (auth)
│   ├── src/hooks/          React hooks
│   ├── src/lib/            Client helpers (API client, formatting, constants)
│   ├── src/server/         Server code (API): routes, controllers, models, middleware, utils
│   │   └── http/           Small Express-style router/adapter that runs inside Next.js
│   ├── .env.example        Template for app/.env (copy and fill in)
│   └── Dockerfile
├── docker/
│   └── mongo-init.js       Runs once when the MongoDB container is first created
├── docs/
│   └── reference/          Source data (e.g. empanelled SEC officer list used for imports)
├── uploads/                Runtime files: evidence and import uploads (mounted into the container)
└── docker-compose.yml      MongoDB + mongo-express + the app
```

API routes live under `/api/v1/...` (e.g. `/api/v1/auth/login`, `/api/v1/audits`). The health check is at `/api/health`.

## Run with Docker (recommended)

```bash
cp app/.env.example app/.env     # then fill in JWT secrets, SMTP, etc.
docker compose up -d --build
```

| Service       | URL                       |
|---------------|---------------------------|
| App           | http://localhost:3000     |
| mongo-express | http://localhost:8081     |
| MongoDB       | localhost:27018           |

## Local development

```bash
docker compose up -d mongodb     # database only
cd app
npm install
npm run dev                      # http://localhost:3000
npm run lint
```

Seed an empty database: `node src/server/utils/seed.js` (from `app/`). It uses `MONGODB_URI` from `app/.env`.
