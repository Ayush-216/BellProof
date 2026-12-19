// Compare by grade so equivalent rules can be grouped differently.
export function compareRules(actual, expected) {
  const differences = []
  for (const key of ['id', 'date']) {
    if (actual[key] !== expected[key]) differences.push(key)
  }
  for (let grade = 1; grade <= 12; grade++) {
    const prediction = actual.rules.find(rule => rule.grades.includes(grade))
    const reference = expected.rules.find(rule => rule.grades.includes(grade))
    for (const key of ['mode', 'ref', 'page']) {
      if (prediction?.[key] !== reference?.[key]) differences.push('grade ' + grade + ' ' + key)
    }
  }
  return differences
}
