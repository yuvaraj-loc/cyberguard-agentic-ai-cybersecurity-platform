const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ALLOWED_KEYS = new Set(['HOST', 'PORT', 'DEMO_STATE_FILE', 'ENABLE_EXTERNAL_INTEGRATIONS']);

function loadDotEnv(file = path.join(ROOT, '.env'), target = process.env) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (!match || !ALLOWED_KEYS.has(match[1]) || Object.hasOwn(target, match[1])) continue;
    target[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

function readConfig(env = process.env) {
  const host = env.HOST || '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error('HOST must be a loopback address. CyberGuard demo must not be exposed to a network.');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');
  const relativeStateFile = env.DEMO_STATE_FILE || '.local/demo-state.json';
  if (path.isAbsolute(relativeStateFile)) throw new Error('DEMO_STATE_FILE must be a relative path inside the project.');
  const stateFile = path.resolve(ROOT, relativeStateFile);
  if (path.relative(ROOT, stateFile).startsWith('..')) throw new Error('DEMO_STATE_FILE must stay inside the project directory.');
  if ((env.ENABLE_EXTERNAL_INTEGRATIONS || 'false').toLowerCase() !== 'false') {
    throw new Error('External integrations are not implemented in this demo and must remain disabled.');
  }
  return { root: ROOT, host, port, stateFile };
}

module.exports = { ROOT, loadDotEnv, readConfig };
