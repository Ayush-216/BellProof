import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { validateBoard, validatePreview } from '../web/src/api/contracts.js'
import { openStore } from './database/store.js'
import { createPreview } from './preview.js'
import { createIntake } from './ai/intake.js'
import { sampleBytes } from './ai/directives.js'
import { cases } from './ai/benchmark/cases.js'

const data = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)))
const examples = name => data('fixtures/' + name)
const reviewed = createIntake({ env: { AI_MODE: 'reviewed' } })
const historical = data('bellproof').cases

function setup(t, ingest = reviewed) {
  const store = openStore(':memory:')
  t.after(store.close)
  return { store, preview: createPreview({ store, ingest }) }
}

function verifyHistory(board) {
  const expected = historical.filter(item => item.as_of === board.asOf)
  assert.equal(expected.length, 12)
  for (const item of expected) {
    const decision = board.decisions.find(d => d.grade === item.grade)
    assert.equal(decision.mode, item.expected_mode)
    assert.deepEqual(decision.evidence.map(e => e.id), item.evidence)
  }
}

test('reviewed samples and uploads reproduce all three boards and both grade diffs', async t => {
  const { store, preview } = setup(t)
  verifyHistory(store.readBoard())
  for (const id of ['1056', '1071']) {
    const before = store.readBoard()
    const input = id === '1056' ? { sampleId: id } : { bytes: await sampleBytes(id) }
    const draft = await preview({ ...input, baseRevision: 999, document: {}, board: {} })
    assert.deepEqual(validatePreview(draft), draft)
    assert.equal(draft.baseRevision, before.revision)
    assert.deepEqual(store.readBoard(), before)
    assert.deepEqual(draft.diff, examples('preview-' + id).diff)
    verifyHistory(draft.board)
    const published = store.publish({ ...draft, actor: 'admin', board: {} })
    assert.deepEqual(published, { revision: before.revision + 1, ...draft.board })
    assert.deepEqual(validateBoard(published), published)
    verifyHistory(published)
  }
})

test('validated model output carries the report to the admin but never to published boards', async t => {
  const candidate = (await cases()).find(r => r.name === '1056/correct').candidate
  const ingest = createIntake({
    env: { AI_MODE: 'gemini', GEMINI_API_KEY: 'test' },
    request: async () => Response.json({ candidates: [{ finishReason: 'STOP',
      content: { parts: [{ text: JSON.stringify(candidate) }] } }] })
  })
  const { preview, store } = setup(t, ingest)
  const draft = await preview({ sampleId: '1056' })
  assert.equal(draft.document.method, 'gemini')
  assert.equal(draft.report.checks.intake, 'pass')
  assert.equal(draft.report.header.supplied, true)
  assert.deepEqual(draft.diff.reviewGrades, [10, 12])
  verifyHistory(draft.board)
  assert.equal(draft.board.decisions[5].evidence[0].note, candidate.rules[1].note)
  const result = store.publish({ ...draft, actor: 'admin' })
  assert.ok(!('report' in result))
  assert.ok(!('report' in store.documentsAt(result.revision).at(-1)))
})

test('report failures and invalid uploads stop before draft creation', async t => {
  const report = { status: 'REVIEW_REQUIRED', findings: [{ code: 'EXTRA_GRADE' }] }
  const { store, preview } = setup(t, async input => ({ ...await reviewed(input), report }))
  t.mock.method(store, 'saveDraft')
  await assert.rejects(preview({ sampleId: '1056' }), error =>
    error.code === 'REVIEW_REQUIRED' && error.report === report && !JSON.stringify(error).includes('findings'))
  await assert.rejects(createPreview({ store, ingest: reviewed })({ bytes: Buffer.from('bad') }),
    { code: 'REVIEW_REQUIRED' })
  assert.equal(store.saveDraft.mock.callCount(), 0)
  assert.equal(store.history().length, 1)
})

test('a concurrent reset invalidates a preview even when the baseline date is unchanged', async t => {
  const { store, preview } = setup(t, async input => {
    const result = await reviewed(input)
    store.reset('admin')
    return result
  })
  await assert.rejects(preview({ sampleId: '1056' }), { code: 'STALE_DRAFT' })
  assert.equal(store.readBoard().revision, 2)
  assert.deepEqual(store.documentsAt(2).map(d => d.id), ['1054'])
})

test('parallel previews use one revision, and replay after reset excludes earlier publications', async t => {
  const { store, preview } = setup(t)
  const [first, other] = await Promise.all(['1056', '1071'].map(sampleId => preview({ sampleId })))
  store.publish({ ...first, actor: 'admin' })
  assert.throws(() => store.publish({ ...other, actor: 'admin' }), { code: 'STALE_DRAFT' })
  await assert.rejects(preview({ sampleId: '1056' }), { code: 'OUT_OF_ORDER' })
  await assert.rejects(preview({ sampleId: '1054' }), { code: 'OUT_OF_ORDER' })
  const reset = store.reset('admin')
  const draft = await preview({ sampleId: '1056' })
  assert.equal(draft.baseRevision, reset.revision)
  verifyHistory(draft.board)
})

test('synthetic conflicting and missing instructions remain unresolved, never guessed', async t => {
  // Inject at the engine boundary only. Real intake rejects unapproved PDFs.
  const document = { id: '2000', date: '2025-12-16', rules: [
    { grades: [1], mode: 'online_only', page: 1, note: 'Online.' },
    { grades: [1], mode: 'in_person', page: 2, note: 'Physical.' },
    { grades: [2], mode: 'inherit', ref: '999', page: 1, note: 'Follow 999.' }
  ] }
  const { preview } = setup(t, async () => ({ document, issues: [] }))
  const draft = await preview()
  assert.deepEqual(draft.diff.reviewGrades, [1, 2, 10, 12])
  assert.equal(draft.board.decisions[0].evidence.length, 2)
  assert.match(draft.board.decisions[1].reason, /unavailable/)
  assert.equal(draft.board.decisions[2].mode, 'hybrid_where_feasible')
})
