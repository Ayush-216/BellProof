import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import request from 'supertest'
import { createApp } from './testIdentity.js'

const url = new URL('../data/fixtures/board-1054.json', import.meta.url)
const baseline = JSON.parse(await readFile(url, 'utf8'))
const app = createApp({ readBoard: () => baseline, source: 'reviewed_fixture' })

for (const role of ['parent', 'admin']) {
  test(role + ' receives the full historical board without caching', async () => {
    const { body } = await request(app).get('/api/board')
      .set('X-Demo-Role', role)
      .expect('Cache-Control', 'no-store')
      .expect('X-Board-Source', 'reviewed_fixture')
      .expect(200)
    assert.deepEqual(body, baseline)
    assert.equal(body.decisions.length, 12)
    assert.deepEqual(body.decisions.filter(d => d.mode === 'needs_review').map(d => d.grade), [10, 12])
  })
}

test('missing and unknown roles are rejected before reading the board', async () => {
  let reads = 0
  const guarded = createApp({ readBoard: () => { reads += 1 }, source: 'test' })
  for (const headers of [{}, { 'X-Demo-Role': 'guest' }]) {
    const { body } = await request(guarded).get('/api/board').set(headers).expect(403)
    assert.equal(body.code, 'FORBIDDEN')
  }
  assert.equal(reads, 0)
})

test('a different board can be injected without changing routes', async () => {
  const next = { ...baseline, revision: 2 }
  const custom = createApp({ readBoard: async () => next, source: 'test' })
  await request(custom).get('/api/board').set('X-Demo-Role', 'admin').expect(200, next)
})

test('unknown routes return a JSON error', async () => {
  await request(app).get('/api/missing').expect(404, {
    code: 'NOT_FOUND', message: 'Unknown API route.'
  })
})
