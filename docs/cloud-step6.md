# BellProof Step 6 cloud candidate

This candidate adds the AWS deployment without replacing the local SQLite
startup path. It is intended for one candidate stack at a time in a shared
account.

## Architecture

- **Amplify Hosting** serves the React build and rewrites unknown paths to
  `index.html`, so `/family` and `/admin` survive refresh and deep links.
- **Cognito** handles parent registration, email confirmation, sign-in,
  password reset, token refresh and sign-out. The post-confirmation trigger
  adds self-registered users only to `parent`. Administrators are created and
  added to `admin` only by `scripts/provision-admin.mjs` using AWS credentials.
- **API Gateway HTTP API** routes `/api/{proxy+}` to Lambda. A Lambda
  authorizer verifies the Cognito **access token** and passes the verified
  subject and group-derived role to Express. Client-supplied roles and user IDs
  are ignored. Cedar then authorizes board, family, preview, publish, reset,
  history and upload actions.
- **Lambda** runs the existing Express API, policy engine and intake rules.
  The local `api/server.js` entry point remains unchanged.
- **DynamoDB** stores family profiles by Cognito subject, the current board,
  revision/audit items, circular metadata, drafts and upload intents.
  Publish/reset use transactions with a current-revision condition; family
  saves use a version condition. Stale writes return `409`.
- **Private S3** stores seeded circulars under `circulars/` and short-lived
  admin uploads under `uploads/<admin-sub>/`. Public access is blocked. The
  browser uploads directly with a five-minute presigned PUT; Lambda verifies
  ownership, expiry, size, content type, PDF signature and the approved
  SHA-256 before creating a draft. Unknown PDFs are rejected and deleted.
- **CloudWatch** receives API Gateway access logs and structured Lambda logs
  containing request ID, method, path, status, duration, role and error code.
  Tokens, passwords, presigned URLs, student names and request bodies are not
  logged.

Reviewed extraction is the default. Bedrock remains behind
`ALLOW_EXTERNAL_EXTRACTION=true`; the deploy script only enables it when
`--enable-external-extraction` is explicitly supplied. Gemini is not enabled
in the cloud template. Do not claim live inference unless it was separately
tested successfully.

## Prerequisites and AWS readiness

Use Node 24, npm 11, AWS CLI v2 and AWS SAM CLI. Place the original team-kit
PDFs at `data/1054.pdf`, `data/1056.pdf` and `data/1071.pdf`; Git ignores them
and the seed step verifies their SHA-256 hashes before upload.

Before provisioning, confirm in the AWS account:

1. The account is activated and the caller can create CloudFormation, IAM,
   Cognito, Lambda, API Gateway, DynamoDB, S3, Amplify, CloudWatch and Budgets
   resources in the chosen region.
2. Credits are unexpired and cover the services above. A previous read-only
   `bellproof` profile check does not prove create permission or credit
   coverage.
3. The region is agreed with the team. The scripts default to `us-east-1`.
4. A budget alert exists, or pass `--budget-email` so the stack creates a
   candidate monthly budget.
5. In a shared account, teammates agree on the candidate name, stack name,
   budget owner and deployment order. Never reuse or reset another
   candidate's stack.

Authenticate with your own temporary AWS credentials, for example an SSO or
otherwise authorized `bellproof` profile. Do not commit credential files or
put secrets in Vite variables.

## Deploy

From the repository root:

```sh
npm ci
npm test
npm run lint
npm run build
npm run cloud:deploy -- --candidate sourabh --region us-east-1 --profile bellproof --budget-email you@example.com
```

Replace `sourabh`, region, profile and email with the agreed candidate values.
The deploy script:

1. checks AWS/SAM CLIs, caller identity and read-only service access;
2. reports visible budgets and warns if none can be confirmed;
3. packages Lambda into `.build/lambda` without PDFs, SQLite files or secrets;
4. deploys `infra/template.yaml` as `bellproof-step6-<candidate>` with
   candidate tags;
5. seeds the three private S3 PDFs and the Circular 1054 DynamoDB board if
   absent;
6. redeploys with the exact Amplify origin for API/S3 CORS;
7. builds the web app with public API/Cognito identifiers and performs an
   Amplify manual deployment;
8. writes non-secret stack outputs to ignored `.bellproof-cloud.json`.

Re-running deployment updates the same candidate stack and does not reset an
existing board. Seed PDFs are overwritten with the same verified bytes.

## Provision an administrator

Set the password only in the environment, never as a command-line argument:

```powershell
$env:BELLPROOF_ADMIN_EMAIL = "admin@example.com"
$env:BELLPROOF_ADMIN_PASSWORD = "<at-least-12-characters>"
npm run cloud:admin
Remove-Item Env:BELLPROOF_ADMIN_PASSWORD
```

```sh
BELLPROOF_ADMIN_EMAIL=admin@example.com \
BELLPROOF_ADMIN_PASSWORD='<at-least-12-characters>' \
npm run cloud:admin
```

Parents register in the Amplify UI. There is no UI path to self-assign the
admin group.

## Cloud API changes

Local routes and board/preview response shapes are preserved where possible.
Cloud authentication and upload differ deliberately:

- Send `Authorization: Bearer <Cognito access token>` and `X-BellProof: 1`.
- `GET /api/session` returns `{username, email, role, binding}` from verified
  claims. `binding` is the Cognito subject and is used only as a React key.
- `POST /api/logout` attempts Cognito global sign-out; the browser also clears
  its local Cognito session.
- `GET /api/family` returns `{version, children}` for the token subject.
  `PUT /api/family` requires the last `version`; stale saves return `409`.
- Admin upload is two steps:

  ```http
  POST /api/uploads
  {"size":8568360,"contentType":"application/pdf"}
  ```

  ```json
  {
    "uploadId": "uuid",
    "uploadUrl": "short-lived-presigned-url",
    "method": "PUT",
    "expiresIn": 300,
    "headers": {"Content-Type": "application/pdf"}
  }
  ```

  PUT the PDF directly to `uploadUrl`, then preview it:

  ```http
  POST /api/preview
  {"uploadId":"uuid"}
  ```

- Sample preview remains `POST /api/preview` with `{"sampleId":"1056"}`.
  Multipart preview is local-only; cloud multipart returns
  `DIRECT_UPLOAD_REQUIRED` so the 8.6 MB Circular 1071 does not pass through
  Lambda's synchronous request path.
- Application errors remain machine-readable `{code, message}`. API Gateway
  itself returns its standard `401` body when the authorizer rejects an
  anonymous or invalid token before Lambda runs.

## Verify

After deployment:

```sh
npm run cloud:verify
```

The verifier creates fresh fictional Cognito users, resets only this
candidate's board, and checks:

1. Amplify URL and `/family`/`/admin` deep links;
2. parent profile persistence across a fresh sign-in, second-parent isolation
   and stale-edit `409`;
3. anonymous/invalid-token denial and parent denial for preview, publish,
   reset, history and upload creation;
4. Circular 1056 preview privacy and publish visibility;
5. direct private-S3 Circular 1071 upload, altered-PDF rejection and anonymous
   S3 denial;
6. double-publish stale `409`, reset to 1054 at a newer revision and old-draft
   invalidation;
7. reviewed extraction mode and CloudWatch logs without tokens, passwords,
   presigned URLs or fictional student names.

It deletes its test users, leaves the candidate board reset to Circular 1054,
writes `.build/step6-verification.json`, and exits non-zero unless every check
passes. Only then report “Step 6 complete and verified” with the branch,
exact commit, Amplify URL, region, extraction mode and check results. Do not
merge into `release-version` before sharing that evidence with the team.

## Cleanup

Confirm the candidate name, then run:

```sh
npm run cloud:cleanup -- --confirm sourabh
```

Cleanup empties the candidate PDF bucket and deletes the candidate
CloudFormation stack, including its Cognito pool, DynamoDB table, Lambda
functions, API, Amplify app and optional budget. Check the SAM-managed
deployment bucket and any retained log groups in the AWS console afterwards.
Do not run cleanup against another teammate's candidate.
