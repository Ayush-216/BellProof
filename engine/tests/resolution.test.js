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

test('missing or out-of-scope references never fall back to an unrelated rule', () => {
  const docs = [doc('SYN-old', [campus], '2025-11-01'), doc('SYN-new', [inherit('SYN-ref')])]
  assert.equal(first(docs).mode, 'needs_review')
  docs.push(doc('SYN-ref', [rule('online_only', [2])], '2025-12-01'))
  assert.equal(first(docs).mode, 'needs_review')
  assert.deepEqual(first(docs).evidence.map(e => e.id), ['SYN-new', 'SYN-ref'])
})

test('novel partial amendment retains unaffected grades and excludes future duplicates', () => {
  const original = doc('SYN-original', [rule('in_person', [1, 2, 3])], '2025-12-31')
  const amendment = doc('SYN-amendment', [rule('online_only', [2])])
  const future = doc(original.id, [online], '2026-01-02')
  const docs = [future, original, amendment]
  assert.deepEqual(resolveBoard(docs, day).decisions.slice(0, 3).map(d => d.mode),
    ['in_person', 'online_only', 'in_person'])
  assert.deepEqual(resolveBoard(docs, '2025-12-30'), resolveBoard([], '2025-12-30'))
  assert.equal(resolveBoard(docs, '2025-12-31').decisions[1].mode, 'in_person')
})

test('forward links fail even when the target is available by query time', () => {
  const docs = [doc('SYN-A', [inherit('SYN-B')]),
    doc('SYN-B', [inherit('SYN-C')], '2025-11-01'), doc('SYN-C', [online], '2025-12-01')]
  assert.match(first(docs).reason, /later/)
  assert.equal(first(docs).mode, 'needs_review')
  assert.equal(first([doc('SYN-A', [inherit('SYN-D')]),
    doc('SYN-D', [campus], '2026-01-02')]).mode, 'needs_review')
})

test('deep chains use an explicit stack and preserve every page and note', () => {
  const docs = Array.from({ length: 12000 }, (_, i) =>
    doc('SYN-' + i, [i ? inherit('SYN-' + (i - 1)) : online]))
  const result = first(docs)
  assert.equal(result.mode, 'online_only')
  assert.deepEqual(result.evidence, docs.reverse().map(({ id, rules: [r] }) =>
    ({ id, page: r.page, note: r.note })))
})

test('independent calls preserve input and return fresh data in stable order', () => {
  const docs = [doc('SYN-X', [online, rule('in_person', [2])]),
    doc('SYN-Y', [{ ...online, note: 'Second source' }])]
  const original = structuredClone(docs)
  const board = resolveBoard(docs, day)
  const shuffled = docs.toReversed().map(d => ({ ...d, rules: d.rules.toReversed() }))
  assert.deepEqual(resolveBoard(shuffled, day), board)
  resolveBoard(docs, '2025-01-01')
  assert.deepEqual(resolveBoard([...docs, ...shuffled], day), board)
  board.decisions[0].evidence[0].note = 'Edited'
  assert.deepEqual(docs, original)
  assert.notDeepEqual(resolveBoard(docs, day), board)
})

test('no documents means review for every grade without invented citations', () => {
  const board = resolveBoard([], day)
  assert.equal(board.decisions.length, 12)
  for (const d of board.decisions) {
    assert.equal(d.mode, 'needs_review')
    assert.deepEqual(d.evidence, [])
  }
})

for (const [name, patch] of Object.entries({
  zero: { grades: [0] }, high: { grades: [13] }, fractional: { grades: [2.5] },
  coercion: { grades: ['1'] }, empty: { grades: [] }, mode: { mode: 'needs_review' },
  ref: { mode: 'inherit' }, blank: { mode: 'inherit', ref: ' ' },
  page: { page: 0 }, note: { note: undefined }
})) {
  test('invalid rule: ' + name, () => {
    assert.throws(() => first([doc('SYN-invalid', [{ ...online, ...patch }])]), TypeError)
  })
}

test('reject invalid calendar dates, IDs, document lists and rule arrays', () => {
  for (const date of ['2025-02-29', '2026-1-01', '2025-13-01', null]) {
    assert.throws(() => resolveBoard([], date), TypeError)
    assert.throws(() => first([doc('SYN-invalid', [], date)]), TypeError)
  }
  for (const docs of [null, {}, [null], [doc(2, [])], [doc('SYN-invalid', {})]]) {
    assert.throws(() => first(docs), TypeError)
  }
  assert.doesNotThrow(() => resolveBoard([], '2024-02-29'))
})

test('a future record with incomplete metadata cannot invalidate a past board', () => {
  const past = doc('SYN-past', [online])
  const future = { date: '2026-02-01', rules: null }
  assert.deepEqual(resolveBoard([past, future], day), resolveBoard([past], day))
  assert.throws(() => resolveBoard([past, future], future.date), TypeError)
})

test('parallel amendments cite both current instructions before older sources', () => {
  const docs = [
    doc('SYN-A', [inherit('SYN-old')]), doc('SYN-B', [inherit('SYN-recent')]),
    doc('SYN-old', [online], '2025-09-01'), doc('SYN-recent', [online], '2025-12-15')
  ]
  const result = first(docs)
  assert.equal(result.mode, 'online_only')
  assert.deepEqual(result.evidence.map(e => e.id), ['SYN-A', 'SYN-B', 'SYN-recent', 'SYN-old'])
  assert.deepEqual(first(docs.toReversed()), result)
})

test('citations on pages 2 and 10 follow numeric page order without duplicates', () => {
  const later = { ...online, page: 10 }
  const result = first([doc('SYN-multi', [later, online, later])])
  assert.deepEqual(result.evidence.map(e => e.page), [2, 10])
})

test('a reused ID must preserve earlier evidence when a reference predates the collision', () => {
  const docs = [
    doc('SYN-base', [campus], '2025-01-01'),
    doc('SYN-link', [inherit('SYN-base')], '2025-03-01'),
    doc('SYN-base', [online], '2025-06-01'),
    doc('SYN-current', [inherit('SYN-link')])
  ]
  const result = first(docs)
  assert.equal(result.mode, 'needs_review')
  assert.match(result.reason, /conflicting versions/i)
  assert.deepEqual(result.evidence.map(e => e.note), [inherit('').note, inherit('').note, campus.note])
  assert.deepEqual(first(docs.toReversed()), result)
})

test('a date collision requires review without repeating an identical citation', () => {
  const result = first([doc('SYN-A', [online], '2025-01-01'), doc('SYN-A', [online])])
  assert.equal(result.mode, 'needs_review')
  assert.deepEqual(result.evidence, [{ id: 'SYN-A', page: online.page, note: online.note }])
})

test('separate branches reaching different versions retain both valid chains', () => {
  const docs = [
    doc('SYN-A', [inherit('SYN-early')]), doc('SYN-B', [inherit('SYN-late')]),
    doc('SYN-early', [inherit('SYN-base')], '2025-02-01'),
    doc('SYN-late', [inherit('SYN-base')], '2025-04-01'),
    doc('SYN-base', [online], '2025-01-01'), doc('SYN-base', [campus], '2025-03-01')
  ]
  const result = first(docs)
  assert.equal(result.mode, 'needs_review')
  assert.deepEqual(result.evidence.filter(e => e.id === 'SYN-base').map(e => e.note),
    [campus.note, online.note])
  assert.deepEqual(first(docs.toReversed()), result)
})
