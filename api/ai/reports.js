import { readFile } from 'node:fs/promises'
import { cases } from './benchmark/cases.js'
import { inspectProposal } from './validation.js'

const flags = process.argv.slice(2)
if ((flags.includes('--json') && flags.includes('--html')) || flags.some(flag => !['--pdfs', '--html', '--json'].includes(flag))) {
  throw new Error('Usage: npm run ai:reports -- [--pdfs] [--html | --json]')
}
const loader = flags.includes('--pdfs') ? (await import('./directives.js')).readDirective : undefined
const reports = (await cases(loader)).map(({ name, origin, candidate, pages }) =>
  ({ name, origin, report: inspectProposal(candidate, pages).report }))
if (flags.includes('--html')) {
  const template = await readFile(new URL('./reports.html', import.meta.url), 'utf8')
  const data = JSON.stringify(reports).replaceAll('<', '\\u003c')
  console.log(template.replace('/*REPORT_DATA*/', () => data))
} else {
  console.log(JSON.stringify(reports, null, 2))
}
