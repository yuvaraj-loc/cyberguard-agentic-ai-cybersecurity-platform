function appendAudit(state, entry) {
  const sequence = state.sequence++;
  state.audit.unshift({
    id: `audit-${String(sequence).padStart(4, '0')}`,
    at: new Date().toISOString(),
    caseId: null,
    evidenceRefs: [],
    actor: 'System · local demo',
    ...entry
  });
  state.audit.length = Math.min(state.audit.length, 500);
}

module.exports = { appendAudit };
