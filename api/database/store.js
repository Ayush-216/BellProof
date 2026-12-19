import {accounts} from './accounts.js'
import { resolveBoard } from '../../engine/index.js'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const apiRoot = fileURLToPath(new URL('../', import.meta.url))
const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

function loadBaseline() {
  const file = new URL('../../data/fixtures/documents.json', import.meta.url)
  const document = JSON.parse(readFileSync(file, 'utf8')).find(doc => doc.id === '1054')
  return { document, board: resolveBoard([document], document.date) }
}

export class StoreError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function openStore(path = './database/bellproof.sqlite') {
  if (!path.trim()) throw new Error('DATABASE_PATH cannot be empty')
  const filename = path === ':memory:' ? path : resolve(apiRoot, path)
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true })
  const db = new DatabaseSync(filename)

  // Acquire the writer lock before checking the revision. Never await inside this block.
  function write(operation) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function append({ document, board }, action, actor) {
    const snapshot = { asOf: board.asOf, decisions: board.decisions }
    const { lastInsertRowid: revision } = db.prepare(
      'INSERT INTO revisions (board) VALUES (?)'
    ).run(JSON.stringify(snapshot))
    db.prepare('INSERT INTO documents (revision, circular_id, document) VALUES (?, ?, ?)')
      .run(revision, document.id, JSON.stringify(document))
    db.prepare('INSERT INTO audit_events (revision, action, actor) VALUES (?, ?, ?)')
      .run(revision, action, actor)
    return { revision, ...snapshot }
  }

  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
    write(() => {
      db.exec(schema)
      if (!db.prepare('SELECT 1 FROM revisions LIMIT 1').get()) {
        append(loadBaseline(), 'seed', 'system')
      }
    })
  } catch (error) {
    db.close()
    throw error
  }

  function readBoard() {
    const row = db.prepare('SELECT revision, board FROM revisions ORDER BY revision DESC LIMIT 1').get()
    return { revision: row.revision, ...JSON.parse(row.board) }
  }

  // A preview must use exactly the documents from the revision it was based on.
  function documentsAt(revision) {
    return db.prepare(`
      SELECT document FROM documents
      WHERE revision BETWEEN (
        SELECT max(revision) FROM audit_events
        WHERE action IN ('seed','reset') AND revision <= ?
      ) AND ? ORDER BY revision
    `).all(revision, revision).map(row => JSON.parse(row.document))
  }

  function checkRevision(baseRevision, current) {
    if (current.revision !== baseRevision) {
      throw new StoreError('STALE_DRAFT', 'A newer advisory was published. Refresh and review again.')
    }
  }

  function saveDraft({ baseRevision, document, board, diff, issues = [] }) {
    return write(() => {
      const current = readBoard()
      checkRevision(baseRevision, current)
      if (issues.length || !document || !board || board.asOf !== document.date) {
        throw new StoreError('REVIEW_REQUIRED', 'Review the document and board before saving.')
      }
      if (document.date <= current.asOf || documentsAt(baseRevision).some(d => d.id === document.id)) {
        throw new StoreError('OUT_OF_ORDER', 'Choose a new circular dated after the current advisory.')
      }
      const draftId = randomUUID()
      const candidate = { document, board, diff, issues }
      db.prepare('INSERT INTO drafts (draft_id, base_revision, candidate) VALUES (?, ?, ?)')
        .run(draftId, baseRevision, JSON.stringify(candidate))
      return { draftId, baseRevision, ...candidate }
    })
  }

  function publish({ draftId, baseRevision, actor }) {
    return write(() => {
      const draft = db.prepare('SELECT base_revision, candidate FROM drafts WHERE draft_id = ?').get(draftId)
      if (!draft) throw new StoreError('DRAFT_NOT_FOUND', 'Unknown draft.')
      const current = readBoard()
      checkRevision(draft.base_revision, current)
      checkRevision(baseRevision, current)
      return append(JSON.parse(draft.candidate), 'publish', actor)
    })
  }

  function history() {
    return db.prepare(`
      SELECT revision, action, actor, circular_id AS circularId, created_at AS createdAt
      FROM audit_events JOIN documents USING (revision) ORDER BY revision
    `).all()
  }

  return {
    accounts: accounts(db,write),
    readBoard, documentsAt, saveDraft, publish, history,
    reset: actor => write(() => append(loadBaseline(), 'reset', actor)),
    close: () => db.close()
  }
}
