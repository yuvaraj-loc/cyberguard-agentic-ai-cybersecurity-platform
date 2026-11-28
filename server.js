const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadDotEnv, readConfig } = require('./lib/env');
const { StateStore } = require('./lib/store');
const { appendAudit } = require('./lib/audit');
const { ALLOWED_TOOLS, runInvestigation } = require('./lib/investigation');
const { createToolGateway } = require('./lib/tool-gateway');

loadDotEnv();
const config = readConfig();
const sessions = new Map();
const SESSION_MAX_AGE_MS = 4 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/assets/app.css', ['assets/app.css', 'text/css; charset=utf-8']],
  ['/assets/app.js', ['assets/app.js', 'text/javascript; charset=utf-8']],
  ['/assets/mark.svg', ['assets/mark.svg', 'image/svg+xml']]
]);

function securityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  response.setHeader('Cache-Control', 'no-store');
}

function sendJson(response, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...extraHeaders });
  response.end(body);
}

function ensureSession(request, response) {
  const rawCookie = request.headers.cookie || '';
  const existing = rawCookie.split(';').map((item) => item.trim()).find((item) => item.startsWith('cg_session='));
  const token = existing ? existing.slice('cg_session='.length) : '';
  const session = sessions.get(token);
  if (session && session.expiresAt > Date.now()) {
    session.expiresAt = Date.now() + SESSION_MAX_AGE_MS;
    return { token, session };
  }
  if (token) sessions.delete(token);
  const newToken = crypto.randomBytes(32).toString('base64url');
  const newSession = { role: 'analyst', displayName: 'Demo analyst', createdAt: new Date().toISOString(), expiresAt: Date.now() + SESSION_MAX_AGE_MS };
  sessions.set(newToken, newSession);
  response.setHeader('Set-Cookie', `cg_session=${newToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_MAX_AGE_MS / 1000)}`);
  return { token: newToken, session: newSession };
}

function authenticatedSession(request) {
  const rawCookie = request.headers.cookie || '';
  const item = rawCookie.split(';').map((value) => value.trim()).find((value) => value.startsWith('cg_session='));
  if (!item) return null;
  const token = item.slice('cg_session='.length);
  const session = sessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function isLoopbackHostHeader(value) {
  if (!value || value.length > 255) return false;
  try {
    const hostname = new URL(`http://${value}`).hostname;
    return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(hostname);
  } catch { return false; }
}

function isSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin || request.headers['sec-fetch-site'] === 'cross-site') return false;
  try {
    const parsed = new URL(origin);
    const host = request.headers.host;
    return parsed.protocol === 'http:' && parsed.origin === `http://${host}`
      && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname)
      && isLoopbackHostHeader(host);
  } catch {
    return false;
  }
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let tooLarge = false;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
      }
      else if (!tooLarge) chunks.push(chunk);
    });
    request.on('end', () => {
      if (tooLarge) return reject(Object.assign(new Error('Request body exceeds the 16 KB limit.'), { status: 413 }));
      if (!chunks.length) return resolve({});
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!value || typeof value !== 'object' || Array.isArray(value)) return reject(Object.assign(new Error('Request JSON must be an object.'), { status: 400 }));
        resolve(value);
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });
    request.on('error', reject);
  });
}

function serveStatic(response, pathname) {
  const match = STATIC_FILES.get(pathname);
  if (!match) return false;
  const [relativePath, contentType] = match;
  const filename = path.join(__dirname, 'public', relativePath);
  try {
    const content = fs.readFileSync(filename);
    response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length });
    response.end(content);
  } catch {
    sendJson(response, 500, { error: 'A local app asset could not be loaded. Check the project files and restart the server.' });
  }
  return true;
}

async function route(request, response, store) {
  securityHeaders(response);
  if (!isLoopbackHostHeader(request.headers.host)) return sendJson(response, 421, { error: 'This local demo only serves loopback hostnames.' });
  const url = new URL(request.url, `http://${request.headers.host || '127.0.0.1'}`);
  const pathname = url.pathname;
  if (request.method === 'GET' && serveStatic(response, pathname)) return;

  if (pathname === '/api/session' && request.method === 'GET') {
    const { session } = ensureSession(request, response);
    return sendJson(response, 200, { identity: session.displayName, role: session.role, expiresAt: new Date(session.expiresAt).toISOString() });
  }

  const session = authenticatedSession(request);
  if (!session || session.role !== 'analyst') return sendJson(response, 401, { error: 'Your local analyst session expired. Refresh the page to start a new demo session.' });

  if (pathname.startsWith('/api/') && request.method !== 'GET' && request.method !== 'POST') {
    return sendJson(response, 405, { error: 'This API route does not allow that request method.' }, { Allow: 'GET, POST' });
  }
  if (request.method === 'GET' && pathname === '/api/state') {
    return sendJson(response, 200, { ...store.state, allowedTools: ALLOWED_TOOLS, analyst: { identity: session.displayName, role: session.role } });
  }
  if (request.method !== 'POST') return sendJson(response, 404, { error: 'Route not found.' });
  if (!pathname.startsWith('/api/')) return sendJson(response, 404, { error: 'Route not found.' });
  if (!isSameOrigin(request)) return sendJson(response, 403, { error: 'This local demo accepts changes from its own page only.' });
  if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    return sendJson(response, 415, { error: 'Send JSON using Content-Type: application/json.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    if (error.status === 413) return sendJson(response, 413, { error: error.message });
    if (response.destroyed) return;
    throw error;
  }

  if (pathname === '/api/demo/load') {
    store.loadSample(session.displayName);
    return sendJson(response, 200, { ok: true, message: 'Sample events reloaded.', state: store.state });
  }
  if (pathname === '/api/demo/reset') {
    store.reset(session.displayName);
    return sendJson(response, 200, { ok: true, message: 'Demo events cleared. The audit history was retained.', state: store.state });
  }
  if (pathname === '/api/investigate') {
    if (!store.state.loaded || !store.state.cases.length) return sendJson(response, 409, { error: 'Load the sample events before running an investigation.' });
    const tools = createToolGateway(store.state);
    const result = runInvestigation(store.state, tools, session.displayName);
    store.save();
    return sendJson(response, 200, { ok: true, investigation: result, state: store.state });
  }
  if (pathname === '/api/decision') {
    if (typeof body.recommendationId !== 'string' || body.recommendationId.length > 100) return sendJson(response, 400, { error: 'Select a valid recommendation.' });
    if (!['approve', 'reject', 'defer'].includes(body.decision)) return sendJson(response, 400, { error: 'Decision must be approve, reject, or defer.' });
    const currentCase = store.state.cases.find((item) => item.id === store.state.selectedCaseId);
    const recommendation = currentCase?.recommendations.find((item) => item.id === body.recommendationId);
    if (!currentCase || !recommendation) return sendJson(response, 404, { error: 'That recommendation is no longer available. Reload the demo data.' });
    const decidedAt = new Date().toISOString();
    recommendation.decision = body.decision;
    recommendation.decidedAt = decidedAt;
    currentCase.status = `Reviewed · ${body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : 'deferred'}`;
    const decisionLabel = body.decision[0].toUpperCase() + body.decision.slice(1);
    appendAudit(store.state, {
      at: decidedAt, type: 'analyst.decision', caseId: currentCase.id,
      evidenceRefs: currentCase.eventIds, actor: session.displayName,
      message: `${decisionLabel} “${recommendation.title}”. Decision recorded only; no external action was executed.`
    });
    store.save();
    return sendJson(response, 200, { ok: true, message: `${decisionLabel} decision recorded. No external action was executed.`, state: store.state });
  }
  return sendJson(response, 404, { error: 'Route not found.' });
}

function createServer(options = {}) {
  const store = options.store || new StateStore(config.stateFile);
  const app = http.createServer((request, response) => {
    route(request, response, store).catch((error) => {
      console.error(`[cyberguard] Request failed: ${error.message}`);
      if (!response.headersSent && !response.destroyed) sendJson(response, error.status || 500, {
        error: error.status ? error.message : 'The request could not be completed. Check the input and try again.'
      });
      else if (!response.destroyed) response.end();
    });
  });
  return app;
}

if (require.main === module) {
  try {
    const app = createServer();
    app.listen(config.port, config.host, () => {
      console.info(`[cyberguard] Local demo listening at http://${config.host}:${config.port}`);
      console.info('[cyberguard] Analyst decisions are audited; response actions and external integrations are disabled.');
    });
    app.on('error', (error) => {
      console.error(`[cyberguard] Could not start local server (${error.message}). Check whether port ${config.port} is already in use.`);
      process.exitCode = 1;
    });
  } catch (error) {
    console.error(`[cyberguard] Configuration error: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { createServer, isLoopbackHostHeader, isSameOrigin };
