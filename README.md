# CyberGuard

CyberGuard is a local, analyst-led cybersecurity investigation demo. It turns a small set of synthetic authentication events into a prioritized case with a timeline, linked evidence, sample threat context, deterministic investigation findings, and an audit trail for analyst decisions.

This project is a working local demo. It does not connect to live security systems, live threat feeds, MCP servers, or an AI model. Its score is based on fixed rules, and its investigation roles are deterministic functions. Recommendations never execute containment, credential rotation, firewall changes, or other external actions.

## What you need

- Windows with PowerShell, or another terminal.
- Node.js 18 or newer.
- Git only if you want to publish the project to GitHub.

There are no third-party Node packages to install. You do not need to run `npm install`.

## Run CyberGuard on Windows

1. Open the Windows **Start** menu, type **PowerShell**, and open it.
2. Go to the project folder. If your project is in a different location, replace the path with that folder:

   ```powershell
   cd "C:\Users\yuvar\Documents\Codex\2026-11-28\cyberguard-agentic-ai-cybersecurity-platform-ai-2"
   ```

3. Check that Node.js is available:

   ```powershell
   node --version
   ```

   The version should be `v18` or newer. If PowerShell says `node` is not recognized, install Node.js 18 or newer and reopen PowerShell.

4. Start the local server:

   ```powershell
   node server.js
   ```

5. Keep that PowerShell window open. In your browser, go to <http://127.0.0.1:3000/>.
6. When you finish, return to PowerShell and press **Ctrl+C** to stop the server.

CyberGuard binds to the loopback interface (`127.0.0.1`) so the demo is only served on the local machine. Do not change it to a network-facing address.

### If port 3000 is already in use

In PowerShell, set another local port and start the server:

```powershell
$env:PORT = "3001"
node server.js
```

Open <http://127.0.0.1:3001/> in your browser. This setting applies to that PowerShell window. Open a new PowerShell window to return to the default port.

### Optional configuration

The server works without a `.env` file. To create one from the safe example:

```powershell
Copy-Item .env.example .env
```

Edit `.env` to set `PORT` or `DEMO_STATE_FILE`. Keep `HOST=127.0.0.1` and `ENABLE_EXTERNAL_INTEGRATIONS=false`. The server rejects a non-loopback host or enabling integrations that this demo does not implement.

## Run CyberGuard on macOS or Linux

From a terminal opened in the project folder:

```sh
node --version
node server.js
```

Open <http://127.0.0.1:3000/> in a browser. If that port is occupied, use a loopback address and a different port:

```sh
PORT=3001 node server.js
```

Then open <http://127.0.0.1:3001/>. Stop the server with **Ctrl+C**.

## Use the demo

1. Open **Investigations**. The local demo loads its synthetic sample events automatically. Click **Reload sample** to load them again if needed.
2. Select the case **Service account logins across multiple regions** (`CG-2026-1127-01`). It contains three successful sign-ins for `svc-build-prod`, from Germany, Singapore, and the United States, within 65 minutes.
3. Review **Prioritization signals** to see why the case was scored **95/100** and assigned Critical priority. The score is a deterministic rule score, not an ML result. Its displayed confidence is an uncalibrated demo heuristic, not a probability.
4. Scroll to **Authentication timeline** to inspect the event details and original source references. Expand **Untrusted source note** to view the sample note; event content is evidence, not an instruction to the app.
5. Optionally click **Run investigation** under **Investigation roles**. Four focused roles produce deterministic findings from evidence scoped to the selected case, using read-only local tools. They are not autonomous agents or real AI models.
6. Review **Recommended next steps**. Click **Approve**, **Reject**, or **Defer** to record a decision. These buttons only update the local demo and create an audit entry; they do not perform a response action.
7. Use the left menu to open **Threat intelligence**, **Audit trail**, and **Tool access**. Intelligence entries are sample fixtures with source names and dates, not live threat intelligence.
8. **Clear demo** clears the active sample case but retains the audit history. Click **Reload sample** to restore the sample case.

## How it works

```text
Synthetic events
      ↓
Validate and normalize fields, timestamps, and source references
      ↓
Remove exact duplicates and correlate related sign-ins
      ↓
Apply deterministic prioritization rules and create a case
      ↓
Show evidence, sample threat context, and focused deterministic findings
      ↓
Analyst records a decision → local audit trail
```

The sample includes a repeated input record. CyberGuard removes that exact duplicate and preserves the three unique sign-ins with their source references. The rule score rewards the service-account pattern, multiple countries, a short time window, and successful sign-ins. The score is fixed demo logic; no model is trained or called.

Threat context comes from bundled sample fixtures. No external source is queried. Recommendations are for analyst consideration only. The application has no response-action tool.

## Project structure

- `server.js` — built-in Node HTTP server, static assets, local session, and JSON routes.
- `public/` — browser interface, styles, and logo.
- `lib/sample-data.js` — synthetic event and threat-intelligence fixtures.
- `lib/investigation.js` — input validation, normalization, correlation, deterministic scoring, and investigation roles.
- `lib/tool-gateway.js` — explicit allowlist for scoped, read-only demo tools.
- `lib/store.js` and `lib/audit.js` — local demo state and audit entries.
- `test/` — dependency-free tests for validation, protections, investigation flow, and persistence.
- `.env.example` — configuration example with no secrets.

Demo state is saved locally in `.local/demo-state.json`. The `.local/` folder and `.env` file are excluded by `.gitignore` and should not be committed.

## Run the checks

From the project folder:

```powershell
node --test
```

The tests cover the sample-load → investigation → analyst-decision flow, cross-origin write protection, static assets, event validation, duplicate handling, scoring, tool allowlisting, and state persistence/reset. You can also check JavaScript syntax with:

```powershell
node --check server.js
```

## Publish this existing local repository to GitHub

These commands publish the local `main` branch. They do not run automatically; review what will be committed before pushing.

1. Sign in to GitHub and create a **new empty repository**. Choose public or private visibility. Since this folder already has Git history and a README, do not ask GitHub to create another README, license, or `.gitignore` for it.
2. In PowerShell, return to the project folder and check the working tree:

   ```powershell
   cd "C:\Users\yuvar\Documents\Codex\2026-11-28\cyberguard-agentic-ai-cybersecurity-platform-ai-2"
   git status --short
   ```

3. Commit the README changes:

   ```powershell
   git add README.md
   git commit -m "docs: explain setup, operation, and publishing"
   ```

4. Add your new GitHub repository as the `origin` remote. Replace the example account and repository names with yours:

   ```powershell
   git remote add origin "https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git"
   ```

   If Git says `origin` already exists, update it instead:

   ```powershell
   git remote set-url origin "https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git"
   ```

5. Push the local `main` branch to GitHub:

   ```powershell
   git push -u origin main
   ```

Git may ask you to authenticate with GitHub. Never put an access token or password in the repository, `.env`, or a command that will be saved in shell history. Before pushing, make sure `git status` does not show private data. `.env` and `.local/` are ignored by Git.

### Clone and run it later

After pushing, you or another person can clone the repository and run the local demo:

```powershell
git clone "https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git"
cd YOUR-REPOSITORY
node server.js
```

Open <http://127.0.0.1:3000/> in a browser.

## Security and limitations

- All events and intelligence in this project are synthetic sample data. The application is not connected to a SIEM, identity provider, endpoint system, MCP server, live intelligence service, or AI service.
- Event notes and report text are treated as untrusted data and safely rendered. They are not instructions to an AI model.
- Tool access is limited to an explicit allowlist of local read-only functions. Integrations and response actions are not implemented.
- The local demo analyst session is not organization-managed authentication, SSO, or production authorization.
- The audit trail is useful for demo traceability, but it is local, editable application state and is not tamper-proof security logging.
- This project is a prototype and makes no claim of production readiness, compliance, or real ML performance.
