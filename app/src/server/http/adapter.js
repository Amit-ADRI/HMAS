/**
 * Turns a Web Request (Next.js route handler) into an Express-like `req`, and gives controllers an
 * Express-like `res` whose result becomes a Web Response.
 *
 * req: method, headers (lower-case object), query, params, body, cookies, ip, file (set by multer).
 *      For multipart uploads `req` is a readable stream of the body, so multer works unchanged.
 * res: status, json, send, end, setHeader/getHeader/removeHeader, cookie, clearCookie, sendFile,
 *      download, headersSent, destroy, and it is a writable stream so pdfkit / archiver can pipe to it.
 */
const fs = require('fs');
const path = require('path');
const { PassThrough, Readable } = require('stream');

const parseCookies = (header) => Object.fromEntries(
  String(header || '').split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const i = part.indexOf('=');
    const key = i < 0 ? part : part.slice(0, i);
    const value = i < 0 ? '' : part.slice(i + 1);
    try { return [key, decodeURIComponent(value)]; } catch { return [key, value]; }
  })
);

const serializeCookie = (name, value, opts = {}) => {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path || '/'}`);
  if (opts.maxAge !== undefined) {
    // Express takes maxAge in milliseconds.
    parts.push(`Max-Age=${Math.floor(opts.maxAge / 1000)}`);
    parts.push(`Expires=${new Date(Date.now() + opts.maxAge).toUTCString()}`);
  } else if (opts.expires) {
    parts.push(`Expires=${new Date(opts.expires).toUTCString()}`);
  }
  if (opts.domain) parts.push(`Domain=${opts.domain}`);
  if (opts.httpOnly) parts.push('HttpOnly');
  if (opts.secure) parts.push('Secure');
  if (opts.sameSite) {
    const s = opts.sameSite === true ? 'Strict' : String(opts.sameSite);
    parts.push(`SameSite=${s.charAt(0).toUpperCase()}${s.slice(1).toLowerCase()}`);
  }
  return parts.join('; ');
};

const MIME = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.csv': 'text/csv', '.txt': 'text/plain', '.json': 'application/json', '.zip': 'application/zip',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.mp4': 'video/mp4', '.mp3': 'audio/mpeg',
};

const contentDisposition = (filename) => {
  const ascii = String(filename).replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
};

class ResAdapter extends PassThrough {
  constructor() {
    super();
    this.statusCode = 200;
    this.locals = {};
    this._headers = new Map();
    this._cookies = [];
    this._committed = false;
    this._streaming = false;
    this.response = new Promise((resolve) => { this._resolve = resolve; });
    // pdfkit / archiver call source.pipe(res): from then on the body is a stream.
    this.on('pipe', () => this._commitStream());
  }

  get headersSent() { return this._committed; }

  status(code) { this.statusCode = code; return this; }
  setHeader(name, value) { this._headers.set(String(name).toLowerCase(), String(value)); return this; }
  set(name, value) { return this.setHeader(name, value); }
  header(name, value) { return this.setHeader(name, value); }
  getHeader(name) { return this._headers.get(String(name).toLowerCase()); }
  removeHeader(name) { this._headers.delete(String(name).toLowerCase()); }
  type(value) { return this.setHeader('content-type', value); }
  attachment(filename) { if (filename) this.setHeader('content-disposition', contentDisposition(filename)); return this; }

  cookie(name, value, opts) { this._cookies.push(serializeCookie(name, value, opts)); return this; }
  clearCookie(name, opts = {}) {
    this._cookies.push(serializeCookie(name, '', { ...opts, maxAge: undefined, expires: new Date(0) }));
    return this;
  }

  _buildHeaders() {
    const headers = new Headers();
    // Header values must be Latin-1; anything else would throw inside Headers.set.
    this._headers.forEach((value, key) => headers.set(key, String(value).replace(/[^\x00-\xff]/g, '_')));
    this._cookies.forEach((cookie) => headers.append('set-cookie', cookie));
    return headers;
  }

  _commit(body) {
    if (this._committed) return;
    const noBody = this.statusCode === 204 || this.statusCode === 304;
    let response;
    try {
      response = new Response(noBody ? null : body, { status: this.statusCode, headers: this._buildHeaders() });
    } catch (err) {
      // Never leave the request hanging: fall back to a plain 500.
      console.error('Response build failed:', err.message);
      response = new Response(JSON.stringify({ success: false, message: 'Internal server error.' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    this._committed = true;
    this._resolve(response);
    this.emit('committed');
  }

  _commitStream(stream = this) {
    if (this._committed) return;
    this._streaming = true;
    this._commit(Readable.toWeb(stream));
  }

  json(obj) {
    // Always JSON; an error after a download set its headers must not go out as a 'file'.
    this.setHeader('content-type', 'application/json; charset=utf-8');
    if (this.statusCode >= 400) this.removeHeader('content-disposition');
    this._commit(JSON.stringify(obj));
    return this;
  }

  send(body) {
    if (body === undefined || body === null) { this._commit(''); return this; }
    if (Buffer.isBuffer(body) || body instanceof Uint8Array) {
      if (!this.getHeader('content-type')) this.setHeader('content-type', 'application/octet-stream');
      this._commit(body);
      return this;
    }
    if (typeof body === 'object') return this.json(body);
    if (!this.getHeader('content-type')) this.setHeader('content-type', 'text/html; charset=utf-8');
    this._commit(String(body));
    return this;
  }

  write(chunk, ...rest) {
    if (!this._committed) this._commitStream();
    return super.write(chunk, ...rest);
  }

  end(chunk, ...rest) {
    if (this._streaming) return super.end(chunk, ...rest);
    if (!this._committed) this._commit(chunk === undefined || typeof chunk === 'function' ? '' : chunk);
    return this;
  }

  _sendFileStream(filePath, extraHeaders = {}) {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) throw new Error('not a file');
      if (!this.getHeader('content-type')) this.setHeader('content-type', MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
      this.setHeader('content-length', stat.size);
      Object.entries(extraHeaders).forEach(([k, v]) => this.setHeader(k, v));
      this._commitStream(fs.createReadStream(filePath));
    } catch {
      this.status(404).json({ success: false, message: 'File not found.' });
    }
  }

  sendFile(filePath) { this._sendFileStream(filePath); }
  download(filePath, filename) {
    this._sendFileStream(filePath, { 'content-disposition': contentDisposition(filename || path.basename(filePath)) });
  }

  destroy(err) {
    if (!this._committed) this.status(500).json({ success: false, message: 'Download failed.' });
    return super.destroy(err);
  }
}

const createReq = async (request, pathname) => {
  const url = new URL(request.url);
  const headers = {};
  request.headers.forEach((value, key) => { headers[key] = value; });
  const contentType = headers['content-type'] || '';
  const isMultipart = contentType.startsWith('multipart/form-data');

  // Multipart bodies stay a stream for multer; everything else is read and parsed here.
  const req = isMultipart && request.body ? Readable.fromWeb(request.body) : new Readable({ read() { this.push(null); } });
  req.method = request.method;
  req.headers = headers;
  req.url = pathname + url.search;
  req.originalUrl = req.url;
  req.path = pathname;
  req.params = {};
  req.cookies = parseCookies(headers.cookie);
  req.ip = (headers['x-forwarded-for'] || '').split(',')[0].trim() || headers['x-real-ip'] || '';
  req.get = (name) => headers[String(name).toLowerCase()];

  // Query: plain strings (repeated keys joined with commas, see below).
  req.query = {};
  url.searchParams.forEach((value, key) => {
    // Repeated keys (?status=A&status=B) join as "A,B": every controller parses comma lists,
    // and an array here crashed them (.split / .trim on an array).
    if (key in req.query) req.query[key] = `${req.query[key]},${value}`;
    else req.query[key] = value;
  });

  req.body = {};
  if (!isMultipart && !['GET', 'HEAD'].includes(request.method)) {
    const text = await request.text();
    if (text) {
      if (contentType.includes('application/json')) {
        try { req.body = JSON.parse(text); } catch {
          const err = new Error('Request body is not valid JSON.');
          err.statusCode = 400;
          throw err;
        }
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        req.body = Object.fromEntries(new URLSearchParams(text));
      }
    }
  }
  return req;
};

module.exports = { createReq, ResAdapter };
