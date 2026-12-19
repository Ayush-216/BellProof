import { test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { createApp } from './testIdentity.js'
import { openStore } from './database/store.js'
import { createIntake } from './ai/intake.js'
import { sampleBytes } from './ai/directives.js'
import { cases } from './ai/benchmark/cases.js'
import { validateBoard, validatePreview } from '../web/src/api/contracts.js'

function setup(t, ingest = createIntake({ env: {} })) {
  const store = openStore(':memory:')
  t.after(store.close)
  const http = request(createApp({ store, ingest }))
  const post = action => http.post('/api/' + action).set('X-Demo-Role', 'admin')
  const get = (action, role = 'admin') => http.get('/api/' + action).set('X-Demo-Role', role)
  return { http, post, get }
}

const publication = ({ draftId, baseRevision }) => ({ draftId, baseRevision })

test('HTTP replay keeps drafts private and records authorized publications and reset', async t => {
  const { http, post, get } = setup(t)
  await http.get('/api/health').expect(200, { status: 'ok' })
  const board = async () => validateBoard((await get('board', 'parent').expect(200)).body)
  const initial = await board()
  const sample = await post('preview').send({ sampleId: '1056' }).expect(200)
  const first = validatePreview(sample.body)
  assert.deepEqual(first.diff.reviewGrades, [10, 12])
  assert.deepEqual(await board(), initial)
  const published = await post('publish').send(publication(first)).expect(200)
  assert.deepEqual(await board(), published.body)
  const pdf = await sampleBytes('1071')
  const upload = await post('preview').attach('file', pdf, 'renamed.pdf').expect(200)
  const last = validatePreview(upload.body)
  assert.equal(last.document.id, '1071')
  assert.deepEqual(last.diff.reviewGrades, [])
  await post('publish').send(publication(last)).expect(200)
  assert.equal((await board()).revision, 3)
  const reset = await post('reset').send({}).expect(200)
  assert.deepEqual(reset.body, { ...initial, revision: 4 })
  const history = await get('history').expect('Cache-Control', 'no-store').expect(200)
  assert.deepEqual(history.body.map(e => e.action), ['seed', 'publish', 'publish', 'reset'])
  assert.deepEqual(history.body.map(e => e.actor), ['system', 'admin', 'admin', 'admin'])
})

test('Cedar denies history and admin operations before body parsing', async t => {
  const { http, get } = setup(t)
  await get('history', 'parent').expect(403)
  await http.get('/api/history').expect(403)
  for (const action of ['preview', 'publish', 'reset']) {
    await http.post('/api/' + action).set('X-Demo-Role', 'parent').type('json').send('{').expect(403)
  }
})

test('rejects forged or stale publications and duplicate circulars', async t => {
  const { post } = setup(t)
  const drafts = await Promise.all(['1056', '1071'].map(sampleId =>
    post('preview').send({ sampleId }).expect(200).then(r => publication(r.body))))
  await post('publish').send({ ...drafts[0], actor: 'other' }).expect(400)
  await post('publish').send({ ...drafts[0], draftId: crypto.randomUUID() }).expect(404)
  await post('publish').send(drafts[0]).expect(200)
  for (const draft of drafts) {
    const stale = await post('publish').send(draft).expect(409)
    assert.equal(stale.body.code, 'STALE_DRAFT')
  }
  const duplicate = await post('preview').send({ sampleId: '1056' }).expect(409)
  assert.equal(duplicate.body.code, 'OUT_OF_ORDER')
  const next = await post('preview').send({ sampleId: '1071' }).expect(200)
  await post('reset').send({}).expect(200)
  await post('publish').send(publication(next.body)).expect(409)
})

test('invalid, mixed, oversized and unapproved input cannot advance the board', async t => {
  const { post, get } = setup(t)
  const bytes = await sampleBytes('1056')
  await post('preview').type('json').send('{').expect(400)
  await post('preview').send({ sampleId: '../../1056' }).expect(400)
  await post('preview').send({ sampleId: '1056', rules: [] }).expect(400)
  await post('reset').send({ revision: 1 }).expect(400)
  await post('preview').set('Content-Type', 'multipart/form-data').send(Buffer.from('bad')).expect(400)
  await post('preview').field('sampleId', '1056').attach('file', bytes, 'x.pdf').expect(400)
  await post('preview').attach('file', bytes, 'x.pdf').attach('file', bytes, 'y.pdf').expect(400)
  await post('preview').attach('file', Buffer.alloc(15 * 1024 * 1024 + 1), 'x.pdf').expect(413)
  await post('preview').send({ sampleId: '1'.repeat(9000) }).expect(413)
  const invalid = await post('preview').attach('file', Buffer.from('%PDF-bad'), '1056.pdf').expect(422)
  assert.equal(invalid.body.code, 'REVIEW_REQUIRED')
  assert.equal((await get('board')).body.revision, 1)
})

test('a semantic mismatch returns admin findings without a draft or parent data leak', async t => {
  const wrong = (await cases()).find(r => r.name === '1056/year as reference').candidate
  const ingest = createIntake({ env: { AI_MODE: 'gemini', GEMINI_API_KEY: 'test' },
    request: async () => Response.json({ candidates: [{ finishReason: 'STOP',
      content: { parts: [{ text: JSON.stringify(wrong) }] } }] }) })
  const { post, get } = setup(t, ingest)
  const result = await post('preview').send({ sampleId: '1056' }).expect(422)
  assert.equal(result.body.report.findings[0].code, 'WRONG_REFERENCE')
  assert.equal(result.body.draftId, undefined)
  const board = (await get('board', 'parent')).body
  assert.equal(board.report, undefined)
  assert.equal(board.revision, 1)
})

test('provider failures are distinct from review findings and do not leak response bodies', async t => {
  for (const [upstream, status] of [[429, 503], [504, 504]]) {
    const ingest = createIntake({ env: { AI_MODE: 'gemini', GEMINI_API_KEY: 'test' },
      request: async () => new Response('private detail', { status: upstream }) })
    const { post } = setup(t, ingest)
    const response = await post('preview').send({ sampleId: '1056' }).expect(status)
    assert.doesNotMatch(response.text, /private detail/)
  }
})
