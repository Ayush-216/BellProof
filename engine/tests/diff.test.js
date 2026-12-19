import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveBoard, diffBoards } from '../index.js'

const board = resolveBoard([], '2026-01-01')
const all = Array.from({ length: 12 }, (_, i) => i + 1)

test('order, reason and evidence changes alone do not affect attendance', () => {
  const after = structuredClone(board)
  after.decisions.reverse()
  after.decisions[0].reason = 'Updated'
  after.decisions[0].evidence.push({ id: 'SYN-A', page: 1, note: 'Updated' })
  const copy = structuredClone(after)
  const expected = { changedGrades: [], unchangedGrades: all, reviewGrades: all }
  assert.deepEqual(diffBoards(board, board), expected)
  assert.deepEqual(diffBoards(board, after), expected)
  assert.deepEqual(after, copy)
})

test('review transitions are sorted by numeric grade', () => {
  const after = structuredClone(board)
  for (const i of [11, 1]) after.decisions[i].mode = 'online_only'
  after.decisions.reverse()
  const rest = all.filter(g => g !== 2 && g !== 12)
  assert.deepEqual(diffBoards(board, after),
    { changedGrades: [2, 12], unchangedGrades: rest, reviewGrades: rest })
  assert.deepEqual(diffBoards(after, board),
    { changedGrades: [2, 12], unchangedGrades: rest, reviewGrades: all })
})

test('reject incomplete, duplicate and nonfinal decisions', () => {
  const bad = structuredClone(board)
  bad.decisions[0].mode = 'inherit'
  assert.throws(() => diffBoards(board, bad), TypeError)
  bad.decisions[0] = bad.decisions[1]
  assert.throws(() => diffBoards(bad, board), TypeError)
  bad.decisions.pop()
  assert.throws(() => diffBoards(board, bad), TypeError)
})
