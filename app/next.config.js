/** @type {import('next').NextConfig} */

// Security headers the Express server used to add with helmet.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  { key: 'X-Download-Options', value: 'noopen' },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
];

const nextConfig = {
  reactStrictMode: true,
  // The API (src/server) runs inside Next.js. These packages are loaded from node_modules at
  // runtime instead of being bundled: pdfkit reads its font files from disk, and the others are
  // large Node-only libraries.
  serverExternalPackages: ['mongoose', 'pdfkit', 'archiver', 'xlsx', 'multer', 'nodemailer', 'bcryptjs', 'jsonwebtoken'],
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

module.exports = nextConfig;
