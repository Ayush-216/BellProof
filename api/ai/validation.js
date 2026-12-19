import { verifySemantics } from './semantics.js'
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

export function reviewError(message) {
  return Object.assign(new Error(message), { code: 'REVIEW_REQUIRED' })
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

// Evidence-only baseline for offline comparison. Inference must use validateProposal.
export function validateEvidence(value, pages) {
  const parsed = proposalSchema.safeParse(value)
  if (!parsed.success) throw reviewError('Invalid policy fields.')
  const result = parsed.data
  const source = pages.map(p => p.text).join(' ')
  const [year, month, day] = result.date.split('-')
  const dates = [result.date, ...['.', '/', '-'].map(sep => [day, month, year].join(sep))]
  if (!containsId(source, result.id) || !dates.some(date => source.includes(date))) {
    throw reviewError('Unverified circular number or date.')
  }

  const seen = new Set()
  for (const rule of result.rules) {
    const text = pages.find(p => p.page === rule.page)?.text
    rule.note = rule.note.replace(/\s+/g, ' ')
    if (!text?.includes(rule.note)) throw reviewError('Evidence missing from cited page.')
    if (rule.mode === 'inherit') {
      if (!rule.ref || rule.ref === result.id || !containsId(rule.note, rule.ref)) {
        throw reviewError('Unverified reference.')
      }
    } else if (rule.ref) {
      throw reviewError('Unexpected reference for a direct rule.')
    }
    for (const grade of rule.grades) {
      if (seen.has(grade)) throw reviewError('Overlapping grade assignments.')
      seen.add(grade)
    }
  }
  return result
}

// Match only an issuing header at the start of page one. A later citation can
// contain another perfectly real number and date, so presence alone is weak.
function verifyHeader(result, pages) {
  const text = pages.find(p => p.page === 1)?.text
  if (!text) return
  const match = /^(?:verified source header:\s*|government\b.{0,220}?\s+)?(?:circular\s+(?:no\.?\s*)?|no\.\s*)(?:[\w.()/-]*\/)?(\d{1,12})\s+(?:circular\s+)?dated:?\s*(\d{4}-\d{2}-\d{2}|\d{2}[./-]\d{2}[./-]\d{4})\b/i.exec(text)
  if (!match) return
  const [, id, date] = match
  const iso = date[4] === '-' ? date : date.split(/[./-]/).reverse().join('-')
  if (result.id !== id || result.date !== iso) throw reviewError('Issuing header disagrees with circular number or date.')
}

export function validateProposal(value, pages) {
  const result = validateEvidence(value, pages)
  verifyHeader(result, pages)
  verifySemantics(result, pages, reason => { throw reviewError('Semantic review: ' + reason + '.') })
  return result
}
