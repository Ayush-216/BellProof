# Administrator verification reports

Use Node 24 from the api folder. The offline viewer replays constructed proposals. It never calls a model, approves a draft or publishes a decision.

```sh
npm run --silent ai:reports -- --html > verification.html
npm run --silent ai:reports -- --json > verification.json
```

Add `--pdfs` to either command to use the hash-checked PDFs in the team kit. The default uses excerpts with normalized headers. The 1056 PDF has a manually supplied header. The viewer groups repeated findings for readability and JSON retains one entry per affected grade. Try `1054/added X` and `1056/year as reference` in the selector.

## Server integration

The default inference call still returns the original proposal. For an authorized administrator, use the optional response shape below. Both providers use the same validation and cache.

```js
const { proposal, report } = await inferRules({ pages, withReport: true })
```

Validation failures still throw with code `REVIEW_REQUIRED`. Read `error.report` explicitly in an admin handler. It is non-enumerable to avoid accidental serialization. Failures before a proposal exists, such as upstream outages or invalid model JSON, can lack a report. Treat these as blocked. In reviewed mode there is no live adapter.

Use `inspectProposal(candidate, pages)` from `validation.js` for an existing candidate. It returns a null proposal on rejection. A proposal contains the original schema only. The report fields are described below.

- `version`, proposed `circularId` and `date`, optional parsed `header` with a supplied flag, and a status. VERIFIED_FOR_REVIEW still requires an administrator. REVIEW_REQUIRED blocks use of the candidate.
- `checks` with pass, fail, not_checked and not_applicable. Text presence and issuing header agreement are separate. An unrecognized header is not_checked. A grade scope mismatch can prevent complete comparison of other fields.
- `evidence` lists proposed rules with one-based rule and page numbers. A quote is null if it cannot be matched. A literal match alone does not establish semantic support.
- `findings` include a stable code, check, readable message and relevant grade, page or rule. For grade differences compare expected and proposed values. An absent rule is null. Expected excerpts are limited to 450 characters.

Keep reports in the admin workflow because they include document text. Render text as plain text. The source parser recognizes a limited set of English directives. A checked reference identifies the cited number only. Resolving its policy history belongs to the separate policy engine.

The server intake adapter in intake.js adds checks.intake after the final historical evidence check. A failed check sets REVIEW_REQUIRED and appends INTAKE_REJECTED. Use document.method for the actual provider. See [intake instructions](../../intake/README.md#server-intake).
