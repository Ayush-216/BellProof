import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import request from 'supertest';
import { createApp } from './app.js';
import { openStore } from './database/store.js';

const credentials = { username: 'parent1', password: 'local-test-password' };
const write = { 'X-BellProof': '1' };
async function sign(app, data, action = 'register') {
  const result = await request(app)
    .post('/api/' + action)
    .set(write)
    .send(data)
    .expect(200);
  assert.match(result.headers['set-cookie'][0], /HttpOnly/);
  return {
    ...write,
    Cookie: result.headers['set-cookie'][0].split(';')[0],
    'X-Session': result.body.binding,
  };
}
test('sign-in requires a password, rejects role injection and revokes sessions', async (t) => {
  const store = openStore(':memory:');
  t.after(store.close);
  const app = createApp({ store });
  const http = request(app);
  await http.get('/api/history').set('X-Demo-Role', 'admin').expect(401);
  await http.post('/api/register').send(credentials).expect(403);
  await http
    .post('/api/register')
    .set(write)
    .send({ ...credentials, role: 'admin' })
    .expect(400);
  const parent = await sign(app, credentials);
  await http.get('/api/history').set(parent).set('X-Demo-Role', 'admin').expect(403);
  await http
    .post('/api/login')
    .set(write)
    .send({ ...credentials, password: 'another-password' })
    .expect(401);
  await http.post('/api/logout').set(parent).expect(200);
  await http.get('/api/board').set(parent).expect(401);
});
test('only an invited admin can preview and invitations cannot be reused', async (t) => {
  const store = openStore(':memory:');
  t.after(store.close);
  const app = createApp({ store });
  const invite = store.accounts.invite();
  const admin = await sign(app, { ...credentials, username: 'school', invite });
  await request(app)
    .post('/api/register')
    .set(write)
    .send({ ...credentials, invite })
    .expect(401);
  await request(app).get('/api/family').set(admin).expect(403);
  const { body } = await request(app)
    .post('/api/preview')
    .set(admin)
    .send({ sampleId: '1056' })
    .expect(200);
  assert.equal(body.document.method, 'reviewed_fixture');
  await request(app)
    .post('/api/publish')
    .set(admin)
    .send({ draftId: body.draftId, baseRevision: body.baseRevision })
    .expect(200);
  assert.equal(store.history().at(-1).actor, 'school');
});
test('profiles survive reopening SQLite and stay isolated between families and stale tabs', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bellproof-'));
  const file = join(dir, 'profiles.sqlite');
  let store = openStore(file);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let app = createApp({ store });
  const parent = await sign(app, credentials);
  const children = [{ id: 'one', name: 'Sample', grade: 4 }];
  const payload = { children, version: 0 };
  await request(app)
    .put('/api/family')
    .set(parent)
    .send({ ...payload, username: 'other' })
    .expect(400);
  await request(app).put('/api/family').set(parent).send(payload).expect(200);
  await request(app).put('/api/family').set(parent).send(payload).expect(409);
  store.close();
  store = openStore(file);
  app = createApp({ store });
  const fresh = await sign(app, credentials, 'login');
  await request(app).get('/api/family').set(fresh).expect(200, { children, version: 1 });
  const other = await sign(app, { ...credentials, username: 'other' });
  await request(app).get('/api/family').set(other).expect(200, { children: null, version: 0 });
  await request(app)
    .put('/api/family')
    .set({ ...other, 'X-Session': fresh['X-Session'] })
    .send(payload)
    .expect(401);
});
