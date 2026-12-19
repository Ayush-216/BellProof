import assert from 'node:assert/strict'
import { test } from 'node:test'
import request from 'supertest'
import { createApp } from '../testIdentity.js'
import { openStore } from '../database/store.js'
import { isAllowed } from './authorize.js'

test('Cedar allows both readers and denies unlisted actions and roles', () => {
  for (const role of ['parent', 'admin']) {
    assert.equal(isAllowed(role, 'read'), true)
    assert.equal(isAllowed(role, 'delete'), false)
  }
  assert.equal(isAllowed('unknown', 'read'), false)
  assert.equal(isAllowed('admin, parent', 'publish'), false)
})

for (const action of ['preview', 'publish', 'reset']) {
  test(action + ' requires an admin before invoking the handler', async t => {
    const store = openStore(':memory:')
    t.after(() => store.close())
    const initial = store.readBoard()
    // A visible database write makes any accidental handler invocation detectable.
    const adminRoutes = {
      [action]: (req, res) => res.json(store.reset(res.locals.role))
    }
    const app = createApp({ readBoard: store.readBoard, source: 'sqlite', adminRoutes })
    const path = '/api/' + action
    for (const role of ['', 'parent', 'guest', 'Admin']) {
      const attempt = request(app).post(path + '?role=admin')
      if (role) attempt.set('X-Demo-Role', role)
      const response = await attempt.send({ role: 'admin' }).expect(403)
      assert.equal(response.body.code, 'FORBIDDEN')
    }

    assert.deepEqual(store.readBoard(), initial)
    assert.equal(store.history().length, 1)
    await request(app).post(path).set('X-Demo-Role', 'admin').expect(200)
    assert.equal(store.history().length, 2)
    assert.equal(store.history()[1].actor, 'admin')
  })
}

test('unconnected admin operations never report a successful publication', async () => {
  const app = createApp({ readBoard: () => ({}), source: 'test' })
  for (const action of ['preview', 'publish', 'reset']) {
    await request(app).post('/api/' + action).set('X-Demo-Role', 'admin').expect(501)
  }
})
