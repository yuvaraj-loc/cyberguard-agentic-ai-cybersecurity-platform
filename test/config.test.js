const test = require('node:test');
const assert = require('node:assert/strict');
const { readConfig } = require('../lib/env');

test('configuration stays on loopback and rejects unimplemented external integrations', () => {
  assert.equal(readConfig({}).host, '127.0.0.1');
  assert.throws(() => readConfig({ HOST: '0.0.0.0' }), /loopback/);
  assert.throws(() => readConfig({ ENABLE_EXTERNAL_INTEGRATIONS: 'true' }), /not implemented/);
  assert.throws(() => readConfig({ DEMO_STATE_FILE: '../outside.json' }), /inside the project/);
  assert.throws(() => readConfig({ PORT: 'not-a-port' }), /PORT/);
});
