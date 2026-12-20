# BellProof

**School attendance advisories with a source for every decision.**

[Open the live app](https://candidate.d2f6m60ul1sdab.amplifyapp.com/) / [Run locally](#run-locally) / [Evaluation](#what-we-measured) / [Team](#team-and-contributions)

> Built for Winter Hacks. BellProof replays three Delhi Directorate of Education circulars from December 2025. Use your school's official communications for current attendance decisions.

## Why we built it

A parent with two children can read one school notice and still have two different answers about whether they should attend in person. Winter advisories can apply to only some classes, contain exceptions, or refer families back to an earlier notice. School staff have to reconcile those details before sharing an update.

We chose this problem by replaying **Circulars 1054, 1056, and 1071**. Circular 1056 moved younger classes online while preserving earlier instructions for other classes. That partial amendment shaped the project. BellProof resolves each grade separately and shows the chain of circulars behind the result. The replay covers Classes I through XII. [Historical cases and source links](data/bellproof.json)

## What works today

| Workspace | What you can do |
| --- | --- |
| **Family** | Create and confirm a parent account, sign in, add children from an empty profile, and see the published advisory for each saved class. Profiles persist across sessions. Official Sources shows the evidence and provides authenticated downloads. |
| **Administrator** | Sign in with a provisioned admin account, preview an approved PDF, compare changed and unchanged grades, inspect source pages, approve publication, and view revision history. Settings can restart the historical replay. |
| **Public site** | Open About, Help, Privacy, and Terms. Signed-in users keep their workspace navigation on those pages. |

**Try the replay.** Start at 1054, then preview 1056. The family board stays on the published revision while the draft is under review. The administrator can inspect which grades changed and where the earlier guidance still applies. After an authorized publication, families see the new revision. Use a local replay for publish and reset experiments.

### What sets BellProof apart

- **Partial amendments preserve earlier instructions.** The engine evaluates date, grade scope, conditions, and reference chains. Ambiguous or unresolved guidance is surfaced for review.
- **Evidence is checked for meaning as well as presence.** A quotation can be genuine and still describe the wrong grade. The validator checks the proposed grade, mode, date, and reference against the source.
- **Preview and publication are separate.** Drafts remain private to their administrator. Publishing checks the draft owner and base revision. A stale draft returns a conflict so the administrator can refresh and review again.

## Architecture and technology choices

![BellProof AWS architecture showing React on Amplify, Cognito, API Gateway, Express on Lambda, private S3, DynamoDB, and CloudWatch](docs/bellproof-architecture.svg)

| Technology | Why we chose it |
| --- | --- |
| **React, JavaScript, Tailwind CSS, Vite** | Reuse a responsive UI across family, admin, and public routes. A static build can be hosted on Amplify. |
| **Node.js 24 and Express** | Use the same route handlers locally and on Lambda. API Gateway provides the public HTTP entry point and validates Cognito tokens. |
| **Amazon Cognito and Cedar** | Cognito handles identity and email confirmation. The API derives the role from verified tokens and applies Cedar for operations such as preview and publish. |
| **Amazon DynamoDB and SQLite** | DynamoDB supports persistent, versioned profiles and transactional publication in the cloud. SQLite supports local development and an isolated replay. |
| **Amazon S3** | Store approved originals and staged uploads privately. The browser uploads directly and the API verifies the checksum before creating a reviewed draft. Source downloads use short-lived links. |
| **Amazon CloudWatch** | Capture Lambda request and status logs for troubleshooting. The candidate log group retains events for seven days. |
| **PDF.js and provider adapters** | Extract page text for local validation. Optional Bedrock and Gemini adapters produce proposals for the same validator. |

See the [deployment guide](infra/README.md) for the Cognito, DynamoDB, S3, Lambda, API Gateway, and Amplify setup.

## What we measured

| **+75.76 percentage points** | **100% fewer unsafe passes** | **100% valid acceptance** | **36/36 historical checks** |
| --- | --- | --- | --- |
| Unsafe proposals flagged rose from **24.24% to 100%** on the same 33 cases. | Unsafe proposals accepted dropped from **25 to 0** on the same cases. | All **10 of 10** valid proposals still passed the revised validator. | All **36 mode checks** and **36 evidence checks** passed across three dates. |

### Policy proposal benchmark

We replayed **43 hand-labelled proposals**. Twenty were derived from the three Delhi circulars and 23 were synthetic. The same cases were used to identify and fix validator errors. Compared with the first semantic pass, the revised checks eliminated the remaining **one unsafe pass** and recovered **one valid proposal** that had been incorrectly flagged.

| Validator | Unsafe proposals flagged | Unsafe proposals accepted | Valid proposals accepted |
| --- | ---: | ---: | ---: |
| Schema and literal evidence | 8/33 (24.24%) | 25/33 (75.76%) | 10/10 (100%) |
| Initial semantic checks | 32/33 (96.97%) | 1/33 (3.03%) | 9/10 (90%) |
| Revised shared validator | **33/33 (100%)** | **0/33 (0%)** | **10/10 (100%)** |

A concrete failure was adding Class X to a rule backed by a genuine quote about classes through IX and Class XI. Literal evidence matched. The revised validator flagged the unsupported grade. These numbers describe **an offline regression suite**. They do not estimate production accuracy or live model hallucination rates. [Benchmark method and limitations](api/ai/benchmark/README.md)

### Historical replay and cloud verification

- The policy engine passed **36/36 attendance-mode checks** and **36/36 evidence checks** across 12 grades and three historical dates.
- Live parent and administrator sign-in, parent role denial on admin routes, profile recovery in a fresh session, and private upload and preview were checked against the AWS candidate.
- In one browser test, the **8,568,360-byte** Circular 1071 upload took **184 seconds** over the test connection. After S3 accepted it, the reviewed preview returned in about **3 seconds**. This was one run, with network upload time measured separately.
- Anonymous requests for a private source PDF returned **403**. A signed download matched the approved original byte for byte.
- Publish, stale-write rejection, and reset were tested against an isolated DynamoDB table. The hosted demo board was preserved during the final browser preview check.

## Fallbacks and operating limits

The hosted candidate uses **reviewed extraction** for approved originals of **1054, 1056, and 1071**. That mode keeps replay results reproducible and supports the full review workflow without live inference.

The optional extraction adapter can use Bedrock, Gemini, or Bedrock with a Gemini fallback. External extraction is opt-in. In fallback mode, Gemini is used only for eligible Bedrock availability failures. A proposal that fails validation is sent for review. Publication always requires an administrator. The hosted release should be described as using reviewed extraction. [Provider configuration](api/.env.example)

## Challenges and what we changed

| Challenge | Response |
| --- | --- |
| Circular 1056 referred to an earlier notice and had a damaged text-layer header. | Preserve verified issuing metadata for the approved original and resolve the earlier circular explicitly. |
| Literal quotations passed even when a proposal assigned the wrong grade or issuing date. | Add semantic checks and replay the labelled cases after each change. |
| Re-reading a large PDF during preview timed out. | Upload directly to S3 and use S3-validated checksum metadata for reviewed previews. |
| Bedrock inference was unavailable during live testing. | Deploy reviewed mode and keep model providers configurable behind the same validation interface. |

## Run locally

Use **Node.js 24** and **npm 11** from the repository root.

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:5173**. The Express API listens on **127.0.0.1:4188**. Local mode uses SQLite. Register a parent, choose **Add a child**, and use a fictional name and class. To create a local administrator, run `npm run admin-invite` and enter the one-time code during registration. Keep the invite private.

For PDF upload and PDF-backed tests, place the approved originals in `data/1054.pdf`, `data/1056.pdf`, and `data/1071.pdf`. The [source list](data/bellproof.json) links to the official documents. PDF files and credentials stay outside Git. Optional local settings are in [API configuration](api/.env.example) and [web configuration](web/.env.example).

| Command | What it checks |
| --- | --- |
| `npm test` | API, engine, intake, and frontend tests |
| `npm run lint` / `npm run build` | Frontend checks and production bundle |
| `npm run evaluate` | Historical grade-level replay |
| `npm run ai:benchmark` | Offline 43-case proposal regression suite |
| `npm run ai:benchmark -- --pdfs` | Replay the benchmark against approved local PDFs |
| `npm run ai:verify --workspace api` | Verify original PDFs without a model call |

## Future scope

- Accept new circulars through a controlled intake flow with extraction, reference matching, source evidence, and administrator resolution of ambiguous rules.
- Evaluate on a held-out set of real circulars across more districts, languages, and scanned formats.
- Add opt-in update notifications and school-specific applicability after pilots with families and school staff.
- Run live provider comparisons once model access is available, and measure reliability and review effort separately from model output quality.

## Team and contributions

| Teammate | Ownership and shipped work | Original work |
| --- | --- | --- |
| **Ayush Pandey** | Express API, AI extraction adapters and semantic validation, AWS infrastructure, and end-to-end integration and verification. | [API and Cedar](https://github.com/Ayush-216/ColDBlooded/commit/f73f694) / [Provider fallback](https://github.com/Ayush-216/ColDBlooded/commit/c43a2c9) / [Lambda deployment](https://github.com/Ayush-216/ColDBlooded/commit/7ee162b) |
| **Ashish** | Reviewed PDF intake, verification of page-grounded source evidence, and historical intake tests. | [Circular intake](https://github.com/Ayush-216/ColDBlooded/commit/e9fa8b3) / [Intake and evidence tests](https://github.com/Ayush-216/ColDBlooded/commit/520f873) |
| **Rishabh** | Temporal policy resolution, grade-level comparisons, inherited references, evidence tracing, and historical replay tests. | [Policy engine](https://github.com/Ayush-216/ColDBlooded/commit/af3c478) / [Evidence tracing](https://github.com/Ayush-216/ColDBlooded/commit/49a8d10) / [Historical tests](https://github.com/Ayush-216/ColDBlooded/commit/0efcc1f) |
| **Sourabh** | React workspace, parent and admin dashboard design, responsive role navigation, and cloud UI polish. His later dashboard work was adapted to the final deployment. | [Dashboards](https://github.com/Ayush-216/ColDBlooded/commit/1e18944) / [UI polish and cloud candidate](https://github.com/Ayush-216/ColDBlooded/commit/94d0114) / [Dashboard integration](https://github.com/Ayush-216/ColDBlooded/commit/14dc655) |
