import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cases } from './cases.js'
import { evaluate, quality, rate } from './score.js'

test('micro averages penalize missing grades and count added grades separately', () => {
  const direct = { grades: [1, 2], mode: 'online_only', page: 1, note: 'Actual source' }
  const inherited = { ...direct, grades: [3], mode: 'inherit', ref: '80' }
  const metrics = quality([{
    pages: [{ page: 1, text: 'Actual source' }],
    gold: { rules: [direct, inherited] },
    candidate: { rules: [{ ...direct, grades: [1, 4, 5] }, { ...inherited, note: 'Invented', ref: '81' }] }
  }])
  assert.deepEqual(metrics.gradePrecision, rate(2, 4))
  assert.deepEqual(metrics.gradeRecall, rate(2, 3))
  assert.deepEqual(metrics.modeAccuracy, rate(2, 3))
  assert.deepEqual(metrics.referenceAccuracy, rate(0, 1))
  assert.deepEqual(metrics.literalGrounding, rate(1, 2))
  assert.equal(quality([]).modeAccuracy.percent, null)
})

test('benchmark preserves case labels, identifies the misleading evidence and rejects duplicates', async () => {
  const rows = await cases()
  const copy = structuredClone(rows)
  const report = evaluate(rows)
  assert.deepEqual(rows, copy)
  assert.equal(report.total, 43)
  assert.equal(report.valid, 10)
  assert.deepEqual(report.evidence.falseAcceptance, rate(25, 33))
  const misleading = report.results.find(row => row.name === '1054/added X')
  assert.equal(misleading.evidence.accepted, true)
  assert.equal(misleading.semantic.accepted, false)
  assert.throws(() => evaluate([rows[0], rows[0]]), /duplicate/)
})

test('same fixed proposals expose neither a false acceptance nor a false review after repairs', async () => {
  const report = evaluate(await cases())
  assert.deepEqual(report.semantic.falseAcceptance, rate(0, 33))
  assert.deepEqual(report.semantic.falseReview, rate(0, 10))
})
