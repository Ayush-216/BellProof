# BellProof policy resolution engine

Rishabh owns this dependency-free Node.js 24 ES module. It computes historical
attendance decisions for grades 1–12 from normalized circulars. Each call is
synchronous, uses local state and leaves inputs untouched.

## Run locally

Select Node 24 with the root .nvmrc. From the repository root run

```sh
cd engine
npm ci
npm test
npm run evaluate
```

Node 24.22.3 verification yielded 75 tests passed, 0 failed. All 36 modes and
36 ordered evidence chains matched, with 12/12 grades on each of December 13,
15 and 24, 2025. Tests compare three complete board snapshots and two preview
diffs, and include a synthetic 12,000-document chain. These results measure
historical regression coverage only. The evaluator exits nonzero for a mismatch
or incomplete snapshot. Only tests and evaluation read the shared fixtures.

## API integration for Ayush

From a module directly inside api/, use the accepted documents for the exact
base revision and append the proposed normalized document once.

```js
import { resolveBoard, diffBoards } from '../engine/index.js'

export function previewChanges(before, accepted, document) {
  const board = resolveBoard([...accepted, document], document.date)
  return { board, diff: diffBoards(before, board) }
}
```

The API supplies revision, draftId, baseRevision, document and issues as needed.
It owns permissions, storage and stale draft checks. Both outputs serialize as
plain JSON. No startup or environment configuration is required.

## Contracts

`resolveBoard(documents, asOf)` takes an array like this and an inclusive
calendar date such as `2026-01-02`.

```json
[{
  "id": "SYN-A", "date": "2026-01-01",
  "url": "https://example.org/a.pdf", "method": "reviewed_fixture",
  "rules": [{"grades": [8], "mode": "online_only", "page": 2, "note": "Study online."}]
}, {
  "id": "SYN-B", "date": "2026-01-02",
  "url": "https://example.org/b.pdf", "method": "reviewed_fixture",
  "rules": [{"grades": [8], "mode": "inherit", "ref": "SYN-A", "page": 1, "note": "Continue A."}]
}]
```

The result has exactly `{ asOf, decisions }` in ascending grade order.
For this input, `decisions[7]` is

```json
{
  "grade": 8, "mode": "online_only", "reason": "Study online.",
  "evidence": [
    {"id": "SYN-B", "page": 1, "note": "Continue A."},
    {"id": "SYN-A", "page": 2, "note": "Study online."}
  ]
}
```

IDs and references are nonblank strings. Dates must be real YYYY-MM-DD dates.
The handoff includes url and method. The engine treats them as optional nonblank
metadata because neither establishes precedence. Rules require a nonempty array
of integer grades 1–12, a positive safe integer page and a nonblank note.
Direct modes are online_only, in_person and hybrid_where_feasible. Only inherit
takes a ref. Final decisions replace unresolved instructions with needs_review.
An empty rules array supplies no instruction.

`diffBoards(before, after)` accepts full boards with or without API revisions.
It checks for one final mode per grade, ignores evidence and reason changes,
and reports review status independently of mode changes. The first historical
transition returns

```json
{"changedGrades":[1,2,3,4,5],"unchangedGrades":[6,7,8,9,10,11,12],"reviewGrades":[10,12]}
```

Malformed inputs throw TypeError. The API should report a validation failure
before saving a draft. A well-formed reference to an absent source instead
produces a grade-level review decision. Historical cases in
../data/bellproof.json use as_of, grade, expected_mode and evidence (ordered IDs).

## Resolution and assumptions

```text
Structured documents → validate dates → exclude future documents
  → validate IDs and rules → index by document ID, date and grade
  → select newest rules per grade → traverse explicit references
  → detect cycles and conflicts → assemble evidence → board → optional diff
```

- Compare validated ISO day strings without local time conversion. Once a date
  is known to be in the future, skip all other fields. Invalid dates still
  throw because the cutoff cannot be determined. A partial amendment leaves
  other grades in force.
- Follow only the named source for the requested grade. Same-day links are
  allowed. Missing coverage, absent targets and links forward in time require
  review. An iterative depth-first search tracks active and completed ID/date
  pairs per grade so shared ancestors are visited once and cycles terminate.
  When an ID spans multiple dates, report review and retain only versions
  available at each reference date along that path.
- Cite newer documents first. On the same day, reverse DFS finishing order
  places amendments before their sources in acyclic chains. Within a document
  sort by numeric page, then note. Deduplicate identical citations.
  For missing coverage, the examples use an engine-authored scope annotation.
  Cite only pages present in the referenced rules or, without a matching rule,
  the newest eligible circulars. With no pages, evidence is empty.
- Equivalent same-day outcomes can agree. Competing final modes, unresolved
  paths, different instructions within one circular, or versions of one ID
  differing in date or grade-specific content require review. Sorting stabilizes
  display order only. For agreeing sources the last supporting note supplies
  the reason. Cycles have no valid chronological evidence order.
- The model has no separate expiry, revocation or same-day priority field.
  It assumes normalized inputs for one school and does not verify PDFs,
  extraction quality or current advisories.

## Cost

For fixed 12 grades, let N count documents, rules and grade assignments.
With bounded field lengths and expected constant-time Map/Set access, grouping
and visiting the graph take O(N) time excluding sorting and date lookups.
Sorting versions and evidence and binary-searching reused IDs give O(N log N)
worst-case total time. Space is O(N) including
evidence and the explicit stack. Board comparison takes O(G) time and space
for G grades (12 here).
