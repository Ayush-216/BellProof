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

## Optional inference

Pass Ayush's server-side `inferRules` function as the third field of the options object. Intake calls it with `{ pages: [{ page: 1, text }] }` after identifying the original bytes. The reviewed rules for all three originals cite page 1. Sending just the directive keeps the longer GRAP enclosures out of the model input. An example from 1056, with whitespace collapsed, is “However, rest of the classes will continue to be conducted as per directions issued vide Circular No. DE.23(28)/Sch.Br./2025/1054 dated 13.12.2025.”

The callback returns `{ id, date, rules }`. Intake compares grade coverage, mode, referenced ID and cited page to the reviewed record. An evidence note must match the reviewed paraphrase or contain a checked directive excerpt from that page with the relevant conditions. Equivalent free-form wording can require manual review. Rules may be split or reordered if coverage and evidence still agree. Intake supplies the trusted URL.

In production wiring, pass the real Bedrock adapter for callback mode. A validated callback result carries `method: "bedrock"`; tests inject a stub to exercise that contract. An invalid proposal, callback failure, or 30-second wait limit yields a review issue. The adapter owns cancellation of its AWS request.

PDF.js reads the embedded text layer. The 1056 layer garbles its own circular number, so Ayush's literal-ID check can reject this PDF in live mode. Use the explicitly selected reviewed mode for the offline demo. Unknown, re-scanned or re-saved files require review even when visually identical. This package performs no OCR. The test suite measures fixture and callback behavior only; no live AWS extraction or model accuracy has been measured.
