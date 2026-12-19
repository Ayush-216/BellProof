import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveBoard } from '../index.js'

const day = '2026-01-01'
const rule = (mode, grades = [1]) => ({ grades, mode, page: 2, note: 'Synthetic ' + mode })
const inherit = ref => ({ ...rule('inherit'), ref })
const doc = (id, rules, date = day) => ({ id, rules, date })
const online = rule('online_only')
const campus = rule('in_person')
const first = docs => resolveBoard(docs, day).decisions[0]

for (const n of [1, 2, 3]) {
  test('cycle of length ' + n + ' preserves evidence and isolates grade 2', () => {
    const docs = Array.from({ length: n }, (_, i) =>
      doc('SYN-' + i, [inherit('SYN-' + ((i + 1) % n)), rule('in_person', [2])]))
    const [one, two] = resolveBoard(docs, day).decisions
    assert.equal(one.mode, 'needs_review')
    assert.match(one.reason, /circular inheritance/i)
    assert.equal(one.evidence.length, n)
    assert.equal(two.mode, 'in_person')
  })
}

test('conflicting duplicate IDs isolate the disputed grade', () => {
  const docs = [online, campus].map(r => doc('SYN-A', [r, rule('in_person', [2])]))
  const [one, two] = resolveBoard(docs, day).decisions
  assert.equal(one.mode, 'needs_review')
  assert.equal(one.evidence.length, 2)
  assert.equal(two.mode, 'in_person')
  assert.deepEqual(first(docs.reverse()), one)
})

test('same-day disagreement and overlapping modes require review', () => {
  assert.equal(first([doc('SYN-A', [online, campus])]).mode, 'needs_review')
  assert.equal(first([doc('SYN-A', [online]), doc('SYN-B', [campus])]).mode, 'needs_review')
})

test('equivalent rules and repeated documents are idempotent', () => {
  const a = doc('SYN-A', [online])
  assert.deepEqual(first([a, doc(a.id, [online, online])]), first([a]))
})

test('ambiguous references in one circular require review even if targets agree', () => {
  const docs = [doc('SYN-A', [inherit('SYN-B'), inherit('SYN-C')]),
    doc('SYN-B', [online]), doc('SYN-C', [online])]
  assert.equal(first(docs).mode, 'needs_review')
})

test('shared ancestor is not a cycle and follows both amendments', () => {
  const docs = [doc('SYN-A', [online]), doc('SYN-B', [inherit('SYN-A')]),
    doc('SYN-C', [inherit('SYN-A')])]
  assert.equal(first(docs).mode, 'online_only')
  assert.deepEqual(first(docs).evidence.map(e => e.id), ['SYN-B', 'SYN-C', 'SYN-A'])
})
