import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveBoard } from '../index.js'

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
