const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { Readable, Writable } = require('node:stream');
const { createServer, isLoopbackHostHeader } = require('../server');
const { StateStore } = require('../lib/store');

test('HTTP demo flow loads sample data, investigates, records an analyst decision, and blocks cross-origin writes', async (context) => {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberguard-http-test-'));
  context.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));
  const store = new StateStore(path.join(tempDirectory, 'state.json'));
  const app = createServer({ store });

  async function dispatch(method, url, { cookie, origin, body, host = '127.0.0.1:3000' } = {}) {
    const rawBody = body === undefined ? '' : JSON.stringify(body);
    const request = Readable.from(rawBody ? [Buffer.from(rawBody)] : []);
    request.method = method;
    request.url = url;
    request.headers = { host };
    if (cookie) request.headers.cookie = cookie;
    if (origin) request.headers.origin = origin;
    if (body !== undefined) request.headers['content-type'] = 'application/json';

    const chunks = [];
    const response = new Writable({ write(chunk, encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); } });
    response.statusCode = 200;
    response.headers = {};
    response.headersSent = false;
    response.setHeader = (name, value) => { response.headers[name.toLowerCase()] = value; };
    response.writeHead = (status, headers = {}) => {
      response.statusCode = status;
      for (const [name, value] of Object.entries(headers)) response.headers[name.toLowerCase()] = value;
      response.headersSent = true;
      return response;
    };

    const finished = once(response, 'finish');
    app.emit('request', request, response);
    await finished;
    const text = Buffer.concat(chunks).toString('utf8');
    const value = response.headers['content-type']?.startsWith('application/json') ? JSON.parse(text) : text;
    return { status: response.statusCode, headers: response.headers, value };
  }

  const base = 'http://127.0.0.1:3000';
  const sessionResponse = await dispatch('GET', '/api/session');
  assert.equal(sessionResponse.status, 200);
  assert.match(sessionResponse.headers['set-cookie'], /HttpOnly/);
  const cookie = sessionResponse.headers['set-cookie'].split(';')[0];
  const initial = (await dispatch('GET', '/api/state', { cookie })).value;
  assert.equal(initial.events.length, 3);

  const asset = await dispatch('GET', '/');
  assert.equal(asset.status, 200);
  assert.match(asset.headers['content-security-policy'], /frame-ancestors 'none'/);
  const scriptAsset = await dispatch('GET', '/assets/app.js');
  assert.equal(scriptAsset.status, 200);
  assert.match(scriptAsset.value, /const escapeHTML/);
  assert.match(scriptAsset.value, /const escapeHtml = escapeHTML/);
  const styleAsset = await dispatch('GET', '/assets/app.css');
  assert.equal(styleAsset.status, 200);
  assert.match(styleAsset.value, /max-width:760px/);

  const post = (url, body, origin = base) => dispatch('POST', url, { cookie, origin, body });
  const loadedResponse = await post('/api/demo/load', {});
  assert.equal(loadedResponse.status, 200);
  assert.equal(loadedResponse.value.state.events.length, 3);
  assert.equal(loadedResponse.value.state.duplicateCount, 1);

  const investigationResponse = await post('/api/investigate', {});
  const investigation = investigationResponse.value;
  assert.equal(investigationResponse.status, 200);
  assert.equal(investigation.state.cases[0].riskScore, 95);
  assert.equal(investigation.investigation.tasks.length, 4);

  const decisionResponse = await post('/api/decision', { recommendationId: 'rec-review-sessions', decision: 'approve' });
  const decision = decisionResponse.value;
  assert.equal(decisionResponse.status, 200);
  assert.equal(decision.state.cases[0].status, 'Reviewed · approved');
  const auditEntry = decision.state.audit.find((entry) => entry.type === 'analyst.decision');
  assert.match(auditEntry.message, /no external action was executed/i);
  assert.deepEqual(auditEntry.evidenceRefs, ['auth-evt-73014', 'auth-evt-73015', 'auth-evt-73016']);

  const blocked = await post('/api/demo/reset', {}, 'http://attacker.example');
  assert.equal(blocked.status, 403);
  assert.equal(store.state.cases[0].status, 'Reviewed · approved');
  assert.equal(isLoopbackHostHeader('demo.attacker.example'), false);
  const badHost = await dispatch('GET', '/api/state', { cookie, host: 'demo.attacker.example' });
  assert.equal(badHost.status, 421);
});
