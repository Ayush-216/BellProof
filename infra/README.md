# BellProof Cognito candidate

The local app uses SQLite accounts by default. Set the cloud auth variables below to test the Cognito user pool with the local replay. The cloud family store and public API Gateway/Amplify deployment are later steps. Use fictional identities for the replay.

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

The API requires a Cognito access token for the configured pool and client. `GET /api/session` returns the verified account and role. Cedar checks the server's role for board, preview, publish, reset and history. The browser cannot grant roles. The authenticated subject is in `res.locals.user.subject` for the DynamoDB family adapter in Step 6.3. Cloud family profiles require that adapter. Local profile storage still uses its existing account path.

Verify a parent can read the board and receives 403 for admin endpoints; verify an invited administrator can preview. An expired token or token for another client must return 401. Access tokens last five minutes. A previously issued token can remain usable until its expiry if a role changes or a user signs out.

For a hosted candidate, supply its HTTPS callback and logout URLs as stack parameters and configure the final API base URL. To clean up an unused candidate, delete its dedicated CloudFormation stack after checking whether its pool contains accounts you intend to keep.
