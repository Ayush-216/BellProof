# BellProof validator benchmark

Run from `api` with Node 24 and development dependencies installed.

```sh
npm run ai:benchmark
npm run ai:benchmark -- --pdfs
npm run --silent ai:benchmark -- --json
```

The default run needs no credentials, PDFs or network. Add `--pdfs` to use the hash-checked first pages of `data/1054.pdf`, `1056.pdf` and `1071.pdf` from the team kit. The loader adds the verified ID and date for 1056 because of its damaged header. Both modes check each selected quotation against its source. The JSON option includes each decision and review reason. Use `npm test` for the regression assertions.

## What we measured

We replayed the same 43 hand-labelled proposals through both stages. Twenty proposals use the three historical Delhi circulars with labels from [the reviewed examples](../../../handoff/examples/documents.json). The default run uses excerpts with normalized headers. The other 23 use invented sources. We intentionally changed scopes, dates, references, modes and evidence in some proposals. The injection case simulates a model following a malicious instruction. It does not test a live model's resistance to injection.

| Validator | Flagged for review out of 33 unsafe proposals | Accepted unsafe proposals | Correct proposals sent to review |
| --- | ---: | ---: | ---: |
| Schema and literal evidence | 8 | 25 | 0 of 10 |
| Initial semantic checks at 410d20d | 32 | 1 | 1 of 10 |
| Revised shared validator | 33 | 0 | 0 of 10 |

The first semantic run accepted the date of an earlier circular cited by 1056 and rejected a valid grade range written in words. We repaired both checks on this same set. These figures describe a regression suite with repeated sources. They cannot estimate production accuracy or a model hallucination rate. All proposals still require an administrator before publication.

## Reading the scores

- False acceptance divides unsafe proposals passed by all proposals requiring review. False review divides correct proposals flagged by all correct proposals.
- Grade precision and recall count each grade once per proposal. Mode accuracy uses all expected grades, counting omissions as errors. Reference accuracy uses expected inherited grades and requires the correct mode and reference.
- Literal grounding counts rule quotations found on their cited page. A real quotation can still support a different grade.
- The four review-only documents have no definitive gold grade map and contribute only to review metrics. The quality table pools counts across the remaining proposals. Each accepted subset has its own denominator. Filtering a proposal does not correct its contents.

To inspect a concrete failure, find `1054/added X` in the JSON. The source covers grades through IX plus XI. Adding X preserves the genuine quote, so literal checks pass. The shared verifier flags the unsupported grade.
