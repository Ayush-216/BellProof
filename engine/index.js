import { grades, buildIndex, check, direct } from './src/documents.js'
import { resolveGrade } from './src/resolve.js'

export function resolveBoard(documents, asOf) {
  const index = buildIndex(documents, asOf)
  return { asOf, decisions: grades.map(grade => resolveGrade(index, grade)) }
}

function modes(board) {
  check(Array.isArray(board?.decisions) && board.decisions.length === grades.length,
    'Expected 12 decisions')
  const result = new Map()
  for (const decision of board.decisions) {
    check(grades.includes(decision?.grade) && !result.has(decision.grade), 'Invalid or repeated grade')
    check(direct.has(decision.mode) || decision.mode === 'needs_review', 'Invalid decision mode')
    result.set(decision.grade, decision.mode)
  }
  return result
}

export function diffBoards(before, after) {
  const previous = modes(before)
  const next = modes(after)
  const changedGrades = []
  const unchangedGrades = []
  const reviewGrades = []
  for (const grade of grades) {
    if (previous.get(grade) === next.get(grade)) unchangedGrades.push(grade)
    else changedGrades.push(grade)
    if (next.get(grade) === 'needs_review') reviewGrades.push(grade)
  }
  return { changedGrades, unchangedGrades, reviewGrades }
}
