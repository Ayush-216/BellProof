// Mock policy fixtures for isolated development.
//
// The important part is deliberately small: three reviewed documents and
// the rules stated in each one. Boards are resolved from those rules
// instead of being copied grade-by-grade, so inheritance, omitted grades,
// and evidence chains cannot drift apart. The live API never reads this
// file; it remains the authority when VITE_API_MODE=http.

const REVIEW_REASON =
  'Available circulars do not establish this grade’s mode. Check with the school.';

export const MOCK_DOCUMENTS = {
  1054: {
    id: '1054',
    date: '2025-12-13',
    url: 'https://www.edudel.nic.in/upload/upload_2025_26/1054_dt_13122025a.pdf',
    method: 'reviewed_fixture',
    omittedNote: 'This grade is outside the stated scope of the hybrid rule.',
    rules: [
      {
        grades: [1, 2, 3, 4, 5, 6, 7, 8, 9, 11],
        mode: 'hybrid_where_feasible',
        page: 1,
        note: 'Hybrid instruction applies through IX and to XI where online learning is feasible.',
      },
    ],
  },
  1056: {
    id: '1056',
    date: '2025-12-15',
    url: 'https://edudel.nic.in/upload/upload_2025_26/1056_dt_15122025.pdf',
    method: 'reviewed_fixture',
    rules: [
      {
        grades: [1, 2, 3, 4, 5],
        mode: 'online_only',
        page: 1,
        note: 'Physical attendance suspended through V. Classes move online.',
      },
      {
        grades: [6, 7, 8, 9, 10, 11, 12],
        mode: 'inherit',
        page: 1,
        note: 'Other grades continue under circular 1054.',
        ref: '1054',
      },
    ],
  },
  1071: {
    id: '1071',
    date: '2025-12-24',
    url: 'https://edudel.nic.in/upload/upload_2025_26/1071_dt_24122025.PDF',
    method: 'reviewed_fixture',
    rules: [
      {
        grades: [1, 2, 3, 4, 5],
        mode: 'hybrid_where_feasible',
        page: 1,
        note: 'Hybrid instruction applies through V where feasible.',
      },
      {
        grades: [6, 7, 8, 9, 10, 11, 12],
        mode: 'in_person',
        page: 1,
        note: 'VI–IX and XI return to campus. X and XII continue in person.',
      },
    ],
  },
};

export const MOCK_ORDER = ['1054', '1056', '1071'];

function clone(value) {
  return structuredClone(value);
}

export function publicMockDocument(documentId) {
  const document = MOCK_DOCUMENTS[documentId];
  if (!document) return null;
  const { omittedNote, ...publicDocument } = document;
  void omittedNote;
  return clone(publicDocument);
}

function rulesByGrade(document) {
  const byGrade = new Map();
  for (const rule of document.rules) {
    for (const grade of rule.grades) {
      if (!Number.isInteger(grade) || grade < 1 || grade > 12) {
        throw new Error(`Circular ${document.id} contains an invalid grade: ${grade}`);
      }
      if (byGrade.has(grade)) {
        throw new Error(`Circular ${document.id} contains overlapping rules for grade ${grade}`);
      }
      byGrade.set(grade, rule);
    }
  }
  return byGrade;
}

/**
 * Resolve one circular into the complete 12-grade board.
 *
 * - A direct rule decides the grade.
 * - An inherit rule keeps the earlier decision and prepends the referring
 *   circular to its evidence chain.
 * - An omitted grade is needs_review. It is never filled by guessing.
 * - Cycles and overlapping rules fail loudly in development instead of
 *   producing a plausible-looking but wrong advisory.
 */
export function resolveMockBoard(documentId, seen = new Set()) {
  const document = MOCK_DOCUMENTS[documentId];
  if (!document) throw new Error(`Unknown mock circular: ${documentId}`);
  if (seen.has(documentId)) {
    throw new Error(`Circular inheritance cycle detected at ${documentId}`);
  }

  const nextSeen = new Set(seen).add(documentId);
  const byGrade = rulesByGrade(document);
  const inheritedBoards = new Map();

  const decisions = Array.from({ length: 12 }, (_, index) => {
    const grade = index + 1;
    const rule = byGrade.get(grade);

    if (!rule) {
      return {
        grade,
        mode: 'needs_review',
        reason: REVIEW_REASON,
        evidence: [
          {
            id: document.id,
            page: 1,
            note:
              document.omittedNote ?? 'This grade is outside the stated scope of this circular.',
          },
        ],
      };
    }

    if (rule.mode === 'inherit') {
      if (!inheritedBoards.has(rule.ref)) {
        inheritedBoards.set(rule.ref, resolveMockBoard(rule.ref, nextSeen));
      }
      const inherited = inheritedBoards
        .get(rule.ref)
        .decisions.find((decision) => decision.grade === grade);
      return {
        grade,
        mode: inherited.mode,
        reason: inherited.reason,
        evidence: [
          { id: document.id, page: rule.page, note: rule.note },
          ...clone(inherited.evidence),
        ],
      };
    }

    return {
      grade,
      mode: rule.mode,
      reason: rule.note,
      evidence: [{ id: document.id, page: rule.page, note: rule.note }],
    };
  });

  return { asOf: document.date, decisions };
}

export function diffBoards(before, after) {
  const beforeModes = new Map(before.decisions.map((decision) => [decision.grade, decision.mode]));
  const changedGrades = [];
  const unchangedGrades = [];
  const reviewGrades = [];

  for (const decision of after.decisions) {
    if (beforeModes.get(decision.grade) === decision.mode) unchangedGrades.push(decision.grade);
    else changedGrades.push(decision.grade);
    if (decision.mode === 'needs_review') reviewGrades.push(decision.grade);
  }

  return { changedGrades, unchangedGrades, reviewGrades };
}

export const MOCK_BOARDS = Object.fromEntries(
  MOCK_ORDER.map((id, index) => [id, { revision: index + 1, ...resolveMockBoard(id) }]),
);

function previewFixture(id, previousId, draftId, baseRevision) {
  const board = resolveMockBoard(id);
  return {
    draftId,
    baseRevision,
    document: publicMockDocument(id),
    issues: [],
    board,
    diff: diffBoards(resolveMockBoard(previousId), board),
  };
}

export const MOCK_PREVIEWS = {
  1056: previewFixture('1056', '1054', 'sample-1', 1),
  1071: previewFixture('1071', '1056', 'sample-2', 2),
};
