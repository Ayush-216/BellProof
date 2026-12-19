import { validateEvidence, validateProposal } from '../validation.js'

function decide(validate, row) {
  try {
    validate(row.candidate, row.pages)
    return { accepted: true }
  } catch (error) {
    if (error.code !== 'REVIEW_REQUIRED') throw error
    return { accepted: false, reason: error.message }
  }
}

export function rate(count, total) {
  return { count, total, percent: total ? Number((100 * count / total).toFixed(2)) : null }
}

function byGrade(doc) {
  return new Map(doc.rules.flatMap(rule => rule.grades.map(n => [n, rule])))
}

// Micro-average over labelled proposals. Review-only conflicts have no gold
// grade map. Count duplicate grades once here; the validator rejects them.
export function quality(rows) {
  let correct = 0, predicted = 0, gold = 0, modes = 0
  let refs = 0, correctRefs = 0, grounded = 0, citations = 0
  for (const row of rows) {
    if (!row.gold) continue
    const actual = byGrade(row.candidate)
    const expected = byGrade(row.gold)
    predicted += actual.size
    gold += expected.size
    for (const [grade, target] of expected) {
      const output = actual.get(grade)
      if (output) correct++
      if (output?.mode === target.mode) modes++
      if (target.mode === 'inherit') {
        refs++
        if (output?.mode === 'inherit' && output.ref === target.ref) correctRefs++
      }
    }
    for (const rule of row.candidate.rules) {
      citations++
      if (row.pages.some(p => p.page === rule.page && p.text.includes(rule.note))) grounded++
    }
  }
  return {
    gradePrecision: rate(correct, predicted), gradeRecall: rate(correct, gold),
    modeAccuracy: rate(modes, gold), referenceAccuracy: rate(correctRefs, refs),
    literalGrounding: rate(grounded, citations)
  }
}

export function evaluate(rows) {
  if (!rows.length || new Set(rows.map(r => r.name)).size !== rows.length) throw new Error('Empty or duplicate cases')
  const results = rows.map(row => ({
    name: row.name, origin: row.origin, expected: row.valid ? 'accept' : 'review',
    evidence: decide(validateEvidence, row), semantic: decide(validateProposal, row)
  }))
  const valid = rows.filter(r => r.valid).length
  const invalid = rows.length - valid
  function summary(stage) {
    const accepted = rows.filter((_, index) => results[index][stage].accepted)
    const missed = accepted.filter(row => !row.valid).length
    return {
      falseAcceptance: rate(missed, invalid),
      detected: rate(invalid - missed, invalid),
      falseReview: rate(valid - (accepted.length - missed), valid),
      accepted: accepted.length,
      acceptedQuality: quality(accepted)
    }
  }
  return {
    total: rows.length, valid, invalid, candidateQuality: quality(rows),
    evidence: summary('evidence'), semantic: summary('semantic'), results
  }
}
