# CyberGuard

CyberGuard is a local, analyst-led security investigation demo. It correlates a small synthetic set of authentication events into a prioritized case, shows source-linked evidence, runs a deterministic role-based investigation, and records analyst decisions. It has no paid service, external API, API key, or package dependency.

## Run locally

Requirements: Node.js 18 or later. No `npm install` is needed.

```powershell
node server.js
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Stop the server with `Ctrl+C`. The server binds to the loopback interface only. Do not change it to a network-facing address.

Optional: copy `.env.example` to `.env` to set a different loopback port or local state-file path. The small built-in environment reader accepts only the documented keys, and external integrations must stay disabled. `.env` and `.local/` are ignored by Git.

## Demo walkthrough

1. The workspace opens with synthetic sample events already loaded. Use **Reload sample** to re-ingest them or **Clear demo** to empty the active case. Clearing keeps the audit history; **Load sample data** starts it again.
2. Review case `CG-2026-1127-01`. Three successful sign-ins for `svc-build-prod` span Germany, Singapore, and the United States in 65 minutes. One exact repeated input record is removed during normalization; unique events retain their source references.
3. Inspect the deterministic rule score and supporting factors. This is a demo rule heuristic, not a trained ML model; its displayed confidence is also an uncalibrated demo heuristic.
4. Optionally run the four focused review roles. They analyze the current case using three scoped, read-only local tools. They are deterministic functions, not autonomous agents or real AI models.
5. Review the bundled threat context. Its indicator and playbook fixtures are explicitly marked as sample data, with source names and dates; no live feed is queried.
6. Approve, reject, or defer a recommendation. CyberGuard appends the analyst decision, time, case, and evidence references to the local audit trail. It does not execute a containment, credential, firewall, or other external action.

## Architecture

- **Browser UI:** plain HTML, CSS, and JavaScript. Dynamic values are HTML-escaped before rendering. The responsive views cover the investigation queue, evidence timeline, intelligence fixtures, audit history, and tool policy.
- **Local HTTP service:** Node's built-in `http` module serves a small fixed asset allowlist and JSON routes. It binds to `127.0.0.1`, enforces same-origin mutations, limits JSON bodies to 16 KB, issues an `HttpOnly`/`SameSite=Strict` local analyst session cookie, and applies a restrictive Content Security Policy and browser security headers.
- **Event and case logic:** `lib/investigation.js` validates required fields, IPv4 addresses, source references, timestamps, and event types; normalizes events; removes exact duplicate IDs; preserves original source references; and applies documented deterministic scoring rules.
- **Investigation boundary:** `lib/tool-gateway.js` exposes an explicit allowlist of read-only event, case, and sample-intelligence tools. Unknown tools are rejected. Role-based task functions receive evidence scoped to the selected case. There are no response-action tools.
- **Local state and audit:** `lib/store.js` atomically saves the active demo and audit history to `.local/demo-state.json`. That file is local and ignored by Git. The audit is a demo traceability record, not a tamper-proof security log.

The current sample scenario produces score **95/100**: 20 base points, 20 for a service account, 25 for three countries, 20 for a 90-minute window, and 10 for successful sign-ins. The case is therefore labeled Critical by the bundled rule thresholds. The 96% displayed rule-match confidence is a deterministic presentation heuristic, not a calibrated probability or model-performance result.

## Configuration and trust boundaries

`.env.example` contains no secrets. The demo does not connect to an identity provider, SIEM, endpoint tool, MCP server, live intelligence provider, model service, or real response system. `ENABLE_EXTERNAL_INTEGRATIONS` must remain `false`; the server refuses a non-loopback `HOST` or an enabled external integration flag.

The demo analyst identity is a single-user local session, not password authentication, SSO, or production role-based access control. Keep the server on the local machine. A deployed service would need organization-managed authentication, authorization, durable protected audit storage, adapter-specific credentials and policy, and a separately reviewed response-action approval path.

Event notes and report text are untrusted evidence. They are displayed as escaped text and never passed as instructions to an LLM. The sample intentionally includes an instruction-like source note so its untrusted status can be inspected in the timeline.

## Checks

Run the dependency-free test suite with:

```powershell
node --test
```

The tests cover the HTTP sample-load → investigation → decision workflow, cross-origin protection, static assets, validation, duplicate handling, rule scoring, tool allowlisting, role-based findings, and persistence/reset behavior.
