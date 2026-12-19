import { generateKeyPairSync, sign } from 'node:crypto';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { test } from 'node:test';
import request from 'supertest';
import assert from 'node:assert/strict';
import { createApp } from './app.js';
import { createCognitoIdentity } from './cognito.js';

test('Cognito access tokens drive Cedar and request-supplied roles cannot elevate parents', async () => {
  const identity = createCognitoIdentity({
    userPoolId: 'us-east-1_test',
    clientId: 'example',
    verifier: {
      async verify(token) {
        if (token === 'valid.parent.token') return { sub: 'parent-id', username: 'parent' };
        if (token === 'valid.admin.token')
          return { sub: 'admin-id', username: 'admin', 'cognito:groups': ['BellProofAdmins'] };
        throw new Error('Invalid, expired or wrong-client access token.');
      },
    },
  });
  const api = request(
    createApp({
      identity,
      readBoard: () => ({ revision: 1 }),
      adminRoutes: { history: (_req, res) => res.json([{ action: 'seed' }]) },
    }),
  );
  await api.get('/api/board').set('X-Demo-Role', 'admin').expect(401);
  await api.get('/api/board').set('Authorization', 'Bearer wrong.token.value').expect(401);
  await api
    .get('/api/session')
    .set('Authorization', 'Bearer valid.parent.token')
    .expect(200, { binding: 'parent-id', username: 'parent', role: 'parent' });
  await api
    .get('/api/history')
    .set('Authorization', 'Bearer valid.parent.token')
    .set('X-Demo-Role', 'admin')
    .set('X-Session', 'admin-id')
    .expect(403);
  await api
    .post('/api/publish')
    .set('Authorization', 'Bearer valid.parent.token')
    .send({ role: 'admin' })
    .expect(403);
  const session = await api
    .get('/api/session')
    .set('Authorization', 'Bearer valid.admin.token')
    .expect(200);
  assert.equal(session.body.role, 'admin');
  await api
    .get('/api/history')
    .set('Authorization', 'Bearer valid.admin.token')
    .expect(200, [{ action: 'seed' }]);
});

test('Cognito JWT verification requires the configured issuer, app client, access token and expiration', async () => {
  const pool = 'us-east-1_Example';
  const clientId = 'bellproof-client';
  const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/' + pool;
  const verifier = CognitoJwtVerifier.create({ userPoolId: pool, clientId, tokenUse: 'access' });
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'test-signer';
  verifier.cacheJwks({
    keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }],
  });
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  function token(overrides = {}) {
    const body = encode({
      iss: issuer,
      sub: 'example-user',
      client_id: clientId,
      token_use: 'access',
      exp: Math.floor(Date.now() / 1000) + 300,
      ...overrides,
    });
    const message = encode({ kid, alg: 'RS256' }) + '.' + body;
    return (
      message + '.' + sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')
    );
  }
  const api = request(
    createApp({
      identity: createCognitoIdentity({ userPoolId: pool, clientId, verifier }),
      readBoard: () => ({ revision: 1 }),
    }),
  );
  const board = (value) => api.get('/api/board').set('Authorization', 'Bearer ' + value);
  await board(token()).expect(200);
  for (const claims of [
    { iss: issuer + 'other' },
    { client_id: 'other' },
    { token_use: 'id' },
    { exp: 1 },
  ]) {
    await board(token(claims)).expect(401);
  }
  const valid = token();
  const separator = valid.lastIndexOf('.') + 1;
  const modified =
    valid.slice(0, separator) + (valid[separator] === 'A' ? 'B' : 'A') + valid.slice(separator + 1);
  await board(modified).expect(401);
});
