import { compareSemantics } from './semantics.js'
import { z } from 'zod'

const number = z.string().regex(/^\d{1,12}$/)
const grade = z.number().int().min(1).max(12)
const page = z.number().int().positive()
const pagesSchema = z.array(z.strictObject({
  page, text: z.string().trim().min(1).max(12000)
})).min(1).max(10)

const proposalSchema = z.strictObject({
  id: number,
  date: z.iso.date(),
  rules: z.array(z.strictObject({
    grades: z.array(grade).min(1).max(12),
    mode: z.enum(['online_only', 'in_person', 'hybrid_where_feasible', 'inherit']),
    page,
    note: z.string().trim().min(12).max(450),
    ref: number.optional()
  })).min(1).max(12)
})

export function reviewError(message, failure) {
  return Object.assign(new Error(message), { code: 'REVIEW_REQUIRED', failure })
}

export function preparePages(input) {
  const parsed = pagesSchema.safeParse(input)
  if (!parsed.success) throw reviewError('Invalid or empty page input.')
  const pages = parsed.data.map(({ page, text }) => ({ page, text: text.replace(/\s+/g, ' ') }))
  if (new Set(pages.map(p => p.page)).size !== pages.length) {
    throw reviewError('Duplicate page number.')
  }
  if (JSON.stringify(pages).length > 14000) throw reviewError('Submit only relevant directive pages.')
  return pages
}

function containsId(text, id) {
  return new RegExp('\\b' + id + '\\b').test(text)
}

const checks = ['input', 'schema', 'identity', 'date', 'header', 'quotation', 'overlap',
  'citation', 'directive', 'scope', 'mode', 'reference', 'support']

function emptyReport() {
  return {
    version: 1, status: 'REVIEW_REQUIRED', circularId: null, date: null,
    checks: Object.fromEntries(checks.map(name => [name, 'not_checked'])),
    evidence: [], findings: []
  }
}

function fail(report, check, code, message, details = {}) {
  report.checks[check] = 'fail'
  report.findings.push({ check, code, message, ...details })
}

function inspectEvidence(value, pages, report) {
  const parsed = proposalSchema.safeParse(value)
  if (!parsed.success) return fail(report, 'schema', 'INVALID_FIELDS', 'Invalid policy fields.')
  const result = parsed.data
  const { checks } = report
  report.circularId = result.id
  report.date = result.date
  checks.schema = 'pass'
  const source = pages.map(p => p.text).join(' ')
  const [year, month, day] = result.date.split('-')
  const dates = [result.date, ...['.', '/', '-'].map(sep => [day, month, year].join(sep))]
  if (containsId(source, result.id)) checks.identity = 'pass'
  else fail(report, 'identity', 'UNKNOWN_ID', 'Circular number missing from source.')
  if (dates.some(date => source.includes(date))) checks.date = 'pass'
  else fail(report, 'date', 'UNKNOWN_DATE', 'Issue date missing from source.')

  const seen = new Set()
  checks.quotation = checks.overlap = 'pass'
  checks.citation = 'not_applicable'
  for (const [index, rule] of result.rules.entries()) {
    const text = pages.find(p => p.page === rule.page)?.text
    rule.note = rule.note.replace(/\s+/g, ' ')
    const details = { rule: index + 1, page: rule.page }
    const matched = Boolean(text?.includes(rule.note))
    report.evidence.push({ ...details, grades: [...rule.grades], mode: rule.mode,
      ref: rule.ref, quote: matched ? rule.note : null })
    if (!matched) fail(report, 'quotation', 'MISSING_QUOTE', 'Evidence missing from cited page.', details)
    if (rule.mode === 'inherit') {
      if (!rule.ref || rule.ref === result.id || !containsId(rule.note, rule.ref)) {
        fail(report, 'citation', 'BAD_CITATION', 'Unverified reference.', details)
      } else if (checks.citation !== 'fail') checks.citation = 'pass'
    } else if (rule.ref) {
      fail(report, 'citation', 'UNEXPECTED_REFERENCE', 'Unexpected reference for a direct rule.', details)
    }
    for (const grade of rule.grades) {
      if (seen.has(grade)) fail(report, 'overlap', 'DUPLICATE_GRADE', 'Overlapping grade assignments.', { ...details, grade })
      seen.add(grade)
    }
  }
  return result
}

function requireValid(proposal, report) {
  if (!report.findings.length) return proposal
  const first = report.findings[0]
  const semantic = ['directive', 'scope', 'mode', 'reference', 'support'].includes(first.check)
  const error = reviewError((semantic ? 'Semantic review: ' : '') + first.message)
  Object.defineProperty(error, 'report', { value: report })
  throw error
}

// Offline comparison only. Inference always runs the complete verifier.
export function validateEvidence(value, pages) {
  const report = emptyReport()
  return requireValid(inspectEvidence(value, pages, report), report)
}

// Match only an issuing header at the start of page one. A later citation can
// contain another perfectly real number and date, so presence alone is weak.
function readHeader(pages) {
  const text = pages.find(p => p.page === 1)?.text
  if (!text) return
  const match = /^(?:verified source header:\s*|government\b.{0,220}?\s+)?(?:circular\s+(?:no\.?\s*)?|no\.\s*)(?:[\w.()/-]*\/)?(\d{1,12})\s+(?:circular\s+)?dated:?\s*(\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/i.exec(text)
  if (!match) return
  const [, id, date] = match
  const iso = date[4] === '-' ? date : date.split(/[./-]/).reverse().join('-')
  return { id, date: iso, page: 1, supplied: /^verified source header:/i.test(text) }
}

// This is the only full validation path. A failed inspection never returns a
// usable proposal. Source excerpts are intended for authorized reviewers only.
export function inspectProposal(value, input) {
  const report = emptyReport()
  const blocked = { proposal: null, report }
  let pages
  try {
    pages = preparePages(input)
  } catch (error) {
    if (error.code !== 'REVIEW_REQUIRED') throw error
    fail(report, 'input', 'INVALID_PAGES', error.message)
    return blocked
  }
  const { checks } = report
  checks.input = 'pass'
  const proposal = inspectEvidence(value, pages, report)
  if (!proposal) return blocked
  const header = readHeader(pages)
  if (header) {
    report.header = header
    if (proposal.id !== header.id || proposal.date !== header.date) {
      fail(report, 'header', 'HEADER_MISMATCH', 'Issuing header disagrees with circular number or date.', { page: 1 })
    } else checks.header = 'pass'
  }
  if (report.findings.length) return blocked
  // Ambiguous source language prevents comparisons, unlike a wrong proposal
  // where we can still explain every affected grade.
  let differences
  try {
    differences = compareSemantics(proposal, pages, (reason, details) => {
      throw Object.assign(reviewError(reason), { details })
    })
  } catch (error) {
    if (error.code !== 'REVIEW_REQUIRED') throw error
    fail(report, 'directive', 'UNRESOLVED_SOURCE', error.message + '.', error.details)
    return blocked
  }
  checks.directive = checks.scope = 'pass'
  for (const diff of differences) fail(report, diff.check, diff.code, diff.message, diff)
  if (checks.scope === 'pass') {
    checks.mode = checks.mode === 'fail' ? 'fail' : 'pass'
    checks.support = checks.support === 'fail' ? 'fail' : 'pass'
    if (checks.reference !== 'fail') checks.reference = checks.citation
  }
  if (report.findings.length) return blocked
  report.status = 'VERIFIED_FOR_REVIEW'
  return { proposal, report }
}

export function validateWithReport(value, pages) {
  const inspection = inspectProposal(value, pages)
  requireValid(inspection.proposal, inspection.report)
  return inspection
}

export function validateProposal(value, pages) {
  return validateWithReport(value, pages).proposal
}
