/**
 * The AO BSSS API, served by the Next.js route handler at src/app/api/[...path]/route.js.
 * Same URL layout as the former Express server: /api/health and /api/v1/<resource>/...
 */
const { ensureDB } = require('../config/db');
const errorHandler = require('../middleware/errorHandler');
const { createReq, ResAdapter } = require('./adapter');

const MOUNTS = [
  ['/api/v1/auth', require('../routes/authRoutes')],
  ['/api/v1/users', require('../routes/userRoutes')],
  ['/api/v1/hospitals', require('../routes/hospitalRoutes')],
  ['/api/v1/teams', require('../routes/teamRoutes')],
  ['/api/v1/audits', require('../routes/auditRoutes')],
  ['/api/v1/assignments', require('../routes/assignmentRoutes')],
  ['/api/v1/checklists', require('../routes/checklistRoutes')],
  ['/api/v1/reports', require('../routes/reportRoutes')],
  ['/api/v1/notifications', require('../routes/notificationRoutes')],
  ['/api/v1/settings', require('../routes/settingsRoutes')],
  ['/api/v1/imports', require('../routes/importRoutes')],
  ['/api/v1/dashboard', require('../routes/dashboardRoutes')],
  ['/api/v1/audit-logs', require('../routes/auditLogRoutes')],
  ['/api/v1/intake', require('../routes/intakeRoutes')],
];

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
});

const logLine = (method, pathname, status, started) => {
  console.log(`${method} ${pathname} ${status} ${(performance.now() - started).toFixed(1)} ms`);
};

const handle = async (request) => {
  const started = performance.now();
  const { pathname } = new URL(request.url);

  if (pathname === '/api/health') {
    return json(200, { status: 'ok', timestamp: new Date().toISOString() });
  }

  const mount = MOUNTS.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!mount) {
    logLine(request.method, pathname, 404, started);
    return json(404, { success: false, message: 'Not found.' });
  }

  const res = new ResAdapter();
  let req;
  (async () => {
    try {
      await ensureDB();
      req = await createReq(request, pathname);
      const handled = await mount[1].handle(req, res, pathname.slice(mount[0].length) || '/');
      if (!handled && !res.headersSent) res.status(404).json({ success: false, message: 'Not found.' });
    } catch (err) {
      if (res.headersSent) {
        console.error(`[api] ${request.method} ${pathname} failed after the response started: ${err.message}`);
        return;
      }
      try {
        errorHandler(err, req || { headers: {}, params: {}, query: {} }, res, () => {});
      } catch (handlerError) {
        console.error(`[api] error handler failed: ${handlerError.message}`);
        res.status(500).json({ success: false, message: 'Internal Server Error' });
      }
    }
  })();

  const response = await res.response;
  logLine(request.method, pathname, response.status, started);
  return response;
};

module.exports = { handle };
