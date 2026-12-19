const unknown = 'Available circulars do not establish this grade’s mode. Check with the school.'

// A scope explanation is our own annotation. Only cite a page present in the source.
function scope(item) {
  const rules = [...item.index.values()].flatMap(group => [...group.values()])
  const pages = new Set(rules.map(rule => rule.page))
  const hybrid = rules.every(rule => rule.mode === 'hybrid_where_feasible')
  const note = hybrid ? 'This grade is outside the stated scope of the hybrid rule.'
    : 'This circular does not specify an instruction for this grade.'
  return [...pages].map(page => ({ id: item.id, page, note }))
}

function signature(item, grade) {
  return JSON.stringify([item.date, [...(item.index.get(grade)?.keys() ?? [])].sort()])
}

// Find the last version that existed at the referencing date. Earlier versions
// are also visited for evidence. A reused ID always blocks a final instruction.
function lastEligible(history, from) {
  if (!from || history.at(-1).date <= from) return history.length - 1
  let low = 0
  let high = history.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (history[mid].date <= from) low = mid + 1
    else high = mid
  }
  return low - 1
}

export function resolveGrade({ versions, latest, newest }, grade) {
  const roots = latest.get(grade) ?? newest
  const active = new Set()
  const done = new Set()
  const blocks = []
  const modes = new Set()
  const issues = new Set()
  const stack = [...new Set(roots.map(item => item.id))].sort().map(id => ({ id }))

  // Iterative DFS. Reverse finishing order puts each amendment before its sources,
  // even when both also appear as same-day roots or share an ancestor.
  while (stack.length) {
    const { id, from, block, position } = stack.pop()
    if (block) {
      active.delete(block.group)
      done.add(block.group)
      blocks.push(block)
      continue
    }
    const history = versions.get(id)
    if (!history) {
      issues.add('The referenced circular is unavailable.')
      continue
    }
    const index = position ?? lastEligible(history, from)
    if (index < 0) {
      issues.add('A circular refers to a later instruction.')
      continue
    }
    const group = history[index]
    const { variants, date } = group
    if (active.has(group)) issues.add('Circular inheritance detected. Check with the school.')
    if (active.has(group) || done.has(group)) continue
    active.add(group)
    const entries = []
    const refs = new Set()
    const instructions = new Set()
    if (history.length > 1 || new Set(variants.map(item => signature(item, grade))).size > 1) {
      issues.add('Conflicting versions of the same circular.')
    }
    for (const item of variants) {
      const rules = item.index.get(grade)
      if (!rules) {
        issues.add(unknown)
        for (const entry of scope(item)) entries.push(entry)
        continue
      }
      for (const rule of rules.values()) {
        entries.push({ id, page: rule.page, note: rule.note })
        instructions.add(JSON.stringify([rule.mode, rule.ref]))
        if (rule.mode === 'inherit') refs.add(rule.ref)
        else modes.add(rule.mode)
      }
    }
    if (instructions.size > 1) issues.add('Overlapping instructions disagree for this grade.')
    entries.sort((a, b) =>
      a.page - b.page || (a.note < b.note ? -1 : a.note > b.note ? 1 : 0))
    stack.push({ block: { group, entries } })
    if (index > 0) stack.push({ id, position: index - 1 })
    for (const ref of [...refs].sort()) stack.push({ id: ref, from: date })
  }

  // Stable date ordering keeps same-day DFS precedence across parallel paths.
  blocks.reverse().sort((a, b) => a.group.date === b.group.date ? 0 :
    a.group.date > b.group.date ? -1 : 1)
  const citations = new Map()
  for (const { entries } of blocks) {
    for (const entry of entries) citations.set(JSON.stringify(entry), entry)
  }
  const evidence = [...citations.values()]
  if (modes.size > 1) issues.add('Competing attendance instructions for this grade.')
  if (issues.size || !modes.size) {
    return { grade, mode: 'needs_review', reason: [...issues].sort()[0] ?? unknown, evidence }
  }
  return { grade, mode: [...modes][0], reason: evidence.at(-1).note, evidence }
}
