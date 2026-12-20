import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import request from 'supertest';
import { createAdminRoutes } from './admin.js';
import { createIntake } from './ai/intake.js';
import { createApp } from './app.js';
import {
  cloudIdentity,
  createAuthorizer,
  createPostConfirmation,
  roleFromClaims,
} from './cloud/auth.js';
import { createDynamoStore } from './cloud/dynamo.js';
import { createCloudUploads } from './cloud/uploads.js';
import { createHandler } from './lambda.js';
import { getCurrentInvoke } from '@vendia/serverless-express';

const pdf = (id) => readFileSync(new URL(`../data/${id}.pdf`, import.meta.url));
const clone = (value) => structuredClone(value);

function conditionalError() {
  const error = new Error('conditional failed');
  error.name = 'TransactionCanceledException';
  return error;
}

function fakeDynamo() {
  let items = new Map();
  const key = ({ PK, SK }) => `${PK}|${SK}`;

  function condition(input, item) {
    const expression = input.ConditionExpression;
    if (!expression) return;
    const values = input.ExpressionAttributeValues ?? {};
    if (expression.includes('attribute_not_exists(PK)') && item && !expression.includes('OR')) {
      throw conditionalError();
    }
    if (expression.includes('revision = :')) {
      const expected = values[':baseRevision'] ?? values[':expectedRevision'];
      if (item?.revision !== expected) throw conditionalError();
    }
    if (expression.includes('#version = :expectedVersion')) {
      const versionMatches = item?.version === values[':expectedVersion'];
      if (expression.includes('attribute_not_exists(PK) OR')) {
        if (item && !versionMatches) throw conditionalError();
      } else if (!versionMatches) throw conditionalError();
    }
  }

  function apply(command, map) {
    const input = command.input;
    const name = command.constructor.name;
    if (name === 'GetCommand') {
      const item = map.get(key(input.Key));
      return { Item: item ? clone(item) : undefined };
    }
    if (name === 'PutCommand') {
      condition(input, map.get(key(input.Item)));
      map.set(key(input.Item), clone(input.Item));
      return {};
    }
    if (name === 'QueryCommand') {
      const values = input.ExpressionAttributeValues;
      let rows = [...map.values()].filter((item) => item.PK === values[':pk']);
      if (values[':prefix']) rows = rows.filter((item) => item.SK.startsWith(values[':prefix']));
      if (values[':from']) {
        rows = rows.filter((item) => item.SK >= values[':from'] && item.SK <= values[':to']);
      }
      return { Items: clone(rows.sort((a, b) => a.SK.localeCompare(b.SK))) };
    }
    if (name === 'UpdateCommand') {
      const existing = map.get(key(input.Key));
      condition(input, existing);
      const item = existing ? clone(existing) : { ...input.Key };
      const values = input.ExpressionAttributeValues ?? {};
      const names = input.ExpressionAttributeNames ?? {};
      const assignments = input.UpdateExpression.replace(/^SET /, '').split(', ');
      for (const assignment of assignments) {
        const [rawField, valueName] = assignment.split(' = ');
        const field = names[rawField] ?? rawField;
        item[field] = clone(values[valueName]);
      }
      map.set(key(input.Key), item);
      return { Attributes: clone(item) };
    }
    throw new Error(`Unexpected Dynamo command ${name}`);
  }

  return {
    items,
    async send(command) {
      if (command.constructor.name !== 'TransactWriteCommand') return apply(command, items);
      const next = new Map([...items].map(([entryKey, item]) => [entryKey, clone(item)]));
      for (const entry of command.input.TransactItems) {
        const [kind, input] = Object.entries(entry)[0];
        if (kind === 'ConditionCheck') {
          condition(input, next.get(key(input.Key)));
        } else {
          const Command = { Put: 'PutCommand', Update: 'UpdateCommand' }[kind];
          apply({ constructor: { name: Command }, input }, next);
        }
      }
      items = next;
      this.items = items;
      return {};
    },
  };
}

function fakeS3(objects) {
  const deleted = [];
  return {
    deleted,
    async send(command) {
      const { Bucket, Key } = command.input;
      assert.equal(Bucket, 'private-bucket');
      const name = command.constructor.name;
      if (name === 'DeleteObjectCommand') {
        deleted.push(Key);
        objects.delete(Key);
        return {};
      }
      const object = objects.get(Key);
      if (!object) {
        const error = new Error('not found');
        error.name = 'NoSuchKey';
        throw error;
      }
      if (name === 'HeadObjectCommand') {
        return { ContentLength: object.bytes.length, ContentType: object.contentType };
      }
      if (name === 'GetObjectCommand') {
        return { Body: object.bytes, ContentLength: object.bytes.length };
      }
      throw new Error(`Unexpected S3 command ${name}`);
    },
  };
}

async function cloudFixture() {
  const dynamo = fakeDynamo();
  const store = createDynamoStore({ tableName: 'bellproof-test', send: dynamo.send.bind(dynamo) });
  await store.seedBoard();
  const objects = new Map([
    ['circulars/1054.pdf', { bytes: pdf('1054'), contentType: 'application/pdf' }],
    ['circulars/1056.pdf', { bytes: pdf('1056'), contentType: 'application/pdf' }],
    ['circulars/1071.pdf', { bytes: pdf('1071'), contentType: 'application/pdf' }],
  ]);
  const s3 = fakeS3(objects);
  const presigned = [];
  const uploads = createCloudUploads({
    store,
    bucket: 'private-bucket',
    send: s3.send.bind(s3),
    presign: async (command, options) => {
      presigned.push({ input: command.input, options });
      return 'https://private-bucket.example/upload?signature=redacted';
    },
  });
  const claims = new Map([
    ['parent-token', { sub: 'parent-1', username: 'parent@example.test', 'cognito:groups': ['parent'] }],
    ['parent2-token', { sub: 'parent-2', username: 'parent2@example.test', 'cognito:groups': ['parent'] }],
    ['admin-token', { sub: 'admin-1', username: 'admin@example.test', 'cognito:groups': ['admin'] }],
  ]);
  const verifyToken = async (token) => {
    const claim = claims.get(token);
    if (!claim) throw new Error('invalid token');
    return claim;
  };
  const ingest = createIntake({ env: { AI_MODE: 'reviewed' } });
  const app = createApp({
    store,
    ingest,
    identity: cloudIdentity({ store, verifyToken, globalSignOut: async () => {} }),
    adminRoutes: createAdminRoutes({ store, ingest, cloudUploads: uploads }),
    source: 'dynamodb',
    allowedOrigin: 'https://app.example.test',
    logger: () => {},
    eventProvider: () => getCurrentInvoke().event,
  });
  return { app, store, uploads, objects, s3, presigned, verifyToken };
}

const auth = (token) => ({ Authorization: `Bearer ${token}`, 'X-BellProof': '1' });

test('Cognito groups are the only role source and signup confirmation adds parent', async () => {
  assert.equal(roleFromClaims({ 'cognito:groups': ['parent'], role: 'admin' }), 'parent');
  assert.equal(roleFromClaims({ 'cognito:groups': ['admin'] }), 'admin');
  assert.equal(roleFromClaims({}), 'parent');

  const commands = [];
  const trigger = createPostConfirmation({
    client: { send: async (command) => commands.push(command.input) },
  });
  await trigger({
    triggerSource: 'PostConfirmation_ConfirmSignUp',
    userPoolId: 'pool',
    userName: 'parent@example.test',
  });
  assert.deepEqual(commands, [
    { UserPoolId: 'pool', Username: 'parent@example.test', GroupName: 'parent' },
  ]);

  const { verifyToken } = await cloudFixture();
  const authorizer = createAuthorizer({ verifyToken });
  assert.equal((await authorizer({ headers: {} })).isAuthorized, false);
  assert.equal(
    (await authorizer({ headers: { authorization: 'Bearer forged' } })).isAuthorized,
    false,
  );
  const allowed = await authorizer({ headers: { authorization: 'Bearer admin-token' } });
  assert.equal(allowed.isAuthorized, true);
  assert.equal(allowed.context.role, 'admin');
});

test('cloud API enforces Cedar, family isolation, replay, stale writes and reset', async () => {
  const { app, objects, presigned } = await cloudFixture();

  await request(app).get('/api/board').expect(401);
  await request(app).get('/api/board').set(auth('forged')).expect(401);

  const parentBoard = await request(app)
    .get('/api/board')
    .set(auth('parent-token'))
    .expect(200);
  assert.equal(parentBoard.body.revision, 1);
  assert.equal(parentBoard.body.asOf, '2025-12-13');

  await request(app)
    .put('/api/family')
    .set(auth('parent-token'))
    .send({ version: 0, children: [{ id: 'c1', name: 'Fictional One', grade: 3 }] })
    .expect(200);
  const secondParent = await request(app)
    .get('/api/family')
    .set(auth('parent2-token'))
    .expect(200);
  assert.deepEqual(secondParent.body, { version: 0, children: null });
  await request(app)
    .put('/api/family')
    .set(auth('parent-token'))
    .send({ version: 0, children: [{ id: 'c1', name: 'Stale', grade: 4 }] })
    .expect(409);

  for (const [method, path, body] of [
    ['post', '/api/preview', { sampleId: '1056' }],
    ['post', '/api/publish', { draftId: '00000000-0000-4000-8000-000000000000', baseRevision: 1 }],
    ['post', '/api/reset', {}],
    ['get', '/api/history', undefined],
    ['post', '/api/uploads', { size: 10, contentType: 'application/pdf' }],
  ]) {
    await request(app)[method](path).set(auth('parent-token')).send(body).expect(403);
  }

  const draft1056 = await request(app)
    .post('/api/preview')
    .set(auth('admin-token'))
    .send({ sampleId: '1056' })
    .expect(200);
  const still1054 = await request(app).get('/api/board').set(auth('parent-token')).expect(200);
  assert.equal(still1054.body.revision, 1);
  const published1056 = await request(app)
    .post('/api/publish')
    .set(auth('admin-token'))
    .send({ draftId: draft1056.body.draftId, baseRevision: 1 })
    .expect(200);
  assert.equal(published1056.body.revision, 2);
  assert.equal(published1056.body.asOf, '2025-12-15');

  const upload = await request(app)
    .post('/api/uploads')
    .set(auth('admin-token'))
    .send({ size: pdf('1071').length, contentType: 'application/pdf' })
    .expect(201);
  assert.equal(presigned[0].input.ContentLength, pdf('1071').length);
  assert.equal(presigned[0].options.expiresIn, 300);
  const uploadKey = presigned[0].input.Key;
  assert.match(uploadKey, /^uploads\/admin-1\/[0-9a-f-]+\.pdf$/);
  objects.set(uploadKey, { bytes: pdf('1071'), contentType: 'application/pdf' });

  const draft1071 = await request(app)
    .post('/api/preview')
    .set(auth('admin-token'))
    .send({ uploadId: upload.body.uploadId })
    .expect(200);
  const duplicateDraft = await request(app)
    .post('/api/preview')
    .set(auth('admin-token'))
    .send({ sampleId: '1071' })
    .expect(200);
  await request(app)
    .post('/api/publish')
    .set(auth('admin-token'))
    .send({ draftId: draft1071.body.draftId, baseRevision: 2 })
    .expect(200);
  await request(app)
    .post('/api/publish')
    .set(auth('admin-token'))
    .send({ draftId: duplicateDraft.body.draftId, baseRevision: 2 })
    .expect(409);

  const altered = Buffer.from(pdf('1071'));
  altered[altered.length - 10] ^= 1;
  const badUpload = await request(app)
    .post('/api/uploads')
    .set(auth('admin-token'))
    .send({ size: altered.length, contentType: 'application/pdf' })
    .expect(201);
  objects.set(presigned.at(-1).input.Key, { bytes: altered, contentType: 'application/pdf' });
  await request(app)
    .post('/api/preview')
    .set(auth('admin-token'))
    .send({ uploadId: badUpload.body.uploadId })
    .expect(422);

  const reset = await request(app)
    .post('/api/reset')
    .set(auth('admin-token'))
    .send({})
    .expect(200);
  assert.equal(reset.body.revision, 4);
  assert.equal(reset.body.asOf, '2025-12-13');
  await request(app)
    .post('/api/publish')
    .set(auth('admin-token'))
    .send({ draftId: duplicateDraft.body.draftId, baseRevision: 2 })
    .expect(409);

  const history = await request(app).get('/api/history').set(auth('admin-token')).expect(200);
  assert.deepEqual(
    history.body.map(({ revision, action, circularId }) => [revision, action, circularId]),
    [
      [1, 'seed', '1054'],
      [2, 'publish', '1056'],
      [3, 'publish', '1071'],
      [4, 'reset', '1054'],
    ],
  );
});

test('Lambda adapter serves health and CORS preflight without auth', async () => {
  const { app } = await cloudFixture();
  const handler = createHandler(app);
  const event = {
    version: '2.0',
    routeKey: 'GET /api/health',
    rawPath: '/api/health',
    rawQueryString: '',
    headers: { origin: 'https://app.example.test' },
    requestContext: {
      requestId: 'request-123',
      http: { method: 'GET', path: '/api/health', protocol: 'HTTP/1.1', sourceIp: '127.0.0.1' },
    },
    isBase64Encoded: false,
  };
  const response = await handler(event, {});
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { status: 'ok' });
  assert.equal(response.headers['x-request-id'], 'request-123');
  assert.equal(response.headers['access-control-allow-origin'], 'https://app.example.test');
});
