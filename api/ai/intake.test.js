import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cases } from './benchmark/cases.js'
import { sampleBytes } from './directives.js'
import { createIntake } from './intake.js'

const rows = await cases()
const fixture = id => structuredClone(rows.find(r => r.name === id + '/correct').candidate)
const google = { AI_MODE: 'gemini', GEMINI_API_KEY: 'test' }
const aws = { AI_MODE: 'bedrock', AWS_REGION: 'test', BEDROCK_MODEL_ID: 'test' }
const fallback = { ...google, ...aws, AI_MODE: 'bedrock-fallback' }
const generated = value => Response.json({
  candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }]
})
const bedrock = value => ({ stopReason: 'end_turn', output: { message: { content: [{ text: JSON.stringify(value) }] } } })

test('reviewed mode gives the same trusted document for samples and uploads without calling AI', async () => {
  const ingest = createIntake({ env: {}, onAttempt: () => assert.fail() })
  for (const sampleId of ['1054', '1056', '1071']) {
    const sample = await ingest({ sampleId })
    assert.equal(sample.document.method, 'reviewed_fixture')
    assert.equal(sample.report, null)
    assert.deepEqual(await ingest({ bytes: await sampleBytes(sampleId) }), sample)
  }
})

test('rejects unknown IDs, mutated PDFs and ambiguous inputs before provider access', async () => {
  let attempts = 0
  const ingest = createIntake({ env: google, onAttempt: () => attempts++ })
  const bytes = await sampleBytes('1056')
  for (const input of [{}, { sampleId: '../1056' }, { sampleId: '1056', bytes },
    { bytes: Buffer.concat([bytes, Buffer.from('changed')]) }]) {
    const result = await ingest(input)
    assert.equal(result.document, null)
    assert.ok(result.issues.length)
  }
  assert.equal(attempts, 0)
})

test('1056 verified header reaches the model and cached report, independent of filename', async () => {
  let calls = 0
  const ingest = createIntake({ env: google, request: async (_, options) => {
    calls++
    const pages = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text)
    assert.match(pages[0].text, /^Verified source header: No. 1056 dated 15.12.2025/)
    return generated(fixture('1056'))
  } })
  const first = await ingest({ sampleId: '1056' })
  assert.equal(first.report.header.supplied, true)
  assert.equal(first.report.checks.intake, 'pass')
  first.report.findings.push('mutated')
  const cached = await ingest({ bytes: await sampleBytes('1056'), filename: '1071.pdf' })
  assert.equal(cached.document.method, 'gemini')
  assert.deepEqual(cached.report.findings, [])
  assert.equal(calls, 1)
})

test('simultaneous Bedrock success and fallback retain the correct provider on cache hits', async () => {
  const client = { async send(command) {
    if (command.input.messages[0].content[0].text.includes('/1071')) return bedrock(fixture('1071'))
    throw Object.assign(new Error('Operation not allowed'), { name: 'ValidationException' })
  } }
  let calls = 0
  const ingest = createIntake({ env: fallback, client, onAttempt: () => calls++,
    request: async () => generated(fixture('1054')) })
  for (let i = 0; i < 2; i++) {
    const results = await Promise.all(['1054', '1071'].map(sampleId => ingest({ sampleId })))
    assert.deepEqual(results.map(r => r.document?.method), ['gemini', 'bedrock'])
    assert.deepEqual(results.map(r => r.report.circularId), ['1054', '1071'])
  }
  assert.equal(calls, 3)
})

test('incorrect grades retain review findings without trying another provider', async () => {
  const wrong = fixture('1054')
  wrong.rules[0].grades.push(10)
  const attempts = []
  const ingest = createIntake({ env: fallback, client: { send: async () => bedrock(wrong) },
    onAttempt: name => attempts.push(name), request: async () => generated(fixture('1054')) })
  const result = await ingest({ sampleId: '1054' })
  assert.equal(result.document, null)
  assert.equal(result.report.findings[0].code, 'EXTRA_GRADE')
  assert.deepEqual(attempts, ['bedrock'])
})

test('intake can block a semantically matching but incomplete literal excerpt', async () => {
  const short = fixture('1054')
  short.rules[0].note = short.rules[0].note.slice(short.rules[0].note.indexOf('"Hybrid"'))
  const ingest = createIntake({ env: google, request: async () => generated(short) })
  const result = await ingest({ sampleId: '1054' })
  assert.equal(result.document, null)
  assert.equal(result.report.status, 'REVIEW_REQUIRED')
  assert.equal(result.report.checks.intake, 'fail')
  assert.equal(result.report.findings[0].code, 'INTAKE_REJECTED')
})

test('overall deadline cancels the provider and prevents a late fallback', async () => {
  const attempts = []
  const client = { send(_, { abortSignal }) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(bedrock(fixture('1054'))), 500)
      abortSignal.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(abortSignal.reason)
      }, { once: true })
    })
  } }
  const ingest = createIntake({ env: fallback, totalTimeoutMs: 20, client,
    request: async () => generated(fixture('1054')), onAttempt: p => attempts.push(p) })
  const result = await ingest({ sampleId: '1054' })
  assert.equal(result.document, null)
  assert.match(result.issues[0], /timed out/)
  assert.deepEqual(attempts, ['bedrock'])
})
