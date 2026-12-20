import { openStore } from './database/store.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from './app.js';
import { createCognitoIdentity } from './cognito.js';
import { createLambdaHandler } from './lambda.js';

function request(path, method = 'GET', body, headers = {}) {
  const routeKey = method + ' ' + path;
  return {
    version: '2.0',
    routeKey,
    rawPath: path,
    rawQueryString: '',
    headers: { host: 'candidate.example.invalid', ...headers },
    requestContext: {
      apiId: 'candidate',
      requestId: 'test-request',
      stage: '$default',
      routeKey,
      domainName: 'candidate.example.invalid',
      http: { path, method, sourceIp: '127.0.0.1', protocol: 'HTTP/1.1' },
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    isBase64Encoded: false,
  };
}

test('Lambda accepts API Gateway v2 requests and retains verified Cedar permissions', async () => {
  let builds = 0;
  const adapter = createLambdaHandler(async () => {
    builds++;
    const identity = createCognitoIdentity({
      userPoolId: 'us-east-1_Example',
      clientId: 'fixture',
      verifier: {
        async verify(token) {
          if (token === 'fixture.parent.access') return { sub: 'family', username: 'family' };
          throw new Error('Invalid credentials');
        },
      },
    });
    return createApp({ identity, readBoard: () => ({ revision: 1 }), source: 'dynamodb' });
  });
  const context = { awsRequestId: 'adapter-test' };
  const health = await adapter(request('/api/health'), context);
  assert.equal(health.statusCode, 200);
  assert.deepEqual(JSON.parse(health.body), { status: 'ok' });
  assert.equal((await adapter(request('/api/board'), context)).statusCode, 401);
  const headers = {
    authorization: 'Bearer fixture.parent.access',
    'content-type': 'application/json',
  };
  const board = await adapter(request('/api/board', 'GET', undefined, headers), context);
  assert.equal(board.statusCode, 200);
  assert.equal(board.headers['x-board-source'], 'dynamodb');
  const deny = await adapter(
    request('/api/preview', 'POST', { sampleId: '1056' }, headers),
    context,
  );
  assert.equal(deny.statusCode, 403);
  assert.equal(builds, 1);
});

test('Lambda decodes authorized v2 JSON on the normal preview route and enforces the body limit', async (t) => {
  const store = openStore(':memory:');
  t.after(store.close);
  const handler = createLambdaHandler(async () =>
    createApp({
      store,
      identity: (_req, res, next) => {
        res.locals.user = { role: 'admin', username: 'fixture-admin', subject: 'fixture-admin' };
        next();
      },
    }),
  );
  const headers = { 'content-type': 'application/json' };
  const event = request('/api/preview', 'POST', { sampleId: '1056' }, headers);
  const base64 = {
    ...event,
    isBase64Encoded: true,
    body: Buffer.from(event.body).toString('base64'),
  };
  const response = await handler(base64, { awsRequestId: 'adapter-body-test' });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).document.id, '1056');
  const invalid = await handler({ ...event, body: '{' }, { awsRequestId: 'adapter-body-test' });
  assert.equal(invalid.statusCode, 400);
  const oversized = await handler(
    { ...event, body: 'x'.repeat(8193) },
    { awsRequestId: 'adapter-body-test' },
  );
  assert.equal(oversized.statusCode, 413);
  assert.equal(store.readBoard().revision, 1);
});
