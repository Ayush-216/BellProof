import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectProposal, validateProposal } from './validation.js'
import { configuredInference } from './inferRules.js'
import { cases } from './benchmark/cases.js'

const rows = await cases()
const fixture = name => structuredClone(rows.find(row => row.name === name))
const inspect = ({ candidate, pages }) => inspectProposal(candidate, pages)

test('all benchmark reports agree with strict validation and never return rejected proposals', () => {
  for (const row of rows) {
    const { report, proposal } = inspect(row)
    assert.equal(report.status, row.valid ? 'VERIFIED_FOR_REVIEW' : 'REVIEW_REQUIRED', row.name)
    if (row.valid) {
      assert.deepEqual(proposal, validateProposal(row.candidate, row.pages))
      assert.deepEqual(report.findings, [])
    } else {
      assert.equal(proposal, null)
      assert.ok(report.findings.length)
      assert.throws(() => validateProposal(row.candidate, row.pages), error => {
        assert.deepEqual(error.report, report)
        assert.ok(!JSON.stringify(error).includes('evidence'))
        return error.code === 'REVIEW_REQUIRED'
      })
    }
  }
})

test('distinguishes a real quote from an unsupported grade and lists every extra grade', () => {
  const { report } = inspect(fixture('primary/added VI through VIII'))
  assert.equal(report.checks.quotation, 'pass')
  assert.equal(report.checks.scope, 'fail')
  assert.equal(report.checks.citation, 'not_applicable')
  assert.deepEqual(report.findings.map(f => f.grade), [6, 7, 8])
  assert.ok(report.findings.every(f => f.code === 'EXTRA_GRADE' && f.expected === null))
})

test('explains wrong references, evidence and modes with source and proposed values', () => {
  const { report } = inspect(fixture('1056/year as reference'))
  const ref = report.findings.find(f => f.code === 'WRONG_REFERENCE')
  assert.equal(ref.expected.ref, '1054')
  assert.equal(ref.proposed.ref, '2025')
  assert.equal(report.checks.citation, 'pass')
  assert.equal(report.checks.reference, 'fail')
  const wrong = inspect(fixture('1071/wrong group citation')).report
  assert.equal(wrong.checks.support, 'fail')
  assert.equal(wrong.checks.quotation, 'pass')
  const mode = inspect(fixture('1054/wrong mode')).report.findings[0]
  assert.equal(mode.expected.mode, 'hybrid_where_feasible')
  assert.equal(mode.proposed.mode, 'in_person')
})

test('invalid data, missing quotes and unresolved sources do not claim downstream success', () => {
  const row = fixture('1054/invented quotation')
  const { report } = inspect(row)
  assert.equal(report.evidence[0].quote, null)
  assert.equal(report.checks.directive, 'not_checked')
  assert.equal(inspectProposal({}, []).report.checks.input, 'fail')
  assert.equal(inspectProposal({}, row.pages).report.checks.schema, 'fail')
  const conflict = inspect(fixture('conflict')).report
  assert.equal(conflict.findings[0].grade, 3)
  assert.equal(conflict.checks.scope, 'not_checked')
  assert.equal(inspect(fixture('1056/cited date as issue date')).report.checks.header, 'fail')
})

test('header provenance and absent headers remain distinguishable', () => {
  const row = fixture('primary/correct')
  row.pages[0].text = 'Verified source header: No. 72 dated 12.01.2025. ' + row.candidate.rules[0].note
  assert.equal(inspect(row).report.header.supplied, true)
  row.pages[0].text = 'Archive entry 72 from 12.01.2025. ' + row.candidate.rules[0].note
  assert.equal(inspect(row).report.checks.header, 'not_checked')
})

test('opting into reports keeps legacy return values and cache isolation on both providers', async () => {
  const { candidate, pages } = fixture('primary/correct')
  const text = JSON.stringify(candidate)
  const client = { send: async () => ({ stopReason: 'end_turn', output: { message: { content: [{ text }] } } }) }
  const request = async () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] })
  for (const mode of ['gemini', 'bedrock']) {
    let attempts = 0
    const env = { AI_MODE: mode, AWS_REGION: 'test', BEDROCK_MODEL_ID: 'test', GEMINI_API_KEY: 'test' }
    const infer = configuredInference({ env, request, client, onAttempt: () => attempts++ })
    assert.deepEqual(await infer({ pages }), candidate)
    const a = await infer({ pages, withReport: true })
    a.report.evidence[0].grades.pop()
    assert.deepEqual(await infer({ pages, withReport: true }), inspectProposal(candidate, pages))
    assert.equal(attempts, 1)
  }
})

test('long source excerpts keep the actual directive visible', () => {
  const row = fixture('1054/wrong mode')
  row.pages[0].text = row.pages[0].text.replace('children up to', 'Background '.repeat(80) + 'children up to')
  const excerpt = inspect(row).report.findings[0].expected.excerpt
  assert.match(excerpt, /Hybrid/)
  assert.ok(excerpt.length <= 450)
  assert.ok(row.pages[0].text.includes(excerpt))
})
