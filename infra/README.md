# BellProof Cognito candidate

The local app uses SQLite accounts by default. Set the cloud auth variables below to test the Cognito user pool with the local replay. The public API Gateway deployment is documented below. Amplify hosts the cloud frontend. Use fictional identities for the replay.

## Deploy the candidate pool

Use a deployment principal authorized for the Cognito resources and the CloudFormation stack. Choose a unique lowercase hosted domain prefix.

```bash
aws cloudformation create-stack \
  --profile bellproof-deploy --region us-east-1 \
  --template-body file://infra/cognito.yaml --stack-name bellproof-auth-candidate \
  --parameters ParameterKey=HostedLoginPrefix,ParameterValue=YOUR-UNIQUE-PREFIX \
  --tags Key=Project,Value=BellProof Key=Stage,Value=candidate
aws cloudformation wait stack-create-complete \
  --profile bellproof-deploy --region us-east-1 --stack-name bellproof-auth-candidate
aws cloudformation describe-stacks \
  --profile bellproof-deploy --region us-east-1 \
  --stack-name bellproof-auth-candidate --query 'Stacks[0].Outputs'
```

The template creates a Lite user pool, public browser app client, hosted sign-in domain and an unprivileged-by-default group mapping. Administrators must be explicitly added to **BellProofAdmins** by an authorized operator. Parents register in hosted sign-in and verify their email. Re-sign in after a group change to fetch new claims.

## Test the app from localhost

Set these server settings in `api/.env` or in the server process environment.

```dotenv
AUTH_MODE=cognito
COGNITO_USER_POOL_ID=<UserPoolId>
COGNITO_CLIENT_ID=<ClientId>
```

Set these public frontend settings in `web/.env.local`.

```dotenv
VITE_AUTH_MODE=cognito
VITE_COGNITO_ISSUER=<Issuer>
VITE_COGNITO_DOMAIN=<HostedDomainUrl>
VITE_COGNITO_CLIENT_ID=<ClientId>
```

Start with `npm run dev` from the root and visit `http://localhost:5173/`. The default Cognito callback and logout URLs use localhost exactly. Use a separate browser profile for each account. BellProof renders the password form and uses Cognito SRP through the AWS browser SDK. Parent registration and email confirmation use the same Cognito browser SDK. The AWS-hosted alternatives and password recovery use the authorization-code flow with PKCE.

The API requires a Cognito access token for the configured pool and client. `GET /api/session` returns the verified account and role. Cedar checks the server's role for board, preview, publish, reset and history. The browser cannot grant roles. The authenticated subject is in `res.locals.user.subject` for the DynamoDB family adapter in Step 6.3. To enable the DynamoDB family adapter, follow the data store setup below. Local profile storage still uses its existing account path.

Verify a parent can read the board and receives 403 for admin endpoints; verify an invited administrator can preview. An expired token or token for another client must return 401. Access tokens last five minutes. A previously issued token can remain usable until its expiry if a role changes or a user signs out.

For a hosted candidate, supply its HTTPS callback and logout URLs as stack parameters and configure the final API base URL. To clean up an unused candidate, delete its dedicated CloudFormation stack after checking whether its pool contains accounts you intend to keep.

## DynamoDB candidate data store

Cloud accounts use DynamoDB for the advisory replay and family profiles. Local SQLite remains the default. Start with an empty cloud table. Copying local password data, profiles, and drafts is outside the cloud setup.

```bash
aws cloudformation create-stack \
  --profile bellproof-deploy --region us-east-1 \
  --template-body file://infra/dynamo.yaml --stack-name bellproof-data-candidate \
  --tags Key=Project,Value=BellProof Key=Stage,Value=candidate
aws cloudformation wait stack-create-complete \
  --profile bellproof-deploy --region us-east-1 --stack-name bellproof-data-candidate
```

Add `STORE_MODE=dynamodb` and `DYNAMODB_TABLE=BellProofCandidate` to the API environment alongside the Cognito configuration. Use an AWS role for the hosted runtime. For local verification against AWS, set `AWS_PROFILE=bellproof-deploy` and `AWS_REGION=us-east-1` in the terminal. The first successful start initializes Circular 1054 transactionally. No seed command is needed.

- `REPLAY/HEAD` supplies the current board and revision. Immutable `REPLAY/REV#...` items retain the document and audit event. Each revision carries its reset boundary, so historical resolution follows the correct replay.
- `DRAFT#.../DRAFT` records the verified admin subject and base revision. Drafts expire after one hour. The API rejects expired drafts before DynamoDB's asynchronous TTL cleanup.
- `FAMILY#<subject>/PROFILE` holds that Cognito subject's children and edit version. Requests cannot name another subject. The initial version is zero and the first save requires the item to be absent.

Publication and reset commit the replacement board and immutable audit record in a single transaction. Publication checks the draft owner, expiry, and expected revision. A contested profile version or stale draft returns 409. Runtime IAM needs GetItem, PutItem, Query, and ConditionCheckItem on the one candidate table.

### Test the transactions

Run the integration suite only against a fresh, isolated table named `BellProofCandidateCheck`. For an AWS check, deploy the template as `bellproof-data-check` with `ParameterKey=TableName,ParameterValue=BellProofCandidateCheck`. After verifying the results, delete that disposable stack. Keep the candidate stack for the next step.

```bash
AWS_PROFILE=bellproof-deploy AWS_REGION=us-east-1 DYNAMODB_INTEGRATION=1 \
  node --test api/database/dynamo.integration.test.js
```

For DynamoDB Local, start an in-memory emulator and set `DYNAMODB_TEST_ENDPOINT=http://127.0.0.1:5193` in addition to `DYNAMODB_INTEGRATION=1`. The suite creates its check table on the loopback emulator. Restart the emulator before rerunning this test.

## Private S3 documents

Deploy `infra/s3.yaml` as `bellproof-docs-candidate` in us-east-1 using the deployment profile. The stack outputs the bucket name. The bucket blocks public access, requires TLS, uses S3-managed encryption, and expires objects under staging/ after one day. It allows the browser origin `http://localhost:5173` by default. Set the BrowserOrigin parameter to the hosted HTTPS origin during Amplify integration.

Seed the approved PDFs from the trusted team kit (1054, 1056, and 1071 under data/). The seeder verifies each local digest, uploads with an S3 SHA-256 checksum, and refuses to overwrite an existing object. Already-present objects must match the approved checksum.

```bash
AWS_PROFILE=bellproof-deploy AWS_REGION=us-east-1 \
  S3_DOCUMENT_BUCKET=YOUR_STACK_OUTPUT npm run documents:seed --workspace api
```

Set API `PDF_MODE=s3` and `S3_DOCUMENT_BUCKET` alongside Cognito and DynamoDB configuration. Set `VITE_PDF_MODE=s3` in the frontend. Keep the API and browser modes aligned. Default local mode retains the existing multipart preview and source links.

- Admins send JSON `{size, sha256}` with a byte count and a base64-encoded SHA-256 digest to `POST /api/uploads`. The API returns an upload ID, a presigned POST URL and exact form fields. The browser adds those fields and the file, last, to a multipart form **sent directly to S3**. It omits app cookies and API authorization headers.
- After S3 returns 204, send JSON `{uploadId}` to `POST /api/preview`. The server reconstructs the key from the verified Cognito subject and upload ID. No caller can supply a bucket, key, URL or owner. The upload grant expires in five minutes, and the object is eligible for preview for up to 15 minutes. S3 must validate the signed SHA-256 against the uploaded bytes. Reviewed preview checks the checksum S3 returns against the approved originals without downloading the PDF. Explicitly enabled AI extraction still loads and validates the bytes.
- `GET /api/sources/:sampleId` requires a parent or admin session. It checks the stored checksum and returns a signed attachment link that expires in two minutes. Treat the returned link and upload form as bearer grants. Avoid logging them.
- The Lambda runtime needs read access to official/ and read/write access to staging/ in this bucket, with bucket-level ListBucket for missing-object responses. The separate provisioning principal seeds official/ and may remove test staging objects. The runtime does not need to write official/ or change bucket configuration.

For teardown, first confirm that the candidate bucket contains only data approved for removal. Empty it explicitly before deleting the stack. Keep the source PDFs and credentials outside Git.

## Lambda and API Gateway candidate

Build the deployment ZIP with Node 24 and npm.

```bash
npm ci
npm run package:lambda
```

The packager installs production dependencies in a temporary directory, checks that the entry point imports, and saves `dist/lambda/bellproof-api.zip`. It includes the tracked policy rules and reviewed document fixture. The Lambda uses reviewed extraction and S3 checksums, so the local PDF parser is excluded from the archive. Environment files, SQLite databases, and raw PDFs stay outside the package.

A scoped deployment principal needs permission to create the BellProof API stack, upload the artifact, and pass the dedicated Lambda execution role. The runtime role should trust only Lambda and have access to the one DynamoDB table, the BellProof PDF prefixes, and the candidate log group. Cloud deployment runs reviewed extraction. The local server retains both reviewed and explicitly enabled external extraction.

Upload the ZIP to the existing private document bucket using a key of `deployment/<zip-sha256>.zip`. Deploy `infra/api.yaml` as `bellproof-api-candidate` using the following parameters.

| Parameter | Value |
| --- | --- |
| CodeBucket | BucketName output from the S3 stack |
| ArtifactKey | Digest-addressed key of the ZIP in that bucket |
| RuntimeRoleArn | ARN of the dedicated Lambda role |
| UserPoolId and UserPoolClientId | Cognito stack outputs |
| DynamoTableName | BellProofCandidate by default |
| BrowserOrigin | http://localhost:5173 for local smoke tests, then the exact Amplify HTTPS origin |

After the stack reaches CREATE_COMPLETE, create the untagged default stage using the ApiId output. The scoped candidate permissions allow stage creation without adding API Gateway tagging access.

```bash
aws apigatewayv2 create-stage --profile bellproof-deploy --region us-east-1 \
  --api-id YOUR_API_ID --stage-name '$default' --auto-deploy
```

For teardown, delete that CLI-created stage before deleting the API stack.

The API stack outputs `ApiUrl`. Set `VITE_API_BASE_URL` to `ApiUrl/api` for frontend smoke tests. Keep Cognito and S3 browser settings enabled as described above. API Gateway serves CORS preflight, exposes `GET /api/health`, and requires a Cognito access token with either the hosted openid scope or the aws.cognito.signin.user.admin scope issued by direct user-pool sign-in. The API validates access tokens again and applies Cedar to the verified role. Native Cognito console accounts and IAM developer identities are separate.

Lambda writes route, request ID, and status to `/aws/lambda/bellproof-api-candidate` with seven-day retention. Test health, invalid tokens, parent board and family reads, denied admin actions, signed evidence links, and an admin preview. Use fictional accounts and keep the candidate board unchanged during the smoke test.

## Amplify Hosting candidate

Use an Amplify Hosting WEB app with a manual deployment branch. Add HTTP 200 rewrites for /auth/callback, /family, and /admin to /index.html. Set the Cognito CallbackUrl to the Amplify origin plus /auth/callback and LogoutUrl to the origin plus a trailing slash. Set BrowserOrigin to the exact HTTPS origin in the S3 and API stacks.

Build from the repository root with the public configuration below. Use the auth and API CloudFormation outputs for the values in angle brackets.

```env
VITE_API_MODE=http
VITE_API_BASE_URL=<ApiUrl>/api
VITE_AUTH_MODE=cognito
VITE_COGNITO_ISSUER=<Issuer>
VITE_COGNITO_DOMAIN=<HostedDomainUrl>
VITE_COGNITO_CLIENT_ID=<ClientId>
VITE_PDF_MODE=s3
```

Run npm run build and package the contents of web/dist with index.html at the ZIP root and forward slashes in asset paths. Upload the archive to the Amplify branch and verify that the hosted HTML and JavaScript assets load. Sign in as a fictional parent and administrator in separate browser sessions. Check profile persistence, the parent access boundary, an approved PDF upload and preview, and a signed evidence download. Run publish and reset checks on an isolated replay to keep the demo board available for recording.
