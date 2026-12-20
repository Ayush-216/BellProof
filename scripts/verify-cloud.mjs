import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AdminAddUserToGroupCommand,
  AdminConfirmSignUpCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  SignUpCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  CloudWatchLogsClient,
  FilterLogEventsCommand,
} from '@aws-sdk/client-cloudwatch-logs';
import { awsRequestHandler, cloudOptions, parseArgs, root } from './cloud-common.mjs';

const args = parseArgs();
const options = cloudOptions(args);
const config = options.saved;
const outputs = config.outputs;
if (!outputs?.ApiEndpoint || !outputs?.AmplifyUrl) {
  throw new Error('No deployed candidate config found. Run npm run cloud:deploy first.');
}
process.env.AWS_REGION = options.region;
if (options.profile) process.env.AWS_PROFILE = options.profile;

const cognito = new CognitoIdentityProviderClient({ region: options.region, requestHandler: awsRequestHandler() });
const logs = new CloudWatchLogsClient({ region: options.region, requestHandler: awsRequestHandler() });
const suffix = `${Date.now()}-${randomBytes(3).toString('hex')}`;
const password = `BellProof-${randomBytes(18).toString('base64url')}-1a`;
const users = {
  parent: `bellproof-parent-${suffix}@example.com`,
  parent2: `bellproof-parent2-${suffix}@example.com`,
  admin: `bellproof-admin-${suffix}@example.com`,
};
const tokens = {};
const checks = [];
const secretsToScan = [password];

function record(name, status, detail = '') {
  checks.push({ name, status, detail });
  console.log(`${status.padEnd(7)} ${name}${detail ? ` - ${detail}` : ''}`);
}

async function check(name, operation) {
  try {
    const detail = await operation();
    record(name, 'PASS', detail ?? '');
    return true;
  } catch (error) {
    record(name, 'FAIL', error.message);
    return false;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, { token, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${outputs.ApiEndpoint}${path}`, {
    method,
    headers: {
      Origin: outputs.AmplifyUrl,
      'X-BellProof': '1',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: response.status, data, headers: response.headers };
}

async function signIn(email) {
  const result = await cognito.send(
    new InitiateAuthCommand({
      ClientId: outputs.UserPoolClientId,
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: email, PASSWORD: password },
    }),
  );
  const token = result.AuthenticationResult?.AccessToken;
  assert(token, `No access token returned for ${email}`);
  secretsToScan.push(token);
  return token;
}

async function createAdminCreatedUser(email, group) {
  await cognito.send(
    new AdminCreateUserCommand({
      UserPoolId: outputs.UserPoolId,
      Username: email,
      MessageAction: 'SUPPRESS',
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'email_verified', Value: 'true' },
      ],
    }),
  );
  await cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: outputs.UserPoolId,
      Username: email,
      Password: password,
      Permanent: true,
    }),
  );
  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: outputs.UserPoolId,
      Username: email,
      GroupName: group,
    }),
  );
}

async function setupUsers() {
  // Parent 1 uses the public SignUp API. AdminConfirmSignUp stands in for the
  // emailed code in this automated check and should fire PostConfirmation,
  // which is responsible for adding only the parent group.
  await cognito.send(
    new SignUpCommand({
      ClientId: outputs.UserPoolClientId,
      Username: users.parent,
      Password: password,
      UserAttributes: [{ Name: 'email', Value: users.parent }],
    }),
  );
  await cognito.send(
    new AdminConfirmSignUpCommand({ UserPoolId: outputs.UserPoolId, Username: users.parent }),
  );
  await createAdminCreatedUser(users.parent2, 'parent');
  await createAdminCreatedUser(users.admin, 'admin');
  // Group membership can take a moment to appear in newly issued tokens.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  tokens.parent = await signIn(users.parent);
  tokens.parent2 = await signIn(users.parent2);
  tokens.admin = await signIn(users.admin);
}

async function cleanupUsers() {
  for (const email of Object.values(users)) {
    try {
      await cognito.send(
        new AdminDeleteUserCommand({ UserPoolId: outputs.UserPoolId, Username: email }),
      );
    } catch {
      // Best effort: verification results are more important than test-user cleanup.
    }
  }
}

let baselineRevision;
try {
  await check('Fresh Cognito parent/admin users can sign in', setupUsers);

  await check('1. Amplify HTTPS URL and deep links load', async () => {
    for (const path of ['/', '/family', '/admin']) {
      const response = await fetch(`${outputs.AmplifyUrl}${path}`);
      const body = await response.text();
      assert(response.ok, `${path} returned HTTP ${response.status}`);
      assert(body.includes('<div id="root">'), `${path} did not return the SPA shell`);
    }
    return outputs.AmplifyUrl;
  });

  await check('Admin reset establishes Circular 1054 baseline', async () => {
    const reset = await api('/reset', { token: tokens.admin, method: 'POST', body: {} });
    assert(reset.status === 200, `reset returned ${reset.status}: ${JSON.stringify(reset.data)}`);
    assert(reset.data.asOf === '2025-12-13', `reset asOf was ${reset.data.asOf}`);
    baselineRevision = reset.data.revision;
    return `revision ${baselineRevision}`;
  });

  await check('2. Parent profiles persist, stay isolated and reject stale edits', async () => {
    const children = [{ id: 'verify-child', name: 'Fictional Verify', grade: 3 }];
    const saved = await api('/family', {
      token: tokens.parent,
      method: 'PUT',
      body: { version: 0, children },
    });
    assert(saved.status === 200, `save returned ${saved.status}`);
    const freshToken = await signIn(users.parent);
    const loaded = await api('/family', { token: freshToken });
    assert(loaded.data.version === 1, `fresh session version was ${loaded.data.version}`);
    assert(loaded.data.children[0].name === 'Fictional Verify', 'fresh session did not see profile');
    const other = await api('/family', { token: tokens.parent2 });
    assert(other.data.children === null, 'second parent could see first parent profile');
    const stale = await api('/family', {
      token: tokens.parent,
      method: 'PUT',
      body: { version: 0, children },
    });
    assert(stale.status === 409, `stale save returned ${stale.status}`);
  });

  await check('3. Anonymous, invalid-token and parent admin actions are denied', async () => {
    assert((await api('/board')).status === 401, 'anonymous board was not 401');
    const invalid = await api('/board', { token: 'invalid.token.value' });
    assert([401, 403].includes(invalid.status), `invalid token returned ${invalid.status}`);
    const attempts = [
      ['/preview', 'POST', { sampleId: '1056' }],
      ['/publish', 'POST', { draftId: '00000000-0000-4000-8000-000000000000', baseRevision: baselineRevision }],
      ['/reset', 'POST', {}],
      ['/history', 'GET', undefined],
      ['/uploads', 'POST', { size: 10, contentType: 'application/pdf' }],
    ];
    for (const [path, method, body] of attempts) {
      const result = await api(path, { token: tokens.parent, method, body });
      assert(result.status === 403, `parent ${method} ${path} returned ${result.status}`);
    }
  });

  let draft1056;
  await check('4. Preview 1056 is private until admin publishes it', async () => {
    const preview = await api('/preview', {
      token: tokens.admin,
      method: 'POST',
      body: { sampleId: '1056' },
    });
    assert(preview.status === 200, `preview returned ${preview.status}: ${JSON.stringify(preview.data)}`);
    draft1056 = preview.data;
    const parentBefore = await api('/board', { token: tokens.parent });
    assert(parentBefore.data.revision === baselineRevision, 'parent saw preview before publish');
    const published = await api('/publish', {
      token: tokens.admin,
      method: 'POST',
      body: { draftId: draft1056.draftId, baseRevision: baselineRevision },
    });
    assert(published.status === 200, `publish returned ${published.status}`);
    const parentAfter = await api('/board', { token: tokens.parent });
    assert(parentAfter.data.revision === baselineRevision + 1, 'parent did not see new revision');
    assert(parentAfter.data.asOf === '2025-12-15', 'parent did not see Circular 1056 date');
  });

  await check('5. Original 1071 uploads directly to private S3; altered PDF and anonymous S3 are rejected', async () => {
    const bytes = readFileSync(join(root, 'data', '1071.pdf'));
    const upload = await api('/uploads', {
      token: tokens.admin,
      method: 'POST',
      body: { size: bytes.length, contentType: 'application/pdf' },
    });
    assert(upload.status === 201, `upload intent returned ${upload.status}`);
    secretsToScan.push(upload.data.uploadUrl);
    const put = await fetch(upload.data.uploadUrl, {
      method: 'PUT',
      headers: upload.data.headers,
      body: bytes,
    });
    assert(put.ok, `direct S3 PUT returned ${put.status}`);
    const preview = await api('/preview', {
      token: tokens.admin,
      method: 'POST',
      body: { uploadId: upload.data.uploadId },
    });
    assert(preview.status === 200, `1071 preview returned ${preview.status}: ${JSON.stringify(preview.data)}`);
    const published = await api('/publish', {
      token: tokens.admin,
      method: 'POST',
      body: { draftId: preview.data.draftId, baseRevision: baselineRevision + 1 },
    });
    assert(published.status === 200, `1071 publish returned ${published.status}`);

    const altered = Buffer.from(bytes);
    altered[altered.length - 10] ^= 1;
    const badUpload = await api('/uploads', {
      token: tokens.admin,
      method: 'POST',
      body: { size: altered.length, contentType: 'application/pdf' },
    });
    secretsToScan.push(badUpload.data.uploadUrl);
    const badPut = await fetch(badUpload.data.uploadUrl, {
      method: 'PUT',
      headers: badUpload.data.headers,
      body: altered,
    });
    assert(badPut.ok, `altered direct S3 PUT returned ${badPut.status}`);
    const badPreview = await api('/preview', {
      token: tokens.admin,
      method: 'POST',
      body: { uploadId: badUpload.data.uploadId },
    });
    assert(badPreview.status === 422, `altered preview returned ${badPreview.status}`);

    const anonymous = await fetch(
      `https://${outputs.PdfBucketName}.s3.${options.region}.amazonaws.com/circulars/1071.pdf`,
    );
    assert([401, 403].includes(anonymous.status), `anonymous S3 read returned ${anonymous.status}`);
  });

  await check('6. Two drafts cannot both publish; reset restores 1054 and invalidates old drafts', async () => {
    const reset = await api('/reset', { token: tokens.admin, method: 'POST', body: {} });
    assert(reset.status === 200 && reset.data.asOf === '2025-12-13', 'reset did not restore 1054');
    const revision = reset.data.revision;
    const first = await api('/preview', {
      token: tokens.admin,
      method: 'POST',
      body: { sampleId: '1056' },
    });
    const second = await api('/preview', {
      token: tokens.admin,
      method: 'POST',
      body: { sampleId: '1056' },
    });
    assert(first.status === 200 && second.status === 200, 'could not create two drafts');
    const publishFirst = await api('/publish', {
      token: tokens.admin,
      method: 'POST',
      body: { draftId: first.data.draftId, baseRevision: revision },
    });
    assert(publishFirst.status === 200, `first publish returned ${publishFirst.status}`);
    const publishSecond = await api('/publish', {
      token: tokens.admin,
      method: 'POST',
      body: { draftId: second.data.draftId, baseRevision: revision },
    });
    assert(publishSecond.status === 409, `stale publish returned ${publishSecond.status}`);
    const resetAgain = await api('/reset', { token: tokens.admin, method: 'POST', body: {} });
    assert(resetAgain.data.revision > publishFirst.data.revision, 'reset did not create newer revision');
    assert(resetAgain.data.asOf === '2025-12-13', 'second reset did not restore 1054');
    const oldDraft = await api('/publish', {
      token: tokens.admin,
      method: 'POST',
      body: { draftId: second.data.draftId, baseRevision: revision },
    });
    assert(oldDraft.status === 409, `old draft after reset returned ${oldDraft.status}`);
  });

  await check('7. CloudWatch logs are actionable, reviewed mode is used and secrets are absent', async () => {
    assert(config.extractionMode === 'reviewed', `extraction mode was ${config.extractionMode}`);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    const startTime = Date.now() - 30 * 60 * 1000;
    const groups = [outputs.ApiLogGroupName, outputs.ApiAccessLogGroupName].filter(Boolean);
    let messages = '';
    for (const logGroupName of groups) {
      const result = await logs.send(
        new FilterLogEventsCommand({ logGroupName, startTime, limit: 200 }),
      );
      messages += `\n${(result.events ?? []).map((event) => event.message).join('\n')}`;
    }
    assert(messages.includes('http_request') || messages.includes('requestId'), 'no request logs found');
    for (const secret of secretsToScan.filter(Boolean)) {
      assert(!messages.includes(secret), 'sensitive value appeared in CloudWatch logs');
    }
    assert(!messages.includes('Fictional Verify'), 'student name appeared in CloudWatch logs');
    return `${groups.length} log groups scanned`;
  });
} finally {
  await cleanupUsers();
  mkdirSync(join(root, '.build'), { recursive: true });
  const report = {
    candidate: options.candidate,
    stackName: options.stackName,
    region: options.region,
    amplifyUrl: outputs.AmplifyUrl,
    apiEndpoint: outputs.ApiEndpoint,
    extractionMode: config.extractionMode,
    verifiedAt: new Date().toISOString(),
    checks,
  };
  writeFileSync(join(root, '.build', 'step6-verification.json'), `${JSON.stringify(report, null, 2)}\n`);
}

const failed = checks.filter((entry) => entry.status !== 'PASS');
console.log(`\nStep 6 verification: ${checks.length - failed.length}/${checks.length} PASS`);
if (failed.length) process.exit(1);
console.log('Step 6 complete and verified.');
