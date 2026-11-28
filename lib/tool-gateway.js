const { ALLOWED_TOOLS } = require('./investigation');
const { appendAudit } = require('./audit');

function createToolGateway(state) {
  const approved = new Set(ALLOWED_TOOLS.filter((tool) => tool.enabled).map((tool) => tool.name));
  return {
    list: ALLOWED_TOOLS,
    invoke(name, input = {}, actor = 'Local demo investigator') {
      if (!approved.has(name)) throw new Error(`Tool “${String(name).slice(0, 80)}” is not allowlisted.`);
      const selected = state.cases.find((item) => item.id === input.caseId);
      if (!selected) throw new Error('Tool scope requires the active case ID.');
      let result;
      let evidenceRefs = [];
      if (name === 'events.list') {
        result = state.events.filter((event) => selected.eventIds.includes(event.id)).map((event) => ({
          id: event.id, timestamp: event.timestamp, principal: event.principal,
          sourceIp: event.sourceIp, city: event.city, country: event.country, outcome: event.outcome,
          sourceReferences: event.sourceReferences
        }));
        evidenceRefs = result.map((event) => event.id);
      } else if (name === 'case.get') {
        result = { id: selected.id, riskScore: selected.riskScore, priority: selected.priority, confidence: selected.confidence, durationMinutes: selected.durationMinutes, countries: selected.countries };
      } else if (name === 'intel.search_sample') {
        if (!Array.isArray(input.indicators) || input.indicators.length > 100 || input.indicators.some((item) => typeof item !== 'string' || item.length > 100)) {
          throw new Error('Sample intelligence search requires at most 100 short indicators.');
        }
        result = state.intelligence.filter((item) => input.indicators.includes(item.indicator)).map((item) => ({
          id: item.id, indicator: item.indicator, title: item.title, sourceName: item.sourceName,
          sourceDate: item.sourceDate, summary: item.summary, label: item.label
        }));
        evidenceRefs = result.map((item) => item.id);
      }
      appendAudit(state, {
        type: 'tool.read', caseId: selected.id, evidenceRefs, actor,
        message: `Allowlisted read-only tool ${name} used in the current case scope.`
      });
      return structuredClone(result);
    }
  };
}

module.exports = { createToolGateway };
