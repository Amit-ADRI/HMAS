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

## Intake API (receive audits from another system)

Another system can send a hospital and the audit it wants. AMS creates one audit in **Not assigned** (PLANNED) status. It shows on the dashboard and in Audits with an **API** tag, and admins get a notification. An admin opens it, clicks **Assign Team**, and the normal flow continues.

Set `INTAKE_API_KEY` in `app/.env` (and in the Vercel project settings) and give that key to the sending system. If it is empty, the API is switched off.

```bash
curl -X POST https://<your-host>/api/v1/intake/audits \
  -H "Content-Type: application/json" \
  -H "x-api-key: <INTAKE_API_KEY>" \
  -d '{
    "hospital": {
      "facilityId": "BIH-PAT-H-0001",
      "facilityName": "City Care Hospital",
      "district": "Patna",
      "hospitalType": "Private",
      "address": "Boring Road, Patna",
      "pinCode": "800001",
      "totalBedStrength": 50,
      "nodalOfficerName": "Dr. A. Kumar",
      "nodalOfficerNumber": "9800000000"
    },
    "auditType": "Hospital Audit",
    "auditDate": "2027-01-20",
    "reason": "Claim pattern flagged",
    "instructions": "Check ICU records",
    "externalRef": "CASE-2027-0042"
  }'
```

| Field | Required | Notes |
|---|---|---|
| `hospital.facilityId` | one of the two | Matched first. |
| `hospital.facilityName` + `hospital.district` | one of the two | Matched next (case-insensitive). Required to add a hospital AMS doesn't have yet. |
| other `hospital.*` | no | `facilityType`, `hospitalType`, `address`, `pinCode`, `totalBedStrength`, `specialities`, `schemeCode`, `nodalOfficerName`, `nodalOfficerNumber`, `nodalOfficerEmail`, `riskCategory`, `latitude`, `longitude`. For a known hospital they only fill in empty fields; recorded details are never overwritten. |
| `auditType` | yes | `Beneficiary Live Audit` or `Hospital Audit`. |
| `auditDate` | yes | `YYYY-MM-DD`, today or later. Becomes the audit's target date. |
| `reason`, `instructions` | no | Prefilled on the audit. |
| `externalRef` | no, recommended | Your own case ID. Sending the same one again returns the existing audit (HTTP 200, `duplicate: true`) instead of creating a second, so retries are safe. |

Responses: `201` created (`audit.id`, `audit.auditNumber`, `hospitalCreated`), `200` duplicate, `400` invalid input (`errors` lists every problem) or inactive hospital, `401` missing or wrong key, `404` unknown facility ID without name and district, `409` hospital already has 2 audits this year, `503` API not configured.
