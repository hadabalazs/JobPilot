# Current implementation and release state

Updated 4 December 2026. Source: **0.23.0**. Last verified frontend: **0.19.0**.

## Warm channels (0.23.0)

- **Network** page: import your own LinkedIn `Connections.csv` export. Contacts stay in this browser's IndexedDB (`contacts` store); they are never synced to Supabase or sent to a provider. Email addresses are discarded. Re-import keeps ids and the "how you know them" notes.
- Job **Outreach** tab: connections at the job's company (recruiters and same-function leaders first), a former-employer flag, and a LinkedIn people-search link when there is no first-degree contact.
- Follow-up cadence: first follow-up 5 business days after Applied, a second 10 business days later, then stop (Sat/Sun weekend; both configurable in App settings). Old `follow_up_due` events remain as a fallback. Due follow-ups appear on the Pipeline.
- Outreach drafts (referral ask, hiring manager, recruiter, follow-up) from templates, an API provider, or a pasted AI-chat reply (`outreach_v1`). Deterministic checks block invented numbers, placeholders, forbidden claims and over-length text; warn on unrecorded relationships and names not found in the CV or job. JobPilot never sends: copy, send yourself, then log it.
- Each job can be tagged with its application channel; the Pipeline shows applied / replied / interviewed counts per channel from your own history, marked "few" below 5 applications.
- Node harness 163/163. Browser acceptance not performed in this environment: `tests/warm-ui.html` renders the Network, Outreach and Pipeline views with fictional data (`?view=network|outreach|board`) for a signed-out local check.

## ATS tailoring fixes (0.22.0)

- New prompt versions `tailor_v4`, `batch_v3`, `enhance_v3` (older versions are frozen and unchanged). They restore explicit ATS placement rules (top terms in summary, 2–3 mentions, 8–14 skills), allow the posting's exact wording whenever it truthfully describes a bullet, let tailoring pick a headline from confirmed `identity.headline_options`, and trim least relevant bullets instead of dropping whole jobs.
- Guardrails: a headline not in the confirmed list is a hard failure; omitting an employment role is a warning (timeline gap). Headline options are edited under Master CV → Tailoring context.
- Side projects (`kind: side_project`) render in a separate Projects section, led by the project name, with no invented "Present – Present" dates.
- Languages stored as a skills group render in the Languages section and are never flattened into Core Skills. Works for already-saved CVs without re-import.
- Inbox PDF download no longer appends the cover letter to the CV PDF.
- Node harness 147/147; browser/mobile acceptance of the new Tailoring context field not yet performed.

## Search controls (0.21.0)

Search now, a 1–20 match limit and up to three extra daily Dubai times are implemented. Membership-checked preferences/queue RPCs and admin-only claim/finish functions are deployed. The original 09:00 automation remains active, and a new five-minute heartbeat checks requests/due schedules. Both follow SEARCH-RUNNER.md. No genuine on-demand research has yet been triggered by the owner through the new UI. Frontend deployment is still pending.

Transactional database checks passed authorization, range validation, revision conflicts, request deduplication, exclusive claims, lease validation and exact request retries; changes were rolled back. New Node tests passed request/batch validation and API error handling. Browser verification was blocked by an unavailable browser security check; no bypass attempted.

## Compact swipe layout (0.20.5)

Settings menu groups Master CV, app settings and sign-out. Mobile navigation occupies one row. Discover uses the dynamic viewport height, keeps action buttons visible and scrolls long content inside the card. Search/sync history is collapsed. This UI change is packaged; live/mobile visual verification remains pending.

## Completed

- Supabase validated publishing API and isolated jobpilot storage deployed.
- Scheduled search active at 09:00 Asia/Dubai; future searches exclude Accenture and Halian.
- First researched delivery confirmed: 3 added, 0 skipped; owner saw all three on the live v0.19 site.
- Private exclusion inventory includes 54 existing app entries including archived jobs. It is not in Git.
- Private member gate, authenticated review feed and optimistic-concurrency decision RPCs deployed. Database tests covered authorization, idempotent writes, stale revisions and undo in a rolled-back transaction.
- Source adds password login, mobile swipe cards, Selected and Archived views, status projection, undo and 30-second cross-device refresh.
- Right selects; left archives. Projection preserves existing tailored/applied work and manually archived records. No tailoring starts from import/swipe.
- Public source excludes owner membership seed, credentials, CVs, search history and connection files.

## Verification

The Node harness reports 163/163 and the cloud/review/status/exclusion Node suite reports 25/25. Some historical harness cases require a browser and return early under Node; a Node pass does not establish browser/IndexedDB visual acceptance. Runtime packaging checks syntax, imports, offline paths and ZIP integrity.

## Remaining release acceptance

1. Deploy the supplied v0.21.0 runtime ZIP to the existing jobpilotgcc site (or explicitly connect this repo to that site).
2. Owner signs in with their existing confirmed account/password. Email links are disabled pending redirect configuration and a real email-flow test.
3. Verify mobile gestures, buttons, undo, desktop Selected/Archived statuses and cross-device refresh; verify existing CVs and pipeline records remain intact.
4. Queue a search from Job searches, confirm the chosen limit and result receipt/history; verify saved extra times on another device.
5. Record the production version and evidence here only after those checks pass.

Browser automation could read the existing site, but returned blank screenshots for the auth dashboard and did not complete the deployment file-picker action. No frontend v0.20 deployment is claimed. Do not clear browser data to troubleshoot.

## Scope limits

Daily cloud recommendations populate the swipe deck. Local manually entered jobs are not uploaded to that deck. Selected/Archived decisions sync; CVs, provider keys, tailoring and later application statuses remain local. The local Codex research schedule is not a hosted scheduler. Exclusion inventory updates for manually added jobs currently require an operator refresh.

See README.md for commands and architecture, DAILY-INBOX.md for publishing, and DECISIONS.md for historical reasoning.
