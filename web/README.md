# BellProof web

Parent and admin dashboards for the BellProof historical replay
(Delhi, December 2025). Owned by Sourabh on `feat/web`. This module talks
to the API only through the frozen contract in `data/fixtures/`. In
live mode it contains no policy logic of its own; Ayush's API and
Rishabh's engine remain authoritative.

## Run it

```bash
npm ci
npm run dev        # from the repository root, http://127.0.0.1:5173
```

HTTP is the default. With `VITE_API_MODE=mock` in web/.env.local the app runs
standalone. The mock is not a copied 12-grade table for every circular:
`src/api/mockData.js` stores the reviewed rules for Circulars 1054, 1056,
and 1071, then resolves direct rules, inheritance, omitted grades, and
evidence chains from them. Mock mode is labelled in a banner on every
page. Publications are shared across tabs through `localStorage`; each
draft stays in its own tab, so the two-tab stale-publish check works
without the API. Uploaded PDFs cannot be verified in mock mode and return
422 `REVIEW_REQUIRED` — a filename alone never qualifies a document.

## Connect to Ayush's API

```bash
# web/.env
VITE_API_MODE=http
VITE_API_BASE_URL=/api
```

Vite proxies `/api` to `http://127.0.0.1:4188`. The demo role gate stores
the selected role in `sessionStorage` for that tab only and sends it as
`X-Demo-Role: parent` or `X-Demo-Role: admin`. Parents do not see Admin
navigation and are denied by the `/admin` route guard; admins stay on the
review desk. Selecting a role always opens its own dashboard. Separate tabs can hold separate roles,
so the parent/admin and two-admin stale-publish checks still work. This
is a local demo simulation, not production authentication: anyone using
the demo can deliberately switch role, and production must derive role
from an authenticated API session.
A failed live request is shown as an error or an offline warning with the
last known board; it is never silently replaced with mock data.

Both live and mock responses pass through the same runtime contract
validation before rendering. A board must contain exactly one valid
decision for every grade I–XII; incomplete boards, duplicate grades, and
unknown modes are rejected as `INVALID_RESPONSE` instead of being
rendered as a plausible-looking advisory.

## Routes

- `/` — demo role gate. Choose Parent or Admin for this tab; use
  **Switch role** in the header to return here. A direct `/admin` request
  without a role returns to the gate, and a Parent tab receives an
  explicit access-denied page instead of the admin controls.

- `/family` — answers “Does my child go to school?” for fictional,
  editable child profiles (Aarav in Class III and Meera in Class VIII by
  default, stored in the browser). The hero summarises the published
  revision, effective date, changed profiles, and profiles needing
  review. Each card shows the mode in plain English, the practical next
  action, what changed from the previous advisory, and an expandable
  evidence timeline with official source links. Inherited decisions show
  both circulars, newest first. A grade without evidence shows “Needs
  review — check with the school.” Profiles can be reduced to one child,
  added up to four, and stay synchronised across tabs.
- `/admin` — a three-step review workflow: choose a circular, review its
  impact, then press-and-hold to publish. It includes replay progress
  across 13, 15, and 24 December; sample selection; drag-and-drop PDF
  upload (15 MiB limit); changed/retained/review counts; a 12-grade
  impact strip; proposed rules; evidence; a full before-and-after table;
  confirmed reset; publication history; and a parent-access denial
  check. If polling observes a newer revision while a draft is open, the
  draft is marked stale immediately and publishing is disabled before a
  doomed request is sent. On a server 409 the draft stays visible and the
  admin must refresh and preview again. Nothing retries automatically.

Light and dark themes are both high-contrast; the toggle in the header
remembers your choice, follows your system setting initially, and stays
synchronised across tabs.

The board polls every 2.5 seconds and on tab focus. Refresh requests are
sequenced and earlier revisions are ignored, so a slow response cannot
replace a newer published advisory. Refreshing never replaces an open
draft's `baseRevision`.

## Tests

```bash
npm test
npm run lint
npm run build
```

The suite covers mock circular resolution (omitted grades, inheritance,
evidence order, direct diffs, mutation isolation), API contract
validation, the mock adapter (baseline, preview isolation, publish,
two-draft 409, 403, 422, 1071 resolution, reset revision), family
profile behaviour, demo role selection and route guards, immediate
stale-draft handling in Admin, hold-button
cancellation, formatting helpers, and the child card.

## Known limitations

- Demo roles are selected per tab and simulated with a header; the gate
  is not login or identity proof, and real identity is out of scope.
- Evidence notes are paraphrases from the reviewed fixtures, labelled as
  such; the linked PDFs are the official source.
- In mock mode, uploaded PDFs always go to review. Exact-copy upload
  works only against the live API, where intake verifies the bytes.
- Mock history is browser-only. Live admins read /api/history, newest first.
  AI previews allow 45 seconds and show verification evidence. Rejected
  extractions show findings when available and clear any earlier draft.
