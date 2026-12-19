export function resolveGrade({ ids, latest }, grade) {
  const evidence = []
  const review = reason => ({ grade, mode: 'needs_review', reason, evidence })
  const active = new Set()
  const roots = latest.get(grade) ?? []
  if (roots.length !== 1) return review('No unique instruction for this grade.')
  let item = roots[0]
  while (item) {
    if (active.has(item.id)) return review('Circular reference.')
    active.add(item.id)
    const rules = item.index.get(grade)
    if (rules?.size !== 1) return review('No unique instruction for this grade.')
    const [rule] = rules.values()
    evidence.push({ id: item.id, page: rule.page, note: rule.note })
    if (rule.mode !== 'inherit') return { grade, mode: rule.mode, reason: rule.note, evidence }
    const targets = ids.get(rule.ref)
    if (targets?.length !== 1 || targets[0].date > item.date) break
    item = targets[0]
  }
  return review('The referenced instruction is unavailable.')
}
