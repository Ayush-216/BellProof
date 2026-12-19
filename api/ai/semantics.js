// Independent of inference providers. Parse only supported English directives.
// Unknown or contradictory instructions must not produce a positive decision.
const grades = Array.from({ length: 12 }, (_, i) => i + 1)
const roman = 'I II III IV V VI VII VIII IX X XI XII'.split(' ')
const label = String.raw`(?:class(?:es)?|grades?)`
const words = 'one two three four five six seven eight nine ten eleven twelve'.split(' ')
const number = String.raw`(?:[ivx]+|\d+|${words.join('|')})\b`
const start = new RegExp(String.raw`\b(?:(up\s*to|nursery\s+to)\s+(?:${label}\s+)?|${label}\s+(?:(up\s*to)\s+|from\s+)?)(?=${number})`, 'i')
const item = new RegExp(String.raw`^(${number})(?:\s*(?:-|to\b|through\b)\s*(?:${label}\s+)?(${number}))?`, 'i')
const separator = new RegExp(String.raw`^\s*(?:,\s*(?:and\b)?|&|and\b)\s*(?:${label}\s+)?(?=${number})`, 'i')
const exclusion = new RegExp(String.raw`^\s*,?\s*(?:except(?:\s+for)?|excluding|other than)\s+(?:${label}\s+)?`, 'i')
const exceptions = /\b(?:except|excluding|other than|exempt\w*)\b/i
const remainder = /\b(?:rest of (?:the )?|all other |remaining |other )(?:classes|grades)\b/i
const physical = /\b(?:physical|in[- ]person|on campus|offline)\b/i
const feasible = /\b(?:feasible|where(?:ver)? (?:available|possible))\b/i
const continuation = /\b(?:follow(?:s|ing)?|continu\w*|remain(?:s)?|as per|in accordance with)\b/i
const reference = /\b(?:circular|order)\s*(?:no\.?\s*)?(?:[\w.()/-]*\/)?(\d{1,12})\b/gi

function grade(token, reject) {
  const value = Number(token) || words.indexOf(token.toLowerCase()) + 1 || roman.indexOf(token.toUpperCase()) + 1
  if (!grades.includes(value)) reject('unsupported grade')
  return value
}

function scopeOf(text, reject) {
  // Correct only the grade tokens in the parsing copy, never the evidence.
  const copy = text.replace(/[\u2013\u2014]/g, '-').replace(/\bXl\b/g, 'XI')
    .replace(/\bClass Vare\b/g, 'Class V are')
  const match = start.exec(copy)
  if (!match) return null
  let tail = copy.slice(match.index + match[0].length)
  let upTo = Boolean(match[1] || match[2])
  let removing = false
  const scope = new Set()
  while (true) {
    const part = item.exec(tail)
    if (!part || (upTo && part[2])) reject('ambiguous grade expression')
    const first = upTo ? 1 : grade(part[1], reject)
    const last = grade(part[2] ?? part[1], reject)
    if (first > last) reject('reversed range')
    for (let n = first; n <= last; n++) {
      if (removing) {
        if (!scope.delete(n)) reject('unclear grade exclusion')
      } else scope.add(n)
    }
    upTo = false
    tail = tail.slice(part[0].length)
    const except = exclusion.exec(tail)
    const next = except || separator.exec(tail)
    if (!next) break
    if (except) removing = true
    tail = tail.slice(next[0].length)
  }
  const unfinished = /^\s*(?:-|\/|to\b|through\b|or\b|(?:and\s+)?(?:above|below|onwards)\b)/i
  if (!scope.size || start.test(tail) || unfinished.test(tail) ||
      exceptions.test(tail) || exceptions.test(copy.slice(0, match.index))) {
    reject('ambiguous grade scope')
  }
  return [...scope]
}

function readPage({ page, text }, reject) {
  const facts = []
  let suspended
  let offset = 0
  const clauses = text.split(/(?<!\bNo\.)(?<!\bi\.e\.)(?<=[.;!?])\s+|\s+(?:whereas|while)\s+/i)
  for (const clause of clauses) {
    const index = text.indexOf(clause, offset)
    offset = index + clause.length
    if (/\b(?:supersed\w*|supersession|rescind\w*|withdraw\w*|revok\w* (?:the )?(?:order|circular)|(?:order|circular) [^.]*?\b(?:revoked|cancelled))\b/i.test(clause)) {
      reject('possible supersession requires review')
    }
    if (/\bsub(?:ject)?\s*:/i.test(clause)) continue
    const remaining = remainder.test(clause)
    const scope = scopeOf(clause, reject)
    const follows = continuation.test(clause)
    const refs = [...clause.matchAll(reference)].map(match => match[1])
    const online = /\bonline\b/i.test(clause)
    const campus = physical.test(clause)
    const hybrid = /\bhybrid\b/i.test(clause)
    const linked = /\bthese (?:classes|grades)\b/i.test(clause)
    if (!scope && !remaining && !linked) {
      if (exceptions.test(clause) || ((campus || hybrid || online || follows) && /\b(?:class(?:es)?|grades?)\b/i.test(clause))) reject('missing grade scope')
      continue
    }
    if (/\b(?:not|never|unless|may|might|supersed\w*|revok\w*|rescind\w*|cancel\w*|withdraw\w*)\b/i.test(clause)) {
      reject('conditional, negative or superseded instruction')
    }
    if (!hybrid && (feasible.test(clause) || /\b(?:if|wherever|subject to)\b/i.test(clause))) {
      reject('conditional attendance cannot be treated as unconditional')
    }
    if (suspended && !linked) reject('unresolved physical suspension')
    if (linked && !suspended) reject('unclear grade reference')
    if (campus && !online && /\b(?:discontinued|suspended)\b/i.test(clause)) {
      if (!scope) reject('unclear physical suspension')
      suspended = { scope }
      continue
    }
    if (/\b(?:suspended|discontinued|optional|prohibited|closed)\b/i.test(clause)) reject('unclear attendance restriction')
    let mode
    let ref
    if (refs.length && follows) {
      if (refs.length !== 1 || hybrid || campus || online) reject('ambiguous inherited instruction')
      mode = 'inherit'
      ref = refs[0]
    } else if (hybrid && feasible.test(clause)) mode = 'hybrid_where_feasible'
    else if (!hybrid && online && !campus) mode = 'online_only'
    else if (!hybrid && campus && !online) mode = 'in_person'
    else reject('unsupported attendance instruction')
    if (remaining && scope) reject('mixed grade scopes')
    if (linked && (scope || remaining || mode !== 'online_only')) reject('ambiguous continuation')
    facts.push({ page, text, index, clause, mode, ref, scope: suspended?.scope ?? scope })
    suspended = undefined
  }
  if (suspended) reject('suspension alone does not imply online classes')
  return facts
}

function supports(fact, note) {
  // A quote can span sentences. Require the relevant cue in their shared text.
  for (let pos = fact.text.indexOf(note); pos >= 0; pos = fact.text.indexOf(note, pos + 1)) {
    const from = Math.max(pos, fact.index)
    const to = Math.min(pos + note.length, fact.index + fact.clause.length)
    if (from < to && containsCue(fact, fact.text.slice(from, to))) return true
  }
  return false
}

function containsCue(fact, overlap) {
  switch (fact.mode) {
    case 'inherit': return [...overlap.matchAll(reference)].some(match => match[1] === fact.ref)
    case 'hybrid_where_feasible': return /\bhybrid\b/i.test(overlap) && feasible.test(overlap)
    case 'online_only': return /\bonline\b/i.test(overlap)
    case 'in_person': return physical.test(overlap)
  }
}

function sourceExcerpt({ clause }) {
  if (clause.length <= 450) return clause
  const cue = start.exec(clause) ?? remainder.exec(clause) ?? /\b(?:hybrid|online|physical)\b/i.exec(clause)
  const offset = Math.max(0, Math.min((cue?.index ?? 0) - 100, clause.length - 450))
  const window = clause.slice(offset, offset + 450)
  return offset ? window.slice(window.indexOf(' ') + 1) : window
}

// Complete the independent parse before comparing, so a conflicting source
// never leaves a partially trusted grade map in an administrator's report.
export function compareSemantics(proposal, pages, reject) {
  const facts = pages.flatMap(page => readPage(page, reason => reject(reason, { page: page.page })))
  const explicit = new Set(facts.flatMap(f => f.scope ?? []))
  const rest = grades.filter(n => !explicit.has(n))
  const expected = new Map()
  for (const fact of facts) {
    if (!fact.scope && (!explicit.size || !rest.length)) reject('unresolved remaining grades', { page: fact.page })
    for (const n of fact.scope ?? rest) {
      const sources = expected.get(n) ?? []
      const conflict = sources.find(s => s.mode !== fact.mode || s.ref !== fact.ref)
      if (conflict) reject('conflicting directives for grade ' + n, {
        grade: n, page: fact.page, conflictingPage: conflict.page
      })
      sources.push(fact)
      expected.set(n, sources)
    }
  }
  const differences = []
  for (const grade of grades) {
    const sources = expected.get(grade)
    const rule = proposal.rules.find(r => r.grades.includes(grade))
    if (!sources && !rule) continue
    const source = sources?.[0]
    const details = {
      grade,
      expected: source ? { mode: source.mode, ref: source.ref, page: source.page, excerpt: sourceExcerpt(source) } : null,
      proposed: rule ? { mode: rule.mode, ref: rule.ref, page: rule.page } : null
    }
    function flag(check, code, message) {
      differences.push({ check, code, message: 'Grade ' + grade + ' ' + message, ...details })
    }
    if (!source) flag('scope', 'EXTRA_GRADE', 'is outside the source scope.')
    else if (!rule) flag('scope', 'MISSING_GRADE', 'is missing from the proposal.')
    else {
      if (source.mode !== rule.mode) flag('mode', 'WRONG_MODE', 'has a different attendance mode.')
      if (source.ref !== rule.ref) flag('reference', 'WRONG_REFERENCE', 'has a different circular reference.')
      if (!sources.some(s => s.page === rule.page && supports(s, rule.note))) {
        flag('support', 'WRONG_PASSAGE', 'needs a passage supporting this directive.')
      }
    }
  }
  return differences
}
