import { cases } from './cases.js'
import { evaluate } from './score.js'

const flags = process.argv.slice(2)
if (flags.some(flag => !['--pdfs', '--json'].includes(flag))) {
  throw new Error('Usage: npm run ai:benchmark -- [--pdfs] [--json]')
}
const loader = flags.includes('--pdfs') ? (await import('../directives.js')).readDirective : undefined
const report = evaluate(await cases(loader))
const display = ({ count, total, percent }) => count + '/' + total + (percent == null ? ' (N/A)' : ' (' + percent + '%)')
if (flags.includes('--json')) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log('Offline validator benchmark | ' + (loader ? 'PDF originals' : 'source excerpts') + ' + synthetic cases')
  console.log(report.total, 'proposals:', report.valid, 'valid,', report.invalid, 'require review')
  console.table(['evidence', 'semantic'].map(stage => ({
    stage, detected: display(report[stage].detected),
    'false acceptance': display(report[stage].falseAcceptance),
    'valid sent to review': display(report[stage].falseReview)
  })))
  console.table(Object.keys(report.candidateQuality).map(metric => ({
    metric, 'labelled inputs': display(report.candidateQuality[metric]),
    'evidence accepted': display(report.evidence.acceptedQuality[metric]),
    'semantic accepted': display(report.semantic.acceptedQuality[metric])
  })))
  console.log('Semantic mismatches:')
  for (const row of report.results) {
    if (row.semantic.accepted !== (row.expected === 'accept')) {
      console.log(row.name, '-', row.semantic.reason ?? 'incorrectly accepted')
    }
  }
  console.log('Constructed proposals measure validator behavior, not live model accuracy.')
}
