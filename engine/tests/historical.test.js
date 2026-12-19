import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveBoard, diffBoards } from '../index.js'

const read = path => JSON.parse(readFileSync(new URL('../../' + path, import.meta.url), 'utf8'))
const example = name => read('handoff/examples/' + name + '.json')
const documents = example('documents')

test('Grade III moves from hybrid to online', () => {
  assert.equal(resolveBoard(documents, '2025-12-13').decisions[2].mode, 'hybrid_where_feasible')
  assert.equal(resolveBoard(documents, '2025-12-15').decisions[2].mode, 'online_only')
})

test('Grade VIII retains the original hybrid instruction and both sources', () => {
  const decision = resolveBoard(documents, '2025-12-15').decisions[7]
  assert.equal(decision.mode, 'hybrid_where_feasible')
  assert.deepEqual(decision.evidence.map(e => e.id), ['1056', '1054'])
})

for (const c of read('data/bellproof.json').cases) {
  test(c.as_of + ' grade ' + c.grade, () => {
    const d = resolveBoard(documents, c.as_of).decisions[c.grade - 1]
    assert.equal(d.grade, c.grade)
    assert.equal(d.mode, c.expected_mode)
    assert.deepEqual(d.evidence.map(e => e.id), c.evidence)
  })
}

for (const [i, doc] of documents.entries()) {
  test('exact board and applicable preview for ' + doc.id, () => {
    const { revision, ...expected } = example('board-' + doc.id)
    const board = resolveBoard(documents, doc.date)
    assert.deepEqual(board, expected)
    assert.deepEqual(JSON.parse(JSON.stringify(board)), board)
    if (i) {
      const preview = example('preview-' + doc.id)
      assert.equal(preview.baseRevision, revision - 1)
      assert.deepEqual(preview.board, board)
      assert.deepEqual(diffBoards(example('board-' + documents[i - 1].id), board), preview.diff)
    }
  })
}
