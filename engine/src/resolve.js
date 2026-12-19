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

export function resolveGrade({ ids, latest, newest }, grade) {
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
    const { id, from, block } = stack.pop()
    if (block) {
      active.delete(id)
      done.add(id)
      blocks.push(block)
      continue
    }
    const variants = ids.get(id)
    if (!variants) {
      issues.add('The referenced circular is unavailable.')
      continue
    }
    if (from && variants.some(item => item.date > from)) {
      issues.add('A circular refers to a later instruction.')
      continue
    }
    if (active.has(id)) issues.add('Circular inheritance detected. Check with the school.')
    if (active.has(id) || done.has(id)) continue
    active.add(id)
    const evidence = new Map()
    const refs = new Set()
    const instructions = new Set()
    if (new Set(variants.map(item => signature(item, grade))).size > 1) {
      issues.add('Conflicting versions of the same circular.')
    }
    const cite = entry => evidence.set(JSON.stringify(entry), entry)
    for (const item of variants) {
      const rules = item.index.get(grade)
      if (!rules) {
        issues.add(unknown)
        scope(item).forEach(cite)
        continue
      }
      for (const rule of rules.values()) {
        cite({ id, page: rule.page, note: rule.note })
        instructions.add(JSON.stringify([rule.mode, rule.ref]))
        if (rule.mode === 'inherit') refs.add(rule.ref)
        else modes.add(rule.mode)
      }
    }
    if (instructions.size > 1) issues.add('Overlapping instructions disagree for this grade.')
    stack.push({ id, block: [...evidence.keys()].sort().map(key => evidence.get(key)) })
    const date = variants.reduce((min, item) => item.date < min ? item.date : min, variants[0].date)
    for (const ref of [...refs].sort()) stack.push({ id: ref, from: date })
  }

  const evidence = blocks.reverse().flat()
  if (modes.size > 1) issues.add('Competing attendance instructions for this grade.')
  if (issues.size || !modes.size) {
    return { grade, mode: 'needs_review', reason: [...issues].sort()[0] ?? unknown, evidence }
  }
  return { grade, mode: [...modes][0], reason: evidence.at(-1).note, evidence }
}
