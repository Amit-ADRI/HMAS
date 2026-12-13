const path = require('path');

// Folder that contains the uploads/ directory. Stored file keys look like 'uploads/evidence/...',
// relative to this folder. Docker sets UPLOAD_BASE_DIR=/ (uploads mounted at /uploads); locally the
// app runs from app/, so the default is the repository root, where uploads/ already lives.
// On Vercel (serverless) only the temp folder is writable, and it is NOT kept between requests.
const BASE_DIR = process.env.UPLOAD_BASE_DIR
  ? path.resolve(process.env.UPLOAD_BASE_DIR)
  : process.env.VERCEL
    ? require('os').tmpdir()
    : path.resolve(process.cwd(), '..');
const UPLOADS_DIR = path.join(BASE_DIR, 'uploads');

module.exports = { BASE_DIR, UPLOADS_DIR };
