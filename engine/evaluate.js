import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { resolveBoard } from './index.js'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const { cases } = read('../data/bellproof.json')
const documents = read('../handoff/examples/documents.json')
const snapshots = new Map()
let modes = 0
let chains = 0
for (const { as_of: date, grade, expected_mode, evidence } of cases) {
  if (!snapshots.has(date)) snapshots.set(date, { board: resolveBoard(documents, date), grades: new Set() })
  const snapshot = snapshots.get(date)
  snapshot.grades.add(grade)
  const decision = snapshot.board.decisions.find(d => d.grade === grade)
  const modeOK = decision?.mode === expected_mode
  const chainOK = isDeepStrictEqual(decision?.evidence.map(e => e.id), evidence)
  if (modeOK) modes++
  if (chainOK) chains++
  if (!modeOK || !chainOK) console.error(date, grade, { modeOK, chainOK, decision })
}

const total = cases.length
console.log('Historical cases:', total)
console.log('Mode checks passed:', modes, 'failed:', total - modes)
console.log('Evidence checks passed:', chains, 'failed:', total - chains)
for (const [date, snapshot] of snapshots) console.log(date, snapshot.grades.size + '/12 grades')
const complete = documents.every(doc => snapshots.get(doc.date)?.grades.size === 12)
const passed = complete && total > 0 && modes === total && chains === total
console.log('Historical regression:', passed ? 'PASS' : 'FAIL')
if (!passed) process.exitCode = 1
