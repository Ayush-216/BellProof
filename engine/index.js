import { grades, buildIndex } from './src/documents.js'
import { resolveGrade } from './src/resolve.js'

export function resolveBoard(documents, asOf) {
  const index = buildIndex(documents, asOf)
  return { asOf, decisions: grades.map(grade => resolveGrade(index, grade)) }
}

export function diffBoards(before, after) {
  throw new Error('Comparison pending')
}
