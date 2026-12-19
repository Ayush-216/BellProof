import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DynamoDBClient, CreateTableCommand, waitUntilTableExists } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import request from 'supertest';
import { createApp } from '../app.js';
import { createCognitoIdentity } from '../cognito.js';
import { openDynamoStore } from './dynamo.js';

const enabled = process.env.DYNAMODB_INTEGRATION === '1';
const tableName = 'BellProofCandidateCheck';
const profiles = [{ id: 'one', name: 'Example', grade: 4 }];
const pool = 'us-east-1_Check';
const users = {
  'valid.parent.a': { sub: 'family-a', username: 'parent-a' },
  'valid.parent.b': { sub: 'family-b', username: 'parent-b' },
  'valid.admin.a': { sub: 'admin-a', username: 'staff-a', 'cognito:groups': ['BellProofAdmins'] },
  'valid.admin.b': { sub: 'admin-b', username: 'staff-b', 'cognito:groups': ['BellProofAdmins'] },
};
const createApi = (store) =>
  request(
    createApp({
      store,
      source: 'dynamodb',
      identity: createCognitoIdentity({
        userPoolId: pool,
        clientId: 'fixture',
        verifier: {
          async verify(token) {
            if (!users[token]) throw new Error('Invalid token');
            return users[token];
          },
        },
      }),
    }),
  );
const headers = (token) => ({ Authorization: 'Bearer ' + token });
const publishable = ({ draftId, baseRevision }) => ({ draftId, baseRevision });

test(
  'DynamoDB replay, durable family isolation and contention invariants',
  { skip: !enabled, timeout: 90000 },
  async (t) => {
    const endpoint = process.env.DYNAMODB_TEST_ENDPOINT;
    if (endpoint) {
      const url = new URL(endpoint);
      assert.equal(url.protocol, 'http:');
      assert.equal(url.hostname, '127.0.0.1');
    }
    const sdk = new DynamoDBClient({
      region: process.env.AWS_REGION ?? 'us-east-1',
      ...(endpoint
        ? { endpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
        : {}),
    });
    t.after(() => sdk.destroy());
    if (endpoint) {
      await sdk.send(
        new CreateTableCommand({
          TableName: tableName,
          BillingMode: 'PAY_PER_REQUEST',
          KeySchema: [
            { AttributeName: 'pk', KeyType: 'HASH' },
            { AttributeName: 'sk', KeyType: 'RANGE' },
          ],
          AttributeDefinitions: [
            { AttributeName: 'pk', AttributeType: 'S' },
            { AttributeName: 'sk', AttributeType: 'S' },
          ],
        }),
      );
      await waitUntilTableExists({ client: sdk, maxWaitTime: 30 }, { TableName: tableName });
    }
    const documentClient = DynamoDBDocumentClient.from(sdk, {
      marshallOptions: { removeUndefinedValues: true },
    });
    const open = () => openDynamoStore({ tableName, documentClient });
    const [store, secondStore] = await Promise.all([open(), open()]);
    const api = createApi(store);
    const fresh = createApi(secondStore);
    const parentA = headers('valid.parent.a');
    const parentB = headers('valid.parent.b');
    const adminA = headers('valid.admin.a');
    const adminB = headers('valid.admin.b');

    const baseline = (await api.get('/api/board').set(parentA).expect(200)).body;
    assert.equal(baseline.revision, 1, 'Run this test on a fresh isolated check table.');
    assert.equal(baseline.decisions.length, 12);
    assert.deepEqual(await store.history(), await secondStore.history());
    assert.equal((await store.history()).length, 1);
    await api.get('/api/family').set(adminA).expect(403);
    await api.get('/api/family').set('X-Demo-Role', 'parent').expect(401);
    await api
      .put('/api/family')
      .set(parentB)
      .send({ version: 0, children: profiles, subject: 'family-a' })
      .expect(400);
    await api.get('/api/family').set(parentB).expect(200, { version: 0, children: null });
    const changes = await Promise.all([
      api.put('/api/family').set(parentA).send({ version: 0, children: profiles }),
      fresh
        .put('/api/family')
        .set(parentA)
        .send({ version: 0, children: [{ ...profiles[0], grade: 8 }] }),
    ]);
    assert.deepEqual(changes.map((r) => r.status).sort(), [200, 409]);
    const saved = changes.find((r) => r.status === 200).body;
    assert.equal(saved.version, 1);
    await createApi(await open())
      .get('/api/family')
      .set(parentA)
      .expect(200, saved);
    await api.get('/api/family').set(parentB).expect(200, { version: 0, children: null });
    await api.put('/api/family').set(parentA).send({ version: 0, children: profiles }).expect(409);
    await api
      .put('/api/family')
      .set(parentA)
      .send({ version: 1, children: profiles })
      .expect(200, { version: 2, children: profiles });

    await api.post('/api/preview').set(parentA).send({ sampleId: '1056' }).expect(403);
    const drafts = await Promise.all([
      api.post('/api/preview').set(adminA).send({ sampleId: '1056' }).expect(200),
      fresh.post('/api/preview').set(adminB).send({ sampleId: '1056' }).expect(200),
    ]);
    await fresh.get('/api/board').set(parentA).expect(200, baseline);
    await fresh.post('/api/publish').set(adminB).send(publishable(drafts[0].body)).expect(404);
    const outcomes = await Promise.all([
      api.post('/api/publish').set(adminA).send(publishable(drafts[0].body)),
      fresh.post('/api/publish').set(adminB).send(publishable(drafts[1].body)),
    ]);
    assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
    const second = (await fresh.get('/api/board').set(parentA).expect(200)).body;
    assert.equal(second.revision, 2);
    assert.deepEqual(second, outcomes.find((r) => r.status === 200).body);
    assert.deepEqual(
      (await store.documentsAt(2)).map((doc) => doc.id),
      ['1054', '1056'],
    );
    assert.equal((await store.history()).length, 2);

    const last = (await api.post('/api/preview').set(adminA).send({ sampleId: '1071' }).expect(200))
      .body;
    await api.post('/api/publish').set(adminA).send(publishable(last)).expect(200);
    const reset = (await fresh.post('/api/reset').set(adminB).send({}).expect(200)).body;
    assert.deepEqual(reset, { ...baseline, revision: 4 });
    await api.post('/api/publish').set(adminA).send(publishable(last)).expect(409);
    assert.deepEqual(
      (await store.documentsAt(4)).map((doc) => doc.id),
      ['1054'],
    );
    assert.deepEqual(
      (await store.documentsAt(3)).map((doc) => doc.id),
      ['1054', '1056', '1071'],
    );
    const history = (await fresh.get('/api/history').set(adminA).expect(200)).body;
    assert.deepEqual(
      history.map((row) => row.action),
      ['seed', 'publish', 'publish', 'reset'],
    );
    assert.deepEqual(
      history.map((row) => row.revision),
      [1, 2, 3, 4],
    );
  },
);
