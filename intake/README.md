# BellProof document intake

Ashish owns this Node.js 24 ES module on `feat/intake`. It produces candidate policy documents for the December 2025 Delhi replay. The API owns publication and the engine resolves attendance.

## Run locally

Place the three original Team Kit v2 PDFs in the repository's `data/` directory. Git ignores these local PDFs. From the repository root, using Node.js 24, run:

```sh
npm ci
npm test --workspace intake
```

The tests read the shared document examples and the real PDFs. Both the tests and reviewed extraction run offline after installation.

## API integration

```js
import { readFile } from "node:fs/promises";
import { extract } from "../intake/index.js";

const bytes = await readFile(new URL("../data/1056.pdf", import.meta.url));
const result = await extract({ bytes, filename: "renamed.pdf" });
// result.document.id === "1056", result.document.method === "reviewed_fixture"
// result.issues is empty. Grades VI–XII inherit from "1054".

const rejected = await extract({ bytes: Buffer.from("invalid"), filename: "1056.pdf" });
// { document: null, issues: ["Invalid PDF signature."] }
```

Pass the same bytes for a selected sample and an uploaded copy. The exact-byte check uses the fixed SHA-256 digests in [reviewed.js](./reviewed.js). Every successful call returns an independent object. The three complete example documents for engine integration are in [shared documents.json](../data/fixtures/documents.json).

## Source review

The issuing authority is the Delhi Directorate of Education, School Branch. Each row refers to the school directive on page 1. The descriptions below are paraphrases.

| Circular and date | Rule within the replay's grades I–XII | Local evidence |
|---|---|---|
| [1054 · 13 Dec 2025](https://www.edudel.nic.in/upload/upload_2025_26/1054_dt_13122025a.pdf) | Hybrid through IX and for XI wherever online learning is feasible. Students and guardians may choose online where available. X and XII have no rule here. | [Page 1](./evidence/1054-page-1.jpg) |
| [1056 · 15 Dec 2025](https://edudel.nic.in/upload/upload_2025_26/1056_dt_15122025.pdf) | Nursery through V move online, represented as I–V in this replay. Other classes follow 1054, including X and XII whose prior mode remains unresolved. | [Page 1](./evidence/1056-page-1.jpg) |
| [1071 · 24 Dec 2025](https://edudel.nic.in/upload/upload_2025_26/1071_dt_24122025.PDF) | Hybrid through V where feasible. VI–IX and XI return to campus. X and XII continue physical attendance. | [Page 1](./evidence/1071-page-1.jpg) |

## Server intake

Create one intake adapter per server in the API process. The API loads its environment before constructing the adapter. These examples use paths relative to api/server.js.

```js
import { createIntake } from './ai/intake.js'
const ingest = createIntake()
const sample = await ingest({ sampleId: '1056' })
const upload = await ingest({ bytes: pdfBuffer })
```

Pass exactly one approved sample ID (string) or PDF Buffer. Both paths require the original bytes. Only the three historical circulars are accepted. The verified header for 1056 is added after digest verification because its text layer garbles the circular number. No OCR is performed.

The result contains document, issues and report. A null document or any issues must block a draft. Keep reports in the administrator workflow. Reviewed mode returns a reviewed_fixture document with no AI report. The model path records the provider that produced the validated proposal, including fallback and cache hits. Failed extraction never silently chooses a reviewed answer.

The low-level extract callback still takes { pages } and returns { id, date, rules }. Intake compares grades, modes, references and evidence against the reviewed source and supplies the trusted URL. Its generic callback label is model. The API wrapper sets the actual provider and retains findings. Provider attempts share a 28-second budget inside the 30-second intake timeout. File reading and parsing are separate.

Run `npm run ai:verify --workspace api` from the repository root for offline PDF checks. Append `-- --live 1054 1056 1071` only when configured to send public directives to the selected provider. Test suites use simulated providers.
