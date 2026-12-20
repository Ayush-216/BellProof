import { resolveBoard, diffBoards } from '../engine/index.js'
import { createIntake } from './ai/intake.js'
import { reviewError } from './ai/validation.js'

// Create once per server. Only the intake adapter can supply a document.
// Revision, historical documents and proposed decisions are server-owned.
export function createPreview({ store, ingest = createIntake() }) {
  return async function preview({ sampleId, bytes, uploadId, actor } = {}) {
    const current = await store.readBoard()
    const baseRevision = current.revision
    const history = await store.documentsAt(baseRevision)
    const { document, issues, report, failure } = await ingest({ sampleId, bytes, uploadId, actor })

    if (!document || issues.length || (report && report.status !== 'VERIFIED_FOR_REVIEW')) {
      const error = reviewError(issues[0] || 'Document requires review before publication.', failure)
      if (report) Object.defineProperty(error, 'report', { value: report })
      throw error
    }

    // A grade that cannot be resolved stays needs_review in the board. It is
    // distinct from a failed extraction, which cannot create a draft at all.
    const board = resolveBoard([...history, document], document.date)
    const diff = diffBoards(current, board)
    // No SQLite write lock is held during inference. saveDraft rechecks the
    // captured revision in its transaction, including after a concurrent reset.
    const draft = await store.saveDraft({ baseRevision, document, board, diff, issues, actor })
    return report ? { ...draft, report } : draft
  }
}
