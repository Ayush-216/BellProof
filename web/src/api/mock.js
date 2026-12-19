import { ApiError } from './errors.js';
import { MOCK_BOARDS, MOCK_ORDER, MOCK_PREVIEWS, diffBoards } from './mockData.js';
import { randomId } from '../lib/id.js';

export { ApiError };

// Isolated-development adapter. Publications are shared across tabs through
// localStorage; each draft lives in its own tab's sessionStorage, so two
// admin tabs can hold drafts against the same revision and the second
// publish gets a real 409, exactly like the API.
const BOARD_KEY = 'bellproof:mock-board';
const DRAFT_PREFIX = 'bellproof:mock-draft:';

const delay = (ms) =>
  new Promise((resolve) => setTimeout(resolve, import.meta.env.MODE === 'test' ? 0 : ms));

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(BOARD_KEY));
    if (saved && MOCK_ORDER.includes(saved.stage) && Number.isInteger(saved.revision)) return saved;
  } catch {
    // fall through to the baseline
  }
  return { stage: '1054', revision: 1 };
}

function writeState(state) {
  localStorage.setItem(BOARD_KEY, JSON.stringify(state));
}

function boardFor(state) {
  const fixture = MOCK_BOARDS[state.stage];
  return structuredClone({
    revision: state.revision,
    asOf: fixture.asOf,
    decisions: fixture.decisions,
  });
}

function requireAdmin(role, action) {
  if (role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', `Only an administrator can ${action}.`);
  }
}

export const mockApi = {
  async getBoard() {
    await delay(150);
    return boardFor(readState());
  },

  async preview({ sampleId, file, role }) {
    await delay(450);
    requireAdmin(role, 'preview');
    if (file) {
      // Mock mode cannot verify uploaded bytes, and a filename alone must
      // never qualify a document. Unknown documents go to review.
      throw new ApiError(
        422,
        'REVIEW_REQUIRED',
        'Uploaded documents cannot be verified in mock mode. This document requires review before publication.',
      );
    }
    const fixture = MOCK_PREVIEWS[sampleId];
    if (!fixture) {
      throw new ApiError(400, 'INVALID_SAMPLE', 'Choose one of the supplied sample circulars.');
    }
    const state = readState();
    if (MOCK_ORDER.indexOf(sampleId) <= MOCK_ORDER.indexOf(state.stage)) {
      throw new ApiError(
        409,
        'DUPLICATE_DOCUMENT',
        `Circular ${sampleId} is already published or older than the current advisory.`,
      );
    }
    const draftId = randomId('draft');
    const draft = structuredClone({
      ...fixture,
      draftId,
      baseRevision: state.revision,
      sampleId,
      diff: diffBoards(boardFor(state), fixture.board),
    });
    sessionStorage.setItem(DRAFT_PREFIX + draftId, JSON.stringify(draft));
    return structuredClone(draft);
  },

  async publish({ draftId, baseRevision, role }) {
    await delay(350);
    requireAdmin(role, 'publish');
    const raw = sessionStorage.getItem(DRAFT_PREFIX + draftId);
    if (!raw) {
      throw new ApiError(
        404,
        'DRAFT_NOT_FOUND',
        'This draft is no longer available. Preview again.',
      );
    }
    const draft = JSON.parse(raw);
    const state = readState();
    if (baseRevision !== draft.baseRevision || draft.baseRevision !== state.revision) {
      throw new ApiError(
        409,
        'STALE_DRAFT',
        'A newer advisory was published. Refresh and review again.',
      );
    }
    const next = { stage: draft.sampleId, revision: state.revision + 1 };
    writeState(next);
    sessionStorage.removeItem(DRAFT_PREFIX + draftId);
    return boardFor(next);
  },

  async reset(role) {
    await delay(300);
    requireAdmin(role, 'reset');
    const state = readState();
    const next = { stage: '1054', revision: state.revision + 1 };
    writeState(next);
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(DRAFT_PREFIX)) sessionStorage.removeItem(key);
    }
    return boardFor(next);
  },
};
