import { readFileSync } from 'node:fs';
import { resolveBoard } from '../../engine/index.js';

export function loadBaseline() {
  const file = new URL('../../data/fixtures/documents.json', import.meta.url);
  const document = JSON.parse(readFileSync(file, 'utf8')).find((doc) => doc.id === '1054');
  return { document, board: resolveBoard([document], document.date) };
}

export class StoreError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function checkRevision(baseRevision, current) {
  if (current.revision !== baseRevision)
    throw new StoreError(
      'STALE_DRAFT',
      'A newer advisory was published. Refresh and review again.',
    );
}

export function checkCandidate({ document, board, issues }, current, documents) {
  if (issues.length || !document || !board || board.asOf !== document.date) {
    throw new StoreError('REVIEW_REQUIRED', 'Review the document and board before saving.');
  }
  if (document.date <= current.asOf || documents.some((previous) => previous.id === document.id)) {
    throw new StoreError('OUT_OF_ORDER', 'Choose a new circular dated after the current advisory.');
  }
}
