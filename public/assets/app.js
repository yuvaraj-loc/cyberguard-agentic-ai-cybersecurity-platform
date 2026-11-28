(() => {
  'use strict';

  const root = document.querySelector('#app-view');
  const loading = document.querySelector('#loading-state');
  const toast = document.querySelector('#toast');
  const breadcrumb = document.querySelector('#breadcrumb-current');
  const labels = { cases: 'Investigations', intel: 'Threat intelligence', audit: 'Audit trail', tools: 'Tool access' };
  let state = null;
  let activeView = 'cases';
  let toastTimer = null;
  let searchTerm = '';

  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const escapeHtml = escapeHTML;
  const formatTime = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Time unavailable' : new Intl.DateTimeFormat(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(date);
  };
  const formatDate = (value) => {
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? escapeHtml(value) : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
  };
  const currentCase = () => state?.cases?.find((item) => item.id === state.selectedCaseId) || null;
  const selectedInvestigation = () => state?.investigations?.find((item) => item.caseId === state.selectedCaseId) || null;
  const showToast = (message, kind = 'success') => {
    toast.textContent = message;
    toast.className = `toast ${kind}`;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
  };

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers: { ...(options.method ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
    });
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error('The local server returned an unreadable response. Restart it and try again.'); }
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
    return payload;
  }

  function buttonIcon(symbol) { return `<span class="button-icon" aria-hidden="true">${symbol}</span>`; }

  function queueCard(item) {
    const selected = item.id === state.selectedCaseId;
    return `<button type="button" class="case-queue-item ${selected ? 'selected' : ''}" data-case-id="${escapeHtml(item.id)}">
      <span class="queue-top"><span class="severity-dot ${escapeHtml(item.priority.toLowerCase())}"></span><span class="queue-priority">${escapeHtml(item.priority)}</span><span class="queue-score">${escapeHtml(item.riskScore)}</span></span>
      <strong>${escapeHtml(item.title)}</strong>
      <span class="queue-principal">${escapeHtml(item.principal)}</span>
      <span class="queue-meta"><span>${escapeHtml(item.id)}</span><span>${escapeHtml(item.eventIds.length)} events</span></span>
      <span class="queue-status">${escapeHtml(item.status)}</span>
    </button>`;
  }

  function renderEmpty() {
    return `<section class="empty-state panel">
      <div class="empty-icon" aria-hidden="true">⌁</div><p class="eyebrow">NO ACTIVE INVESTIGATION</p>
      <h2>Start with the sample activity</h2>
      <p>Load the synthetic sign-in records to see how validation, duplicate handling, rule scoring, investigation roles, and analyst review fit together.</p>
      <button type="button" class="button primary" data-action="load">${buttonIcon('+')} Load sample data</button>
    </section>`;
  }

  function renderMetrics(item) {
    const active = Boolean(item);
    return `<section class="metric-grid" aria-label="Queue overview">
      <article class="metric-card"><div class="metric-label">Cases requiring review <span class="metric-icon blue">◈</span></div><div class="metric-value">${active ? '1' : '0'}<span class="metric-sub">${active ? 'prioritized case' : 'clear queue'}</span></div><div class="metric-bottom"><span class="metric-line ${active ? 'blue-line' : ''}"></span><span class="muted">${active ? 'Sample investigation' : 'No active cases'}</span></div></article>
      <article class="metric-card"><div class="metric-label">Validated events <span class="metric-icon teal">⌁</span></div><div class="metric-value">${state.events.length}<span class="metric-sub">unique records</span></div><div class="metric-bottom"><span class="metric-line teal-line"></span><span class="muted">${state.duplicateCount} exact duplicate${state.duplicateCount === 1 ? '' : 's'} removed</span></div></article>
      <article class="metric-card"><div class="metric-label">Rule score <span class="metric-icon orange">↗</span></div><div class="metric-value">${active ? `${escapeHtml(item.riskScore)}<small class="out-of">/100</small>` : '—'}<span class="metric-sub">deterministic demo rules</span></div><div class="metric-bottom"><span class="rule-pill">NO TRAINED ML MODEL</span></div></article>
      <article class="metric-card"><div class="metric-label">Investigation status <span class="metric-icon violet">◷</span></div><div class="metric-value compact">${active ? escapeHtml(item.status) : 'Ready'}<span class="metric-sub">${active ? 'awaiting analyst review' : 'load sample to begin'}</span></div><div class="metric-bottom"><span class="status-dot"></span><span class="muted">Human review required</span></div></article>
    </section>`;
  }

  function renderReasons(item) {
    return item.reasons.map((reason) => `<div class="reason-row"><span class="reason-check" aria-hidden="true">✓</span><span>${escapeHtml(reason.label)}</span><strong>+${escapeHtml(reason.points)}</strong></div>`).join('');
  }

  function renderTimeline(events) {
    if (!events.length) return '<div class="inline-empty">No linked events are available.</div>';
    return `<div class="timeline">${events.map((event, index) => `<article class="timeline-item ${index === events.length - 1 ? 'last' : ''}">
      <span class="timeline-rail"><span class="timeline-node"></span></span>
      <div class="timeline-body"><div class="timeline-heading"><strong>${escapeHtml(event.city)}, ${escapeHtml(event.country)}</strong><span class="event-success">SUCCESS</span></div>
        <p>${escapeHtml(event.type.replaceAll('.', ' '))} <span>·</span> ${escapeHtml(event.authMethod)}</p>
        <div class="event-tags"><span class="mono-tag">${escapeHtml(event.sourceIp)}</span><span>${escapeHtml(event.principal)}</span></div>
        <div class="event-source"><span>${escapeHtml(formatTime(event.timestamp))}</span><span class="ref-label">SOURCE</span><code>${escapeHtml(event.sourceRef)}</code></div>
        ${event.sourceNote ? `<details class="source-note"><summary>Untrusted source note</summary><p>${escapeHtml(event.sourceNote)}</p></details>` : ''}
      </div></article>`).join('')}</div>`;
  }

  function renderRecommendations(item) {
    return `<div class="recommendation-list">${item.recommendations.map((recommendation) => {
      const decision = recommendation.decision;
      const decisionClass = decision ? `decision-${escapeHtml(decision)}` : '';
      return `<article class="recommendation-card ${decisionClass}">
        <div class="rec-icon" aria-hidden="true">${recommendation.category === 'Investigation' ? '⌕' : '↗'}</div>
        <div class="rec-content"><div class="rec-title-row"><strong>${escapeHtml(recommendation.title)}</strong>${decision ? `<span class="decision-tag">${escapeHtml(decision)} · ${escapeHtml(formatTime(recommendation.decidedAt))}</span>` : ''}</div>
          <p>${escapeHtml(recommendation.rationale)}</p><span class="rec-category">${escapeHtml(recommendation.category)} <span>·</span> ${escapeHtml(recommendation.risk)}</span>
          <div class="rec-actions"><button class="button mini approve" data-action="decision" data-rec="${escapeHtml(recommendation.id)}" data-decision="approve">Approve</button><button class="button mini" data-action="decision" data-rec="${escapeHtml(recommendation.id)}" data-decision="reject">Reject</button><button class="button mini text-button" data-action="decision" data-rec="${escapeHtml(recommendation.id)}" data-decision="defer">Defer</button></div>
        </div></article>`;
    }).join('')}</div><div class="decision-footnote"><span aria-hidden="true">ⓘ</span> Decisions create an audit entry only. No containment, credential, or network change will run.</div>`;
  }

  function renderInvestigation(item) {
    const investigation = selectedInvestigation();
    if (!investigation) return `<div class="agent-idle"><div class="agent-idle-mark" aria-hidden="true">⌘</div><div><strong>Focused review, on demand</strong><p>Run four deterministic analyst roles over this case’s scoped evidence. No model or outside service is called.</p></div><button type="button" class="button secondary" data-action="investigate">${buttonIcon('▷')} Run investigation</button></div>`;
    return `<div class="agent-summary"><div><span class="eyebrow">${escapeHtml(investigation.kind)}</span><p>Completed ${escapeHtml(formatTime(investigation.at))}</p></div><button class="button small-secondary" type="button" data-action="investigate">Run again</button></div><div class="agent-list">${investigation.tasks.map((task, index) => `<article class="agent-row"><span class="agent-number">0${index + 1}</span><div><div class="agent-heading"><strong>${escapeHtml(task.role)}</strong><span class="task-status">${escapeHtml(task.status)}</span></div><p>${escapeHtml(task.finding)}</p>${task.evidenceRefs.length ? `<span class="task-refs">Evidence: ${task.evidenceRefs.map(escapeHtml).join(' · ')}</span>` : ''}</div></article>`).join('')}</div>`;
  }

  function renderCaseDetail(item) {
    if (!item) return '';
    const events = state.events.filter((event) => item.eventIds.includes(event.id));
    const intelMatches = state.intelligence.filter((report) => events.some((event) => event.sourceIp === report.indicator));
    return `<article class="case-detail">
      <section class="case-heading panel">
        <div class="case-heading-main"><div class="case-id-line"><span class="case-id">${escapeHtml(item.id)}</span><span class="case-source-label">SYNTHETIC CASE</span></div><h2>${escapeHtml(item.title)}</h2><p>Account <strong>${escapeHtml(item.principal)}</strong> · ${events.length} normalized sign-ins · ${item.countries.length} regions</p>
          <div class="case-heading-tags"><span class="risk-pill critical"><i></i>${escapeHtml(item.priority)} priority</span><span class="case-status"><i></i>${escapeHtml(item.status)}</span></div>
        </div><button class="icon-button" type="button" data-action="refresh" aria-label="Refresh case data" title="Refresh"><span aria-hidden="true">↻</span></button>
      </section>

      <section class="assessment-grid">
        <article class="panel score-panel"><div class="panel-topline"><div><p class="eyebrow">CASE ASSESSMENT</p><h3>Prioritization signals</h3></div><span class="score-badge">${escapeHtml(item.riskScore)}<small>/100</small></span></div>
          <div class="score-caption"><span>Rule score</span><span class="rule-label">DETERMINISTIC</span></div><div class="score-meter"><span></span></div>
          <div class="score-reasons">${renderReasons(item)}</div>
          <div class="assessment-bottom"><span>Rule-match confidence</span><strong>${escapeHtml(item.confidence)}%</strong><span class="confidence-note">demo heuristic · not calibrated</span></div>
          <div class="ml-note"><span aria-hidden="true">◈</span> ML anomaly model is not configured in this demo.</div>
        </article>
        <article class="panel context-panel"><div class="section-title-row"><div><p class="eyebrow">THREAT CONTEXT</p><h3>Related sample intelligence</h3></div><span class="sample-label">SAMPLE</span></div>
          ${intelMatches.length ? intelMatches.map((report) => `<div class="intel-match"><div class="intel-match-icon" aria-hidden="true">⌕</div><div><strong>${escapeHtml(report.title)}</strong><p>Matched ${escapeHtml(report.indicator)} <span>·</span> ${escapeHtml(report.sourceName)}</p><div class="intel-match-meta"><span>${escapeHtml(formatDate(report.sourceDate))}</span><span class="muted-dot">·</span><span>${escapeHtml(report.confidence)}</span></div></div></div>`).join('') : '<div class="inline-empty">No matching bundled sample records for this case.</div>'}
          <div class="context-disclaimer"><span aria-hidden="true">ⓘ</span> Sample fixtures only. No live threat source is connected.</div>
        </article>
      </section>

      <section class="panel content-panel"><div class="section-title-row"><div><p class="eyebrow">EVIDENCE · ${events.length} UNIQUE EVENTS</p><h3>Authentication timeline</h3></div><span class="duration-chip">${escapeHTML(item.durationMinutes)} min window</span></div>${renderTimeline(events)}</section>

      <section class="panel content-panel"><div class="section-title-row"><div><p class="eyebrow">ANALYST REVIEW</p><h3>Recommended next steps</h3></div><span class="review-required"><i></i>REVIEW REQUIRED</span></div>${renderRecommendations(item)}</section>

      <section class="panel content-panel"><div class="section-title-row"><div><p class="eyebrow">SCOPED TASKS</p><h3>Investigation roles</h3></div><span class="deterministic-tag">DETERMINISTIC DEMO</span></div>${renderInvestigation(item)}</section>
    </article>`;
  }

  function renderCases() {
    const item = currentCase();
    const filtered = state.cases.filter((candidate) => `${candidate.title} ${candidate.principal} ${candidate.id} ${candidate.status}`.toLowerCase().includes(searchTerm.toLowerCase()));
    return `<div class="view-heading"><div><p class="eyebrow">SECURITY OPERATIONS / TRIAGE</p><h1>Investigation queue</h1><p>Prioritized signals with evidence and analyst-controlled decisions.</p></div><div class="heading-actions"><button type="button" class="button ghost" data-action="load">${buttonIcon('↻')} Reload sample</button><button type="button" class="button ghost danger-ghost" data-action="reset">${buttonIcon('×')} Clear demo</button></div></div>
      ${renderMetrics(item)}
      ${item ? `<section class="queue-layout"><aside class="panel queue-panel"><div class="queue-header"><div><p class="eyebrow">ACTIVE CASES</p><h3>Case queue <span>${filtered.length}</span></h3></div><span class="queue-sort">PRIORITY ↓</span></div><label class="search-box"><span aria-hidden="true">⌕</span><input id="case-search" type="search" placeholder="Search cases" value="${escapeHtml(searchTerm)}" aria-label="Search cases"></label><div class="queue-items">${filtered.length ? filtered.map(queueCard).join('') : '<div class="inline-empty">No cases match this search.</div>'}</div><div class="queue-legend"><span><i class="severity-dot critical"></i>Critical</span><span><i class="severity-dot high"></i>High</span><span><i class="severity-dot medium"></i>Medium</span></div></aside>${renderCaseDetail(item)}</section>` : renderEmpty()}`;
  }

  function renderIntel() {
    return `<div class="view-heading"><div><p class="eyebrow">CONTEXT / SOURCE ATTRIBUTION</p><h1>Threat intelligence</h1><p>Bundled training records shown with their source and publication date.</p></div><span class="sample-label large-sample">SAMPLE DATA ONLY</span></div>
      <section class="intel-summary panel"><div class="intel-summary-icon" aria-hidden="true">⌕</div><div><strong>Local fixture collection</strong><p>These records demonstrate matching and source attribution. Nothing is fetched from a live feed or represented as current threat intelligence.</p></div><span class="source-count">${state.intelligence.length} records</span></section>
      <div class="intel-card-grid">${state.intelligence.map((item) => `<article class="panel intel-card"><div class="intel-card-head"><span class="intel-kind">${escapeHtml(item.kind)}</span><span class="sample-label">${escapeHtml(item.label)}</span></div><h3>${escapeHtml(item.title)}</h3><div class="indicator-line"><span>INDICATOR</span><code>${escapeHtml(item.indicator)}</code><button class="copy-button" type="button" data-copy="${escapeHtml(item.indicator)}" aria-label="Copy indicator">Copy</button></div><p class="intel-summary-text">${escapeHtml(item.summary)}</p><div class="intel-card-foot"><div><span class="eyebrow">SOURCE</span><strong>${escapeHtml(item.sourceName)}</strong></div><div><span class="eyebrow">SOURCE DATE</span><strong>${escapeHtml(formatDate(item.sourceDate))}</strong></div></div><div class="intel-confidence">${escapeHtml(item.confidence)}</div></article>`).join('')}</div>`;
  }

  function renderAudit() {
    const entries = state.audit || [];
    return `<div class="view-heading"><div><p class="eyebrow">TRACEABILITY / LOCAL RECORDS</p><h1>Audit trail</h1><p>Investigation activity and analyst decisions, with related case and evidence references.</p></div><span class="audit-count">${entries.length} ENTRIES</span></div>
      <section class="panel audit-panel"><div class="section-title-row"><div><p class="eyebrow">MOST RECENT FIRST</p><h3>Activity history</h3></div><span class="retention-tag">LOCAL DEMO · PERSISTED</span></div>
      ${entries.length ? `<div class="audit-list">${entries.map((entry) => `<article class="audit-row"><div class="audit-time">${escapeHtml(formatTime(entry.at))}<code>${escapeHtml(entry.id)}</code></div><div class="audit-indicator ${entry.type === 'analyst.decision' ? 'decision-audit' : ''}" aria-hidden="true">${entry.type === 'analyst.decision' ? '✓' : entry.type.startsWith('tool.') ? '⌘' : entry.type.startsWith('agent.') ? '◈' : '·'}</div><div class="audit-body"><div class="audit-title-row"><strong>${escapeHtml(entry.type.replaceAll('.', ' '))}</strong><span>${escapeHtml(entry.actor)}</span></div><p>${escapeHtml(entry.message)}</p><div class="audit-refs">${entry.caseId ? `<span>CASE · ${escapeHtml(entry.caseId)}</span>` : ''}${entry.evidenceRefs?.length ? `<span>EVIDENCE · ${entry.evidenceRefs.map(escapeHtml).join(', ')}</span>` : ''}</div></div></article>`).join('')}</div>` : '<div class="empty-audit"><span>≋</span><strong>No audit entries yet</strong><p>Load sample data or record a review decision to begin the local history.</p></div>'}</section>
      <div class="retention-note"><span aria-hidden="true">ⓘ</span><span>Audit data is stored on this machine in the ignored <code>.local/demo-state.json</code> file. Clearing demo data preserves the existing audit entries.</span></div>`;
  }

  function renderTools() {
    const tools = state.allowedTools || [];
    return `<div class="view-heading"><div><p class="eyebrow">POLICY / CAPABILITY BOUNDARY</p><h1>Tool access</h1><p>Investigation roles use only these scoped, read-only local tools.</p></div><span class="disabled-chip"><i></i>EXTERNAL INTEGRATIONS DISABLED</span></div>
      <section class="panel access-banner"><div class="access-shield" aria-hidden="true">✓</div><div><strong>Explicit allowlist enforced</strong><p>Tool requests outside this list are denied. No containment, credential-change, firewall, or network action tool exists in the demo.</p></div></section>
      <div class="tool-list">${tools.map((tool) => `<article class="panel tool-card"><div class="tool-icon" aria-hidden="true">${tool.name === 'events.list' ? '≋' : tool.name === 'case.get' ? '◈' : '⌕'}</div><div class="tool-copy"><div class="tool-name-row"><code>${escapeHtml(tool.name)}</code><span class="read-only-tag">READ ONLY</span></div><p>${escapeHtml(tool.description)}</p></div><span class="enabled-label"><i></i>Allowed</span></article>`).join('')}</div>
      <section class="panel boundary-panel"><div><p class="eyebrow">INTEGRATION BOUNDARY</p><h3>Adapters are replaceable, connections are not configured</h3><p>Authentication, event collection, live intelligence, and external security tools are not connected. A future adapter should stay disabled until deliberately configured and separately authorized.</p></div><span class="integration-icon" aria-hidden="true">⌘</span></section>`;
  }

  function render() {
    if (!state) return;
    breadcrumb.textContent = labels[activeView];
    const item = currentCase();
    document.querySelector('#case-nav-count').textContent = String(state.cases.length);
    document.querySelector('#app-view').hidden = false;
    document.querySelector('#loading-state').hidden = true;
    root.innerHTML = activeView === 'intel' ? renderIntel() : activeView === 'audit' ? renderAudit() : activeView === 'tools' ? renderTools() : renderCases();
    document.querySelectorAll('.nav-link').forEach((button) => button.classList.toggle('is-active', button.dataset.view === activeView));
  }

  root.addEventListener('input', (event) => {
    if (event.target.id !== 'case-search') return;
    searchTerm = event.target.value;
    const start = event.target.selectionStart;
    const end = event.target.selectionEnd;
    root.innerHTML = renderCases();
    const next = root.querySelector('#case-search');
    next?.focus();
    if (next && start !== null && end !== null) next.setSelectionRange(start, end);
  });

  async function runAction(action, button) {
    button?.setAttribute('disabled', '');
    try {
      let payload;
      if (action === 'load') payload = await api('/api/demo/load', { method: 'POST', body: '{}' });
      else if (action === 'reset') payload = await api('/api/demo/reset', { method: 'POST', body: '{}' });
      else if (action === 'investigate') payload = await api('/api/investigate', { method: 'POST', body: '{}' });
      else if (action === 'decision') payload = await api('/api/decision', { method: 'POST', body: JSON.stringify({ recommendationId: button.dataset.rec, decision: button.dataset.decision }) });
      else if (action === 'refresh') payload = await api('/api/state');
      else if (action === 'retry') { await init(); return; }
      if (payload?.state) state = payload.state;
      render();
      if (payload?.message) showToast(payload.message);
      if (action === 'investigate') showToast('Investigation completed. Findings are deterministic demo analysis.');
      if (action === 'decision') showToast(payload.message, 'info');
    } catch (error) {
      showToast(error.message || 'The request failed. Check that the local server is running.', 'error');
      if (button) button.removeAttribute('disabled');
    }
  }

  document.addEventListener('click', async (event) => {
    const nav = event.target.closest('[data-view]');
    if (nav) {
      activeView = nav.dataset.view;
      searchTerm = '';
      render();
      return;
    }
    const caseButton = event.target.closest('[data-case-id]');
    if (caseButton) {
      state.selectedCaseId = caseButton.dataset.caseId;
      render();
      return;
    }
    const actionButton = event.target.closest('[data-action]');
    if (actionButton) {
      await runAction(actionButton.dataset.action, actionButton);
      return;
    }
    const copyButton = event.target.closest('[data-copy]');
    if (copyButton) {
      try {
        await navigator.clipboard.writeText(copyButton.dataset.copy);
        showToast('Indicator copied.');
      } catch { showToast('Clipboard access is unavailable in this browser.', 'error'); }
    }
  });

  async function init() {
    try {
      const session = await api('/api/session');
      document.querySelector('#analyst-name').textContent = session.identity;
      document.querySelector('#topbar-analyst').textContent = session.identity;
      state = await api('/api/state');
      render();
    } catch (error) {
      loading.innerHTML = `<div class="error-state"><span aria-hidden="true">!</span><div><strong>Workspace could not be loaded</strong><p>${escapeHtml(error.message)}</p><button type="button" class="button secondary" data-action="retry">Try again</button></div></div>`;
      loading.hidden = false;
      root.hidden = true;
    }
  }

  void init();
})();
