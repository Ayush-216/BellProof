import { extract } from '../../intake/index.js'
import { configuredInference } from './inferRules.js'
import { directiveIds, sampleBytes } from './directives.js'

// Instantiate once per server to share the bounded provider cache. Reports and
// provider labels belong to a single request, including simultaneous uploads.
export function createIntake(options = {}) {
  const infer = configuredInference(options)
  const { documents } = options
  const readSample = documents?.readSample ?? options.readSample ?? sampleBytes
  return async function ingest({ sampleId, bytes, uploadId, actor } = {}) {
    const supplied = [sampleId, bytes, uploadId].filter((value) => value !== undefined)
    if (supplied.length !== 1 || (uploadId !== undefined && !documents)) {
      return { document: null, issues: ['Provide one sample ID or PDF.'], report: null }
    }
    if (documents && !infer && bytes === undefined) {
      const document = uploadId !== undefined
        ? await documents.reviewUpload(actor, uploadId)
        : await documents.reviewSample(sampleId)
      return { document, issues: [], report: null }
    }
    if (uploadId !== undefined) bytes = await documents.readUpload(actor, uploadId)
    if (sampleId !== undefined) {
      if (!directiveIds.includes(sampleId)) {
        return { document: null, issues: ['Unknown circular sample.'], report: null }
      }
      try {
        bytes = await readSample(sampleId)
      } catch {
        return { document: null, failure: 'unavailable', issues: ['Sample PDF unavailable or changed.'], report: null }
      }
    }
    if (!infer) return { ...await extract({ bytes }), report: null }

    let report = null
    let provider
    const result = await extract({
      bytes,
      async inferRules({ pages }) {
        try {
          const verified = await infer({ pages, withReport: true, withProvider: true })
          report = verified.report
          provider = verified.provider
          return verified.proposal
        } catch (error) {
          report = error.report ?? null
          throw error
        }
      }
    })
    if (result.document) {
      result.document.method = provider
    } else if (report?.status === 'VERIFIED_FOR_REVIEW') {
      // Intake can still reject a semantically valid but insufficient excerpt.
      report.status = 'REVIEW_REQUIRED'
      report.checks.intake = 'fail'
      report.findings.push({ check: 'intake', code: 'INTAKE_REJECTED', message: result.issues[0] })
    } else if (report) {
      result.issues = report.findings.map(f => f.message)
    }
    if (report && result.document) report.checks.intake = 'pass'
    return { ...result, report }
  }
}
