const { SAMPLE_CASE_ID, sampleEvents, sampleIntelligence, recommendations } = require('./sample-data');
const { appendAudit } = require('./audit');

const COUNTRIES = new Set(['US', 'DE', 'SG', 'IN', 'GB', 'FR', 'JP', 'AU', 'CA', 'BR', 'NL', 'IE']);
const TYPES = new Set(['authentication.success']);
const ALLOWED_TOOLS = Object.freeze([
  Object.freeze({ name: 'events.list', description: 'Read normalized events linked to the current case.', enabled: true }),
  Object.freeze({ name: 'intel.search_sample', description: 'Search the bundled, synthetic intelligence fixtures.', enabled: true }),
  Object.freeze({ name: 'case.get', description: 'Read the current case score and recommendation state.', enabled: true })
]);

function validateAndNormalize(rawRecords) {
  if (!Array.isArray(rawRecords) || rawRecords.length === 0 || rawRecords.length > 500) {
    throw new Error('Events must be a non-empty list of at most 500 records.');
  }
  const unique = new Map();
  let duplicateCount = 0;
  for (const record of rawRecords) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Each event must be an object.');
    const required = ['id', 'type', 'timestamp', 'source', 'sourceRef', 'principal', 'sourceIp', 'city', 'country', 'outcome', 'authMethod'];
    for (const key of required) {
      if (typeof record[key] !== 'string' || record[key].trim().length === 0 || record[key].length > 300) {
        throw new Error(`Event field “${key}” must be a non-empty string of at most 300 characters.`);
      }
    }
    if (!/^auth-evt-[a-z0-9-]+$/i.test(record.id)) throw new Error('Event ID has an unsupported format.');
    if (!TYPES.has(record.type)) throw new Error(`Unsupported event type: ${record.type}.`);
    if (record.outcome !== 'success') throw new Error('The demo accepts successful authentication events only.');
    if (!COUNTRIES.has(record.country)) throw new Error('Country must be a two-letter country code from the demo allowlist.');
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(record.sourceIp) || record.sourceIp.split('.').some((part) => Number(part) > 255)) {
      throw new Error('Event source IP must be a valid IPv4 address.');
    }
    if (!/^[a-z][a-z0-9+.-]*:\/\/[a-z0-9./_-]+$/i.test(record.sourceRef)) throw new Error('Event source reference has an unsupported format.');
    const epoch = Date.parse(record.timestamp);
    const isoUtc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
    if (!Number.isFinite(epoch) || !isoUtc.test(record.timestamp) || new Date(epoch).toISOString().slice(0, 19) !== record.timestamp.slice(0, 19)) {
      throw new Error(`Event timestamp must be a valid ISO 8601 UTC timestamp: ${record.id}.`);
    }
    if (epoch > Date.now() + 5 * 60_000) throw new Error(`Event timestamp is in the future: ${record.id}.`);
    const normalized = {
      id: record.id,
      type: record.type,
      timestamp: new Date(epoch).toISOString(),
      source: record.source.trim(),
      sourceRef: record.sourceRef.trim(),
      principal: record.principal.trim(),
      sourceIp: record.sourceIp.trim(),
      city: record.city.trim(),
      country: record.country.trim().toUpperCase(),
      outcome: record.outcome.trim().toLowerCase(),
      authMethod: record.authMethod.trim(),
      sourceNote: typeof record.sourceNote === 'string' ? record.sourceNote.slice(0, 1000) : '',
      sourceReferences: [record.sourceRef.trim()]
    };
    const prior = unique.get(record.id);
    if (prior) {
      const same = ['type', 'timestamp', 'source', 'sourceRef', 'principal', 'sourceIp', 'city', 'country', 'outcome', 'authMethod', 'sourceNote'].every((key) => prior[key] === normalized[key]);
      if (!same) throw new Error(`Conflicting records share event ID ${record.id}.`);
      duplicateCount += 1;
      if (!prior.sourceReferences.includes(normalized.sourceRef)) prior.sourceReferences.push(normalized.sourceRef);
      continue;
    }
    unique.set(record.id, normalized);
  }
  return { events: [...unique.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp)), duplicateCount, rejectedCount: 0 };
}

function scoreCase(events) {
  if (!events.length) throw new Error('At least one validated event is required to prioritize a case.');
  const countries = new Set(events.map((event) => event.country));
  const times = events.map((event) => Date.parse(event.timestamp));
  const durationMinutes = Math.round((Math.max(...times) - Math.min(...times)) / 60_000);
  const isServiceAccount = events.some((event) => /^svc[-_]/i.test(event.principal));
  const allSuccess = events.every((event) => event.outcome === 'success');
  const geoSignal = countries.size >= 3;
  const rapidSignal = durationMinutes <= 90;
  const score = 20 + (isServiceAccount ? 20 : 0) + (geoSignal ? 25 : countries.size > 1 ? 12 : 0) + (rapidSignal ? 20 : 0) + (allSuccess ? 10 : 0);
  const confidence = Math.min(99, 75 + (geoSignal ? 5 : 0) + (rapidSignal ? 5 : 0) + (isServiceAccount ? 4 : 0) + (allSuccess ? 4 : 0) + (events.length >= 3 ? 3 : 0));
  const risk = score >= 85 ? 'Critical' : score >= 65 ? 'High' : score >= 40 ? 'Medium' : 'Low';
  return {
    id: SAMPLE_CASE_ID, title: 'Service account logins across multiple regions', principal: events[0].principal,
    status: 'Needs review', priority: risk, riskScore: score, confidence,
    scoringModel: 'Deterministic demo rules · no trained ML model',
    countries: [...countries].sort(), durationMinutes, eventIds: events.map((event) => event.id),
    reasons: [
      { points: 20, label: 'Service account identity', active: isServiceAccount },
      { points: geoSignal ? 25 : countries.size > 1 ? 12 : 0, label: `${countries.size} sign-in regions`, active: countries.size > 1 },
      { points: 20, label: `Events within ${durationMinutes} minutes`, active: rapidSignal },
      { points: 10, label: 'All observed sign-ins succeeded', active: allSuccess }
    ].filter((reason) => reason.active),
    createdAt: new Date().toISOString(),
    recommendations: recommendations.map((item) => ({ ...item, decision: null, decidedAt: null }))
  };
}

function createSeedState() {
  const { events, duplicateCount } = validateAndNormalize(sampleEvents);
  const currentCase = scoreCase(events);
  const at = new Date().toISOString();
  return {
    loaded: true,
    events,
    duplicateCount,
    cases: [currentCase],
    selectedCaseId: currentCase.id,
    intelligence: sampleIntelligence,
    investigations: [],
    audit: [{
      id: 'audit-0001', at, type: 'demo.seeded', caseId: currentCase.id,
      evidenceRefs: events.map((event) => event.id), actor: 'System · local demo',
      message: `Loaded ${events.length} validated sample events; ${duplicateCount} exact duplicate removed.`
    }],
    toolCalls: [],
    sequence: 2
  };
}

function runInvestigation(state, tools, actor = 'Demo analyst') {
  if (!state.loaded || !state.cases.length) throw new Error('Load the sample events before running an investigation.');
  const currentCase = state.cases.find((item) => item.id === state.selectedCaseId);
  if (!currentCase) throw new Error('The selected case is unavailable.');
  const events = tools.invoke('events.list', { caseId: currentCase.id }, 'Identity analyst');
  const caseSignals = tools.invoke('case.get', { caseId: currentCase.id }, 'Behavior rules analyst');
  const intelMatches = tools.invoke('intel.search_sample', {
    caseId: currentCase.id, indicators: events.map((event) => event.sourceIp)
  }, 'Threat context analyst');
  const runId = `investigation-${state.sequence}`;
  const at = new Date().toISOString();
  const tasks = [
    { role: 'Identity analyst', status: 'completed', finding: `${events.length} successful logins for ${currentCase.principal} across ${currentCase.countries.join(', ')} in ${currentCase.durationMinutes} minutes.`, evidenceRefs: events.map((event) => event.id) },
    { role: 'Behavior rules analyst', status: 'completed', finding: `Rule score ${caseSignals.riskScore}/100. The configured demo rules match the multi-region, short-window service-account pattern; no trained model was used.`, evidenceRefs: events.map((event) => event.id) },
    { role: 'Threat context analyst', status: 'completed', finding: intelMatches.length ? `${intelMatches.length} matching sample record${intelMatches.length === 1 ? '' : 's'} found in the bundled synthetic fixture. Not live intelligence.` : 'No match in the bundled sample fixture.', evidenceRefs: intelMatches.map((item) => item.id) },
    { role: 'Safety and policy reviewer', status: 'completed', finding: 'Event and report text treated as untrusted evidence. Only read-only allowlisted tools were used; no response action was run.', evidenceRefs: [] }
  ];
  const investigation = { id: runId, at, caseId: currentCase.id, kind: 'Deterministic, role-based demo investigation', tasks };
  state.investigations.unshift(investigation);
  for (const task of tasks) {
    appendAudit(state, { at, type: 'agent.task.completed', caseId: currentCase.id, evidenceRefs: task.evidenceRefs, actor: task.role, message: task.finding });
  }
  appendAudit(state, { at, type: 'investigation.completed', caseId: currentCase.id, evidenceRefs: events.map((event) => event.id), actor, message: `Completed ${tasks.length} deterministic role-based analysis tasks.` });
  return investigation;
}

module.exports = { ALLOWED_TOOLS, createSeedState, runInvestigation, scoreCase, validateAndNormalize };
