require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

if (!process.env.JWT_SECRET) {
  console.warn('[AI Studio] JWT_SECRET not configured — using development fallback secret');
  process.env.JWT_SECRET = 'ai-studio-dev-jwt-secret-change-in-production';
}

const authRoutes = require('./routes/auth');
const websiteRoutes = require('./routes/websites');
const formRoutes = require('./routes/forms');
const submissionRoutes = require('./routes/submissions');
const dashboardRoutes = require('./routes/dashboard');
const publicSubmitRoutes = require('./routes/publicSubmit');
const developerApiRoutes = require('./routes/developerApi');
const apiKeyRoutes = require('./routes/apiKeys');
const webhookRoutes = require('./routes/webhooks');
const { errorHandler, notFound } = require('./middleware/errorHandler');

const app = express();
app.set('trust proxy', 1);
app.set('etag', false);

function normalizeOrigin(value) {
  return String(value || '').trim().replace(/\/+$/, '').toLowerCase();
}

const defaultFrontendOrigins = [
  'https://mainhandles.pages.dev',
  'https://daviddchucks-hash.github.io',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
];
const configuredOrigins = (process.env.FRONTEND_ORIGIN || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean);
const allowedOrigins = [...new Set([...defaultFrontendOrigins.map(normalizeOrigin), ...configuredOrigins])];

function isAllowedOrigin(origin, req) {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (allowedOrigins.includes(normalized)) return true;
  // Allow Cloudflare Pages preview deployments for mainhandles
  if (/^https:\/\/[a-z0-9-]+\.mainhandles\.pages\.dev$/i.test(normalized)) return true;

  const host = req.headers.host;
  if (host) {
    const lowerHost = String(host).toLowerCase();
    if (normalized === `http://${lowerHost}` || normalized === `https://${lowerHost}`) {
      return true;
    }
  }
  return false;
}

// Authenticated dashboard API: locked down to known frontend origins + same-origin.
const dashboardCors = cors((req, callback) => {
  const origin = req.header('Origin');
  if (isAllowedOrigin(origin, req)) {
    return callback(null, {
      origin: true,
      credentials: false,
      methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type']
    });
  }
  const err = new Error('Not allowed by CORS');
  err.status = 403;
  return callback(err);
});

// Public submission API + integration script: must work from ANY customer website.
const openCors = cors({ origin: true });

app.use(express.json({ limit: '256kb' }));

// Prevent stale caching of API responses in browsers or intermediate proxies
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});

app.get('/health', (req, res) => res.json({ status: 'ok', time: Date.now() }));
app.get('/api', (req, res) => res.json({ name: 'Handles API', status: 'ok' }));

// Public, unauthenticated routes (used by the embed script on customer sites)
app.use('/api/public', openCors, publicSubmitRoutes);
app.use('/api/v1', developerApiRoutes);

// The integration script customers embed with <script src=".../forms.js">
app.get('/forms.js', openCors, (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.sendFile(path.join(__dirname, 'public', 'forms.js'));
});

// Authenticated dashboard routes (used by the Handles frontend)
app.use('/api/auth', dashboardCors, authRoutes);
app.use('/api/websites', dashboardCors, websiteRoutes);
app.use('/api/forms', dashboardCors, formRoutes);
app.use('/api/submissions', dashboardCors, submissionRoutes);
app.use('/api/dashboard', dashboardCors, dashboardRoutes);
app.use('/api/api-keys', dashboardCors, apiKeyRoutes);
app.use('/api/webhooks', dashboardCors, webhookRoutes);

// Serve static frontend only when running alongside the repo root (e.g. AI Studio),
// while keeping Render backend-only root deploys returning JSON at /.
const frontendDir = path.join(__dirname, '..');
const hasStaticFrontend = fs.existsSync(path.join(frontendDir, 'index.html'));
if (hasStaticFrontend) {
  const notFoundPage = path.join(frontendDir, '404.html');
  app.use((req, res, next) => {
    const reqPath = req.path.toLowerCase();
    if (
      reqPath.startsWith('/handles-backend') ||
      reqPath === '/server.js' ||
      reqPath === '/package.json' ||
      reqPath === '/package-lock.json' ||
      reqPath === '/readme.md'
    ) {
      if (fs.existsSync(notFoundPage)) return res.status(404).sendFile(notFoundPage);
      return res.status(404).json({ error: 'Not found' });
    }
    next();
  });
  app.use(express.static(frontendDir, { index: 'index.html', extensions: ['html'], dotfiles: 'ignore' }));

  app.use('/api', notFound);
  app.use((req, res) => {
    if (fs.existsSync(notFoundPage)) return res.status(404).sendFile(notFoundPage);
    res.status(404).json({ error: 'Not found' });
  });
} else {
  app.get('/', (req, res) => {
    res.json({ name: 'Handles API', status: 'ok' });
  });
  app.use(notFound);
}

app.use(errorHandler);

const PORT = (process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT)
  ? 3000
  : (Number(process.env.PORT) || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Handles API listening on http://0.0.0.0:${PORT}`);
});