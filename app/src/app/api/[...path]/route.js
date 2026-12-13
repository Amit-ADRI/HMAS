// Every /api/... request (the AO BSSS API) is served here by src/server/http/app.js.
import { handle } from '@/server/http/app';

// The API talks to MongoDB, reads uploaded files and streams PDFs, so it needs the Node.js
// runtime and must never be cached or pre-rendered.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
