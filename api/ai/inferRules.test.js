import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { configuredInference } from './inferRules.js'
import { compareRules } from './evaluate.js'

const env = { AI_MODE: 'bedrock', AWS_REGION: 'us-east-1', BEDROCK_MODEL_ID: 'test-model' }
const online = { grades: [1, 2], mode: 'online_only', page: 1, note: 'Grades I and II must study online.' }
const inherit = { grades: [3, 4], mode: 'inherit', page: 1, note: 'Grades III and IV follow order 89.', ref: '89' }
const proposal = { id: '94', date: '2025-12-15', rules: [online, inherit] }
const pages = [{ page: 1, text: 'Circular 94 dated 15.12.2025. ' + online.note + ' ' + inherit.note }]

function response(text = JSON.stringify(proposal)) {
  return {
    stopReason: 'end_turn',
    output: { message: { content: [{ text }] } },
    usage: { inputTokens: 110, outputTokens: 60 }
  }
}

test('reviewed mode skips the client and misconfiguration fails early', () => {
  assert.equal(configuredInference({ env: {} }), undefined)
  assert.throws(() => configuredInference({ env: { AI_MODE: 'bedrock' } }))
  assert.throws(() => configuredInference({ env: { ...env, AI_MODE: 'typo' } }))
})

test('Converse request contains only page data, coalesces calls and isolates cached values', async () => {
  const usage = []
  let calls = 0
  const client = { async send(command, options) {
    calls++
    assert.ok(command instanceof ConverseCommand)
    assert.ok(options.abortSignal instanceof AbortSignal)
    assert.equal(command.input.modelId, 'test-model')
    assert.equal(command.input.inferenceConfig.maxTokens, 1000)
    assert.deepEqual(JSON.parse(command.input.messages[0].content[0].text), pages)
    return response()
  } }
  const infer = configuredInference({ env, client, onUsage: event => usage.push(event) })
  const [a, b] = await Promise.all([infer({ pages }), infer({ pages })])
  a.rules.pop()
  assert.deepEqual(b, proposal)
  assert.deepEqual(await infer({ pages }), proposal)
  assert.equal(calls, 1)
  assert.deepEqual(usage, [response().usage])
})

test('invalid and oversized pages are rejected before inference', async () => {
  let calls = 0
  const client = { send() { calls++ } }
  const infer = configuredInference({ env, client })
  for (const input of [[], [...pages, ...pages], [{ page: 1, text: 'x'.repeat(12001) }]]) {
    await assert.rejects(infer({ pages: input }), { code: 'REVIEW_REQUIRED' })
  }
  assert.equal(calls, 0)
})

test('invalid model responses cannot pass validation or poison a retry', async () => {
  const bad = [
    response('invalid'),
    { ...response(), stopReason: 'max_tokens' },
    ...[
      { date: '2025-02-30' }, { id: '111' }, { date: '2025-12-16' },
      { rules: [{ ...online, page: 2 }] },
      { rules: [{ ...online, grades: [13] }] },
      { rules: [{ ...online, note: 'This excerpt is invented.' }] },
      { rules: [online, online] },
      { rules: [{ ...inherit, ref: '11' }] },
      { rules: [{ ...inherit, ref: undefined }] }
    ].map(change => response(JSON.stringify({ ...proposal, ...change })))
  ]
  for (const invalid of bad) {
    const queue = [invalid, response()]
    const infer = configuredInference({ env, client: { send: async () => queue.shift() } })
    await assert.rejects(infer({ pages }), { code: 'REVIEW_REQUIRED' })
    assert.deepEqual(await infer({ pages }), proposal)
  }
})

test('AWS failure is surfaced without exposing provider details', async () => {
  const client = { async send() { throw Object.assign(new Error('private detail'), { name: 'AccessDeniedException' }) } }
  const infer = configuredInference({ env, client })
  await assert.rejects(infer({ pages }), error => {
    assert.match(error.message, /AccessDeniedException/)
    assert.doesNotMatch(error.message, /private detail/)
    return error.code === 'REVIEW_REQUIRED'
  })
})

test('timeout aborts a pending model call', async () => {
  const client = { send(command, { abortSignal }) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 500)
      abortSignal.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(abortSignal.reason)
      })
    })
  } }
  const infer = configuredInference({ env, client, timeoutMs: 5 })
  await assert.rejects(infer({ pages }), /timeout/)
})

test('a shared adapter caps attempts even when the provider fails', async () => {
  let calls = 0
  const client = { async send() { calls++; throw new Error() } }
  const infer = configuredInference({ env, client })
  for (let i = 0; i < 10; i++) await assert.rejects(infer({ pages }), /Bedrock call failed/)
  await assert.rejects(infer({ pages }), /limit reached/)
  assert.equal(calls, 10)
})

test('evaluation accepts equivalent grouping and detects wrong scope, mode, page and ref', () => {
  const split = [1, 2].map(grade => ({ ...online, grades: [grade] }))
  assert.deepEqual(compareRules({ ...proposal, rules: [...split, inherit] }, proposal), [])
  const changes = compareRules({ ...proposal, rules: [{ ...online, grades: [1], mode: 'in_person', page: 2 },
    { ...inherit, ref: '77' }] }, proposal)
  for (const field of ['grade 1 mode', 'grade 1 page', 'grade 2 mode', 'grade 3 ref']) {
    assert.ok(changes.includes(field))
  }
})

const google = { AI_MODE: 'gemini', GEMINI_API_KEY: 'fake-test-key' }
const fallback = { ...env, ...google, AI_MODE: 'bedrock-fallback' }
const denied = { async send() {
  throw Object.assign(new Error('Operation not allowed'), { name: 'ValidationException' })
} }
function generated(value = proposal, finishReason = 'STOP') {
  return Response.json({
    candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(value) }] } }],
    usageMetadata: { promptTokenCount: 101, candidatesTokenCount: 19 }
  })
}

test('Gemini requires a key and rejects malformed model IDs', () => {
  assert.throws(() => configuredInference({ env: { AI_MODE: 'gemini' } }))
  assert.throws(() => configuredInference({ env: { ...google, GEMINI_MODEL_ID: '../bad' } }))
  assert.throws(() => configuredInference({ env: { ...google, AI_MODE: 'bedrock-fallback' } }))
})

test('direct Gemini sends pages only, protects the key and caches validated output', async () => {
  const calls = []
  const usage = []
  const request = async (url, options) => {
    calls.push({ url, options })
    return generated()
  }
  const infer = configuredInference({ env: google, request, onUsage: event => usage.push(event) })
  assert.deepEqual(await infer({ pages }), proposal)
  assert.deepEqual(await infer({ pages }), proposal)
  assert.equal(calls.length, 1)
  const [{ url, options }] = calls
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent')
  assert.equal(options.headers['x-goog-api-key'], google.GEMINI_API_KEY)
  assert.equal(options.redirect, 'error')
  assert.ok(!options.body.includes(google.GEMINI_API_KEY))
  const body = JSON.parse(options.body)
  assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), pages)
  assert.equal(body.generationConfig.responseMimeType, 'application/json')
  assert.deepEqual(usage, [{ inputTokens: 101, outputTokens: 19 }])
})

test('opt-in fallback handles the observed AWS restriction and shares the call limit', async () => {
  const attempts = []
  const infer = configuredInference({ env: fallback, client: denied, request: async () => generated(),
    onAttempt: provider => attempts.push(provider) })
  for (let n = 0; n < 5; n++) {
    assert.deepEqual(await infer({ pages: [{ page: 1, text: pages[0].text + n }] }), proposal)
  }
  await assert.rejects(infer({ pages }), /limit reached/)
  assert.deepEqual(attempts, Array(5).fill(['bedrock', 'gemini']).flat())
})

test('Bedrock success, invalid output, guardrail blocks and explicit Bedrock mode never call Google', async () => {
  let calls = 0
  const request = async () => { calls++; return generated() }
  const queue = [response('bad'), { ...response(), stopReason: 'guardrail_intervened' }, response()]
  const infer = configuredInference({ env: fallback, client: { send: async () => queue.shift() }, request })
  await assert.rejects(infer({ pages }), /invalid JSON/)
  await assert.rejects(infer({ pages }), /blocked/)
  assert.deepEqual(await infer({ pages }), proposal)
  await assert.rejects(configuredInference({ env, client: denied, request })({ pages }), /ValidationException/)
  assert.equal(calls, 0)
})

test('Gemini failures, unsupported evidence and truncated output require review without leaking secrets', async () => {
  for (const request of [
    async () => { throw new Error(google.GEMINI_API_KEY) },
    async () => new Response(google.GEMINI_API_KEY, { status: 429 }),
    async () => generated(proposal, 'MAX_TOKENS'),
    async () => generated({ ...proposal, rules: [{ ...online, note: 'This excerpt is invented.' }] }),
    async () => Response.json({ candidates: [] })
  ]) {
    const infer = configuredInference({ env: google, request })
    await assert.rejects(infer({ pages }), error =>
      error.code === 'REVIEW_REQUIRED' && !error.message.includes(google.GEMINI_API_KEY))
  }
})
