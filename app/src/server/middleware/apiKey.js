// Machine-to-machine access for the intake API: the caller sends one of the keys in INTAKE_API_KEY
// (comma-separated, so a key can be rotated without downtime) in the x-api-key header.
const crypto = require('crypto');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

const requireApiKey = (req, res, next) => {
  const keys = (process.env.INTAKE_API_KEY || '').split(',').map((key) => key.trim()).filter(Boolean);
  if (!keys.length) {
    return res.status(503).json({ success: false, message: 'Intake API is not configured on this server.' });
  }
  const sent = req.headers['x-api-key'];
  if (!sent) return res.status(401).json({ success: false, message: 'Missing x-api-key header.' });
  // Compare hashes in constant time so the key cannot be guessed from response timing.
  const ok = keys.some((key) => crypto.timingSafeEqual(digest(sent), digest(key)));
  if (!ok) return res.status(401).json({ success: false, message: 'Invalid API key.' });
  return next();
};

module.exports = { requireApiKey };
