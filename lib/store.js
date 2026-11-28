const fs = require('node:fs');
const path = require('node:path');
const { createSeedState } = require('./investigation');
const { sampleIntelligence } = require('./sample-data');
const { appendAudit } = require('./audit');

function validSavedState(state) {
  return state && typeof state === 'object' && typeof state.loaded === 'boolean'
    && Array.isArray(state.events) && state.events.length <= 500
    && Array.isArray(state.cases) && state.cases.length <= 50
    && Array.isArray(state.audit) && state.audit.length <= 500
    && Array.isArray(state.investigations) && state.investigations.length <= 100
    && Array.isArray(state.intelligence) && state.intelligence.length <= 100
    && Number.isInteger(state.sequence) && state.sequence > 0;
}

class StateStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = createSeedState();
    this.load();
  }

  load() {
    try {
      const value = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!validSavedState(value)) throw new Error('Stored state has an invalid shape.');
      this.state = value;
      console.info('[cyberguard] Restored local demo state.');
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
        console.warn(`[cyberguard] Stored state could not be restored (${error.message}); starting from sample data.`);
      }
      this.save();
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    fs.renameSync(temporaryPath, this.filePath);
  }

  loadSample(actor = 'Demo analyst') {
    const previousAudit = this.state.audit;
    const previousSequence = this.state.sequence;
    this.state = createSeedState();
    this.state.audit = previousAudit;
    this.state.sequence = previousSequence;
    appendAudit(this.state, {
      type: 'demo.loaded', caseId: this.state.selectedCaseId,
      evidenceRefs: this.state.events.map((event) => event.id), actor,
      message: `Loaded ${this.state.events.length} validated sample events; ${this.state.duplicateCount} exact duplicate removed.`
    });
    this.save();
    return this.state;
  }

  reset(actor = 'Demo analyst') {
    const sequence = this.state.sequence;
    const audit = this.state.audit;
    this.state = {
      loaded: false, events: [], duplicateCount: 0, cases: [], selectedCaseId: null,
      intelligence: sampleIntelligence, investigations: [], toolCalls: [], audit, sequence
    };
    appendAudit(this.state, { type: 'demo.cleared', actor, message: 'Cleared the active sample events and case. Prior audit entries were retained.' });
    this.save();
    return this.state;
  }
}

module.exports = { StateStore, validSavedState };
