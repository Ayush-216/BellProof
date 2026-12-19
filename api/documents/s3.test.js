import { S3Client } from '@aws-sdk/client-s3';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import { createCognitoIdentity } from '../cognito.js';
import { openStore } from '../database/store.js';
import { sampleBytes } from '../ai/directives.js';
import { approvedDigest } from '../../intake/reviewed.js';
import { maxPdfBytes } from '../../intake/index.js';
import { createS3Documents } from './s3.js';

const access = (role) => ({ Authorization: 'Bearer fixture.' + role + '.token' });
const verify = async (token) => {
  const role = token.split('.')[1];
  if (role === 'parent') return { sub: 'parent-one' };
  if (['admin', 'other'].includes(role))
    return { sub: role + '-one', 'cognito:groups': ['BellProofAdmins'] };
  throw new Error('Invalid token.');
};

function response(bytes, metadata) {
  return {
    Body: Readable.from([bytes]),
    ContentType: 'application/pdf',
    ContentLength: bytes.length,
    Metadata: metadata,
  };
}

function setup(t) {
  let now = Date.now();
  const uploads = new Map();
  const requests = [];
  const store = openStore(':memory:');
  t.after(store.close);
  const documents = createS3Documents({
    bucket: 'private-test-bucket',
    now: () => now,
    client: {
      async send(command) {
        const { Key } = command.input;
        if (command.constructor.name === 'HeadObjectCommand') {
          assert.equal(Key, 'official/1056.pdf');
          assert.equal(command.input.ChecksumMode, 'ENABLED');
          return {
            ContentType: 'application/pdf',
            ChecksumSHA256: Buffer.from(approvedDigest('1056'), 'hex').toString('base64'),
          };
        }
        if (Key.startsWith('official/'))
          return response(await sampleBytes(Key.split('/').at(-1).split('.')[0]));
        if (!uploads.has(Key))
          throw Object.assign(new Error('missing object'), { name: 'NoSuchKey' });
        const item = uploads.get(Key);
        return response(item.bytes, item.metadata);
      },
    },
    signPost: async (_client, options) => {
      requests.push(options);
      return {
        url: 'https://private-test-bucket.example.invalid/',
        fields: { ...options.Fields, key: options.Key },
      };
    },
    signGet: async (_client, command, options) => {
      assert.equal(options.expiresIn, 120);
      assert.match(command.input.ResponseContentDisposition, /attachment/);
      return 'https://private-test-bucket.example.invalid/official/1056.pdf';
    },
  });
  const identity = createCognitoIdentity({
    userPoolId: 'us-east-1_fixture',
    clientId: 'fixture',
    verifier: { verify },
  });
  const api = request(createApp({ store, identity, documents }));
  async function stage(bytes) {
    const { body } = await api
      .post('/api/uploads')
      .set(access('admin'))
      .send({ size: bytes.length })
      .expect(200);
    const metadata = {
      'preview-until': body.fields['x-amz-meta-preview-until'],
      'expected-size': body.fields['x-amz-meta-expected-size'],
    };
    uploads.set(body.fields.key, { bytes, metadata });
    return body.uploadId;
  }
  return {
    api,
    stage,
    requests,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('direct PDF upload is bounded, restricted to its admin owner, and leaves publication unchanged', async (t) => {
  const { api, stage, requests } = setup(t);
  const prior = (await api.get('/api/board').set(access('parent')).expect(200)).body;
  await api.post('/api/uploads').send({ size: 100 }).expect(401);
  await api.post('/api/uploads').set(access('parent')).send({ size: 100 }).expect(403);
  await api
    .post('/api/uploads')
    .set(access('admin'))
    .send({ size: maxPdfBytes + 1 })
    .expect(400);
  const bytes = await sampleBytes('1071');
  const uploadId = await stage(bytes);
  assert.equal(requests[0].Expires, 300);
  assert.deepEqual(requests[0].Conditions, [['content-length-range', bytes.length, bytes.length]]);
  assert.equal(requests[0].Fields['Content-Type'], 'application/pdf');
  assert.match(requests[0].Key, /^staging\/[a-f0-9]{64}\//);
  await api.post('/api/preview').set(access('other')).send({ uploadId }).expect(404);
  await api
    .post('/api/preview')
    .set(access('admin'))
    .send({ uploadId, bucket: 'arbitrary' })
    .expect(400);
  const { body } = await api
    .post('/api/preview')
    .set(access('admin'))
    .send({ uploadId })
    .expect(200);
  assert.equal(body.document.id, '1071');
  assert.equal(body.document.method, 'reviewed_fixture');
  await api.get('/api/board').set(access('parent')).expect(200, prior);
  await api
    .post('/api/preview')
    .set(access('admin'))
    .attach('file', Buffer.from('test'), 'test.pdf')
    .expect(400);
});

test('altered or expired uploads cannot become drafts and only approved evidence IDs get URLs', async (t) => {
  const { api, stage, advance } = setup(t);
  const id = await stage(Buffer.from('Unapproved PDF bytes'));
  const rejected = await api
    .post('/api/preview')
    .set(access('admin'))
    .send({ uploadId: id })
    .expect(422);
  assert.equal(rejected.body.code, 'REVIEW_REQUIRED');
  assert.equal(rejected.body.draftId, undefined);
  advance(16 * 60000);
  await api.post('/api/preview').set(access('admin')).send({ uploadId: id }).expect(410);
  await api.get('/api/sources/1056').expect(401);
  await api.get('/api/sources/unknown').set(access('parent')).expect(404);
  await api.get('/api/sources/1056').set(access('parent')).expect(200, {
    url: 'https://private-test-bucket.example.invalid/official/1056.pdf',
    expiresIn: 120,
  });
  const sample = await api
    .post('/api/preview')
    .set(access('admin'))
    .send({ sampleId: '1056' })
    .expect(200);
  assert.equal(sample.body.document.id, '1056');
});

test('AWS signs the exact upload key, MIME type and content length', async (t) => {
  const signer = new S3Client({
    region: 'us-east-1',
    credentials: { accessKeyId: 'fixture', secretAccessKey: 'fixture' },
  });
  t.after(() => signer.destroy());
  const documents = createS3Documents({ bucket: 'bellproof-policy-test', client: signer });
  const grant = await documents.grantUpload('admin-fixture', maxPdfBytes);
  const policy = JSON.parse(Buffer.from(grant.fields.Policy, 'base64').toString('utf8'));
  assert.ok(
    policy.conditions.some(
      (row) =>
        Array.isArray(row) &&
        row[0] === 'content-length-range' &&
        row[1] === maxPdfBytes &&
        row[2] === maxPdfBytes,
    ),
  );
  assert.ok(policy.conditions.some((row) => row.key === grant.fields.key));
  assert.ok(policy.conditions.some((row) => row['Content-Type'] === 'application/pdf'));
  assert.ok(
    policy.conditions.some(
      (row) => row['x-amz-meta-preview-until'] === grant.fields['x-amz-meta-preview-until'],
    ),
  );
});
