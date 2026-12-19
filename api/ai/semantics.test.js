import assert from 'node:assert/strict'
import { test } from 'node:test'
import { preparePages, validateProposal } from './validation.js'
import { configuredInference } from './inferRules.js'

const header = 'Circular 95 dated 15.12.2025. '
const document = rules => ({ id: '95', date: '2025-12-15', rules })
const pages = text => preparePages([{ page: 1, text: header + text }])
const rule = (grades, note, mode = 'online_only', ref) =>
  ({ grades, note, mode, page: 1, ...(ref ? { ref } : {}) })
const check = (text, rules) => validateProposal(document(rules), pages(text))
const review = { code: 'REVIEW_REQUIRED', message: /^Semantic review:/ }
const online = 'Classes I to V shall be online.'
const campus = 'Classes VI to IX & XI must attend in physical mode.'
const lower = [1, 2, 3, 4, 5]
const upper = [6, 7, 8, 9, 10, 11, 12]

test('authentic quotations cannot justify invented grades, missing grades or a different mode', () => {
  for (const candidate of [
    rule([...lower, 6, 7, 8], online), rule([1, 2], online), rule(lower, online, 'in_person')
  ]) assert.throws(() => check(online, [candidate]), review)
})

test('an omitted directive and a genuine citation for the wrong group both require review', () => {
  const second = 'Classes X and XII are online.'
  const text = online + ' ' + second
  const a = rule(lower, online)
  assert.throws(() => check(text, [a]), review)
  assert.throws(() => check(text, [a, rule([10, 12], online)]), review)
  assert.doesNotThrow(() => check(text, [a, rule([10, 12], second)]))
})

test('normalizes numeric ranges, explicit exclusions and separate grade lists', () => {
  const line = 'Grades 1\u20135 excluding Grade 3 shall study online.'
  const text = line + ' ' + campus
  const b = rule([6, 7, 8, 9, 11], campus, 'in_person')
  assert.doesNotThrow(() => check(text, [rule([1, 2, 4, 5], line), b]))
  assert.throws(() => check(text, [rule(lower, line), b]), review)
})

test('hybrid must retain its condition and up to IX and XI excludes X', () => {
  const line = 'Students up to Class IX and Xl in a "Hybrid" Mode i.e. both in physical and online mode (wherever online mode is feasible).'
  const grades = [...lower, 6, 7, 8, 9, 11]
  const mode = 'hybrid_where_feasible'
  assert.doesNotThrow(() => check(line, [rule(grades, line, mode)]))
  assert.throws(() => check(line, [rule([...grades, 10], line, mode)]), review)
  assert.throws(() => check(line, [rule(grades, line.split(' i.e.')[0], mode)]), review)
})

test('connects a suspension to explicit online instruction and computes remaining grades from source', () => {
  const suspension = 'Physical classes for students of Nursery to Class Vare discontinued.'
  const directive = 'Ensure classes in online mode for these classes.'
  const other = 'Rest of the classes will continue as per Circular No. DE.23(28)/Sch.Br./2025/1054 dated 13.12.2025.'
  const text = [suspension, directive, other].join(' ')
  const inherited = rule(upper, other, 'inherit', '1054')
  const direct = rule(lower, directive)
  assert.doesNotThrow(() => check(text, [direct, inherited]))
  assert.throws(() => check(text, [direct, { ...inherited, ref: '2025' }]), review)
  assert.throws(() => check(text, [rule([...lower, 6], directive), { ...inherited, grades: upper.slice(1) }]), review)
  assert.throws(() => check(suspension, [rule(lower, suspension)]), review)
})

test('conflicting instructions, supersession and ambiguous clauses require review', () => {
  for (const suffix of [
    'Class IV will attend in person.', 'Circular 89 is superseded.',
    'Grades 2 to 1 are online.', 'Grade III must not attend online.',
    'Grades V to XIII are online.', 'Grades IV and VI may attend online.'
  ]) assert.throws(() => check(online + ' ' + suffix, [rule(lower, online)]), review)
})

test('verifies evidence on the correct page and allows equivalent grouping', () => {
  const split = [rule([1, 2], online), rule([3, 4, 5], online)]
  const input = [...pages(online), { page: 2, text: campus }]
  const b = { ...rule([6, 7, 8, 9, 11], campus, 'in_person'), page: 2 }
  assert.doesNotThrow(() => validateProposal(document([...split, b]), input))
  assert.throws(() => validateProposal(document(split), input), review)
})

test('same semantic rejection on both transports; no failover around a contradiction', async () => {
  const text = JSON.stringify(document([rule([...lower, 6], online)]))
  const client = { send: async () => ({ stopReason: 'end_turn', output: { message: { content: [{ text }] } } }) }
  const request = async () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] })
  for (const mode of ['bedrock', 'gemini', 'bedrock-fallback']) {
    const env = { AI_MODE: mode, AWS_REGION: 'test', BEDROCK_MODEL_ID: 'test', GEMINI_API_KEY: 'test' }
    const attempts = []
    const infer = configuredInference({ env, client, request, onAttempt: provider => attempts.push(provider) })
    await assert.rejects(infer({ pages: pages(online) }), review)
    assert.deepEqual(attempts, [mode === 'gemini' ? 'gemini' : 'bedrock'])
  }
})

test('ambiguous trailing exceptions and conditional online classes cannot become unconditional', () => {
  for (const line of [
    'Grades I-V must study online except III.',
    'Grades I-V will study online wherever feasible.',
    'Classes I-V will be online if the weather worsens.',
    'Grades I-V and above will study online.'
  ]) assert.throws(() => check(line, [rule(lower, line)]), review)
})

test('a real citation cannot replace the issuing header ID or date', () => {
  const source = 'GOVERNMENT OF DELHI No.DE.23(28)/Sch.Br./2025/87 CIRCULAR Dated: 09.12.2025 ' +
    'Grades seven to nine follow Circular 82 dated 01.12.2025.'
  const data = preparePages([{ page: 1, text: source }])
  const value = { id: '87', date: '2025-12-09', rules: [
    rule([7, 8, 9], 'Grades seven to nine follow Circular 82 dated 01.12.2025.', 'inherit', '82')
  ] }
  assert.doesNotThrow(() => validateProposal(value, data))
  assert.throws(() => validateProposal({ ...value, date: '2025-12-01' }, data), /Issuing header/)
  const other = pages(online + ' Previous circular 71 dated 13.12.2025.')
  assert.throws(() => validateProposal({ ...document([rule(lower, online)]), id: '71' }, other), /Issuing header/)
})
