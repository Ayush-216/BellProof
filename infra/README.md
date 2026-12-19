# BellProof Cognito candidate

The local app uses SQLite accounts by default. Set the cloud auth variables below to test the Cognito user pool with the local replay. The public API Gateway and Amplify deployment are later steps. Use fictional identities for the replay.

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

Start with `npm run dev` from the root and visit `http://localhost:5173/`. The default Cognito callback and logout URLs use localhost exactly. Use a separate browser profile for each account. The hosted sign-in requires the authorization-code flow with PKCE.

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
