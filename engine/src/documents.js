export const grades = Array.from({ length: 12 }, (_, i) => i + 1)
export const direct = new Set(['online_only', 'in_person', 'hybrid_where_feasible'])

export function check(condition, message) {
  if (!condition) throw new TypeError(message)
}

function nonblank(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function date(value) {
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  'Expected a valid YYYY-MM-DD date')
}

function byGrade(rules) {
  check(Array.isArray(rules), 'Expected a rules array')
  const index = new Map()
  for (const rule of rules) {
    check(Array.isArray(rule?.grades) && rule.grades.length, 'Expected rule grades')
    check(direct.has(rule.mode) || rule.mode === 'inherit', 'Invalid rule mode')
    check(rule.mode === 'inherit' ? nonblank(rule.ref) : rule.ref === undefined,
      'Only inheritance requires a reference')
    check(Number.isSafeInteger(rule.page) && rule.page > 0 && nonblank(rule.note),
      'Expected a positive evidence page and nonempty note')
    for (const grade of rule.grades) {
      check(grades.includes(grade), 'Invalid grade')
      if (!index.has(grade)) index.set(grade, new Map())
      const key = JSON.stringify([rule.mode, rule.ref, rule.page, rule.note])
      index.get(grade).set(key, rule)
    }
  }
  return index
}

export function buildIndex(documents, asOf) {
  date(asOf)
  check(Array.isArray(documents), 'Expected a document array')
  const ids = new Map()
  const latest = new Map()
  let newest = []
  for (const doc of documents) {
    date(doc?.date)
    if (doc.date > asOf) continue
    check(nonblank(doc.id), 'Expected a document ID')
    for (const field of ['url', 'method']) {
      if (field in doc) check(nonblank(doc[field]), 'Invalid ' + field)
    }
    const item = { id: doc.id, date: doc.date, index: byGrade(doc.rules) }
    if (!ids.has(item.id)) ids.set(item.id, new Map())
    const dates = ids.get(item.id)
    if (!dates.has(item.date)) dates.set(item.date, { id: item.id, date: item.date, variants: [] })
    dates.get(item.date).variants.push(item)
    if (!newest.length || item.date > newest[0].date) newest = []
    if (!newest.length || item.date === newest[0].date) newest.push(item)
    for (const grade of item.index.keys()) {
      const current = latest.get(grade)
      if (!current || item.date > current[0].date) latest.set(grade, [item])
      else if (item.date === current[0].date) current.push(item)
    }
  }
  const versions = new Map()
  for (const [id, dates] of ids) {
    versions.set(id, [...dates.keys()].sort().map(key => dates.get(key)))
  }
  return { versions, latest, newest }
}
