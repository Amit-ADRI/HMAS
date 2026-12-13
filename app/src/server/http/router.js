/**
 * Minimal Express-compatible router used inside the Next.js route handler.
 *
 * The route files keep their Express shape (router.get('/:id', protect, authorize('ADMIN'), handler))
 * so controllers and middleware run unchanged. Supported:
 *  - get/post/put/patch/delete(path, ...handlers): exact path match with :params
 *  - use([path], ...handlers): middleware for every request whose path starts with `path`
 *  - handlers are (req, res, next) and may be async; next(err) jumps to the error handler
 * Layers run in registration order, like Express, so static paths must stay above '/:id'.
 */

const compile = (path, prefix) => {
  const parts = path.split('/').filter(Boolean);
  return (pathname) => {
    const segs = pathname.split('/').filter(Boolean);
    if (prefix ? segs.length < parts.length : segs.length !== parts.length) return null;
    const params = {};
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.startsWith(':')) params[part.slice(1)] = decodeURIComponent(segs[i]);
      else if (part !== segs[i]) return null;
    }
    return params;
  };
};

// Runs one handler and resolves with 'next' when it calls next(), or 'done' once the response is sent.
// Middleware such as multer call next() asynchronously after returning, so the handler's own
// return value cannot tell us when it has finished.
const runHandler = (fn, req, res) => new Promise((resolve, reject) => {
  let settled = false;
  const finish = (fnResult) => { if (!settled) { settled = true; fnResult(); } };
  const onCommit = () => finish(() => resolve('done'));
  res.once('committed', onCommit);
  const next = (err) => {
    res.off('committed', onCommit);
    finish(() => (err && err !== 'route' ? reject(err) : resolve('next')));
  };
  try {
    const result = fn(req, res, next);
    if (result && typeof result.then === 'function') {
      result.then(() => { if (res.headersSent) onCommit(); }, (err) => { res.off('committed', onCommit); finish(() => reject(err)); });
    } else if (res.headersSent) {
      onCommit();
    }
  } catch (err) {
    res.off('committed', onCommit);
    finish(() => reject(err));
  }
});

const createRouter = () => {
  const stack = [];
  const router = {};
  const add = (method) => (path, ...handlers) => {
    stack.push({ method, match: compile(path, method === 'USE'), handlers: handlers.flat() });
    return router;
  };
  ['get', 'post', 'put', 'patch', 'delete'].forEach((m) => { router[m] = add(m.toUpperCase()); });
  router.use = (...args) => (typeof args[0] === 'string' ? add('USE')(...args) : add('USE')('/', ...args));

  // Returns true when a route handled the request, false when no route matched.
  router.handle = async (req, res, pathname) => {
    let matchedRoute = false;
    for (const layer of stack) {
      if (layer.method !== 'USE' && layer.method !== req.method) continue;
      const params = layer.match(pathname);
      if (!params) continue;
      if (layer.method !== 'USE') matchedRoute = true;
      req.params = { ...req.params, ...params };
      for (const fn of layer.handlers) {
        const outcome = await runHandler(fn, req, res);
        if (outcome === 'done') return true;
      }
      if (matchedRoute) {
        // A route ran all its handlers without responding: same as Express hanging; treat as handled.
        if (res.headersSent) return true;
      }
    }
    return matchedRoute && res.headersSent;
  };
  return router;
};

module.exports = createRouter;
module.exports.Router = createRouter;
