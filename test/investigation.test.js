const test = require('node:test');
const assert = require('node:assert/strict');
const { sampleEvents } = require('../lib/sample-data');
const { ALLOWED_TOOLS, createSeedState, runInvestigation, scoreCase, validateAndNormalize } = require('../lib/investigation');
const { createToolGateway } = require('../lib/tool-gateway');
const { StateStore, validSavedState } = require('../lib/store');

test('normalizes the sample and removes its exact duplicate while retaining record references', () => {
  const result = validateAndNormalize(sampleEvents);
  assert.equal(result.events.length, 3);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.events[1].id, 'auth-evt-73015');
  assert.deepEqual(result.events[1].sourceReferences, ['idp://sign-ins/auth-evt-73015']);
  assert.equal(result.events[0].timestamp, new Date(result.events[0].timestamp).toISOString());
});

test('rejects malformed fields, a future time, and conflicting copies of the same event', () => {
  const missingPrincipal = structuredClone(sampleEvents.slice(0, 1));
  missingPrincipal[0].principal = ' ';
  assert.throws(() => validateAndNormalize(missingPrincipal), /principal/);

  const future = structuredClone(sampleEvents.slice(0, 1));
  future[0].timestamp = new Date(Date.now() + 60 * 60_000).toISOString();
  assert.throws(() => validateAndNormalize(future), /future/);

  const conflicting = structuredClone(sampleEvents.slice(0, 1));
  conflicting.push({ ...conflicting[0], sourceIp: '192.0.2.12' });
  assert.throws(() => validateAndNormalize(conflicting), /Conflicting records/);
});

test('prioritizes the multi-region pattern with an explainable rule score', () => {
  const { events } = validateAndNormalize(sampleEvents);
  const result = scoreCase(events);
  assert.equal(result.riskScore, 95);
  assert.equal(result.priority, 'Critical');
  assert.equal(result.durationMinutes, 65);
  assert.equal(result.confidence, 96);
  assert.match(result.scoringModel, /no trained ML model/i);
  assert.deepEqual(result.reasons.map((item) => item.points), [20, 25, 20, 10]);
});

test('role-based investigation uses scoped read-only allowlisted tools and audits its evidence', () => {
  const state = createSeedState();
  const gateway = createToolGateway(state);
  const investigation = runInvestigation(state, gateway);
  assert.equal(investigation.tasks.length, 4);
  assert.equal(investigation.tasks[0].evidenceRefs.length, 3);
  assert.match(investigation.tasks[2].finding, /synthetic fixture/i);
  assert.match(investigation.tasks[3].finding, /no response action was run/i);
  assert.deepEqual(gateway.list.map((tool) => tool.name), ['events.list', 'intel.search_sample', 'case.get']);
  assert.equal(state.audit.filter((entry) => entry.type === 'tool.read').length, 3);
  assert.equal(state.audit.filter((entry) => entry.type === 'agent.task.completed').length, 4);
  assert.throws(() => gateway.invoke('credential.rotate', { caseId: state.selectedCaseId }), /not allowlisted/);
  assert.equal(ALLOWED_TOOLS.some((tool) => /write|delete|rotate|contain/i.test(tool.name)), false);
});

test('clear and reload retain the historic audit trail and persisted demo state', (context) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberguard-test-'));
  context.after(() => fs.rmSync(tempDirectory, { recursive: true, force: true }));
  const filePath = path.join(tempDirectory, 'state.json');
  const store = new StateStore(filePath);
  assert.equal(validSavedState(store.state), true);
  const originalSeedEntry = store.state.audit[0].id;
  store.reset();
  assert.equal(store.state.loaded, false);
  assert.ok(store.state.audit.some((entry) => entry.id === originalSeedEntry));
  store.loadSample();
  assert.equal(store.state.loaded, true);
  const reopened = new StateStore(filePath);
  assert.equal(reopened.state.loaded, true);
  assert.ok(reopened.state.audit.some((entry) => entry.type === 'demo.cleared'));
  assert.ok(reopened.state.audit.some((entry) => entry.type === 'demo.loaded'));
});
