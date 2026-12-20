import { ApiError } from './errors.js';

const MODES = new Set(['online_only', 'in_person', 'hybrid_where_feasible', 'needs_review']);
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function invalid(message) {
  throw new ApiError(0, 'INVALID_RESPONSE', message);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireString(value, field) {
  if (typeof value !== 'string' || !value.trim()) invalid(`The API response is missing ${field}.`);
  return value;
}

function validateEvidence(evidence, grade) {
  if (!Array.isArray(evidence))
    invalid(`The API response has invalid evidence for grade ${grade}.`);
  return evidence.map((item) => {
    if (!isRecord(item)) invalid(`The API response has invalid evidence for grade ${grade}.`);
    return {
      ...item,
      id: requireString(String(item.id ?? ''), `an evidence circular for grade ${grade}`),
      page:
        Number.isInteger(item.page) && item.page > 0
          ? item.page
          : invalid(`The API response has an invalid evidence page for grade ${grade}.`),
      note: requireString(item.note, `an evidence note for grade ${grade}`),
    };
  });
}

export function validateBoard(value, { requireRevision = true } = {}) {
  if (!isRecord(value)) invalid('The API returned an invalid advisory board.');
  if (requireRevision && (!Number.isInteger(value.revision) || value.revision < 1)) {
    invalid('The API returned an advisory without a valid revision.');
  }
  if (!DATE_PATTERN.test(value.asOf ?? ''))
    invalid('The API returned an advisory without a valid date.');
  if (!Array.isArray(value.decisions) || value.decisions.length !== 12) {
    invalid('The API returned an advisory without all 12 grade decisions.');
  }

  const seen = new Set();
  const decisions = value.decisions.map((decision) => {
    if (!isRecord(decision)) invalid('The API returned an invalid grade decision.');
    const { grade, mode } = decision;
    if (!Number.isInteger(grade) || grade < 1 || grade > 12 || seen.has(grade)) {
      invalid('The API returned duplicate or invalid grade decisions.');
    }
    seen.add(grade);
    if (!MODES.has(mode))
      invalid(`The API returned an unknown attendance mode for grade ${grade}.`);
    return {
      ...decision,
      grade,
      mode,
      reason: requireString(decision.reason, `a reason for grade ${grade}`),
      evidence: validateEvidence(decision.evidence, grade),
    };
  });

  decisions.sort((a, b) => a.grade - b.grade);
  return { ...value, decisions };
}

function validateGradeList(value, field) {
  if (
    !Array.isArray(value) ||
    value.some((grade) => !Number.isInteger(grade) || grade < 1 || grade > 12) ||
    new Set(value).size !== value.length
  ) {
    invalid(`The API returned an invalid ${field} list.`);
  }
  return [...value].sort((a, b) => a - b);
}

export function validateHistory(events) {
  if (
    !Array.isArray(events) ||
    events.some(
      (event, index) =>
        !isRecord(event) ||
        !Number.isInteger(event.revision) ||
        event.revision < 1 ||
        (index > 0 && events[index - 1].revision >= event.revision) ||
        !['seed', 'publish', 'reset'].includes(event.action) ||
        !/^\d+$/.test(String(event.circularId)) ||
        typeof event.createdAt !== 'string' ||
        !Number.isFinite(Date.parse(/Z$|[+-]\d\d:\d\d$/.test(event.createdAt) ? event.createdAt : event.createdAt.replace(' ', 'T') + 'Z')),
    )
  )
    invalid('Invalid publication history.');
  return events;
}
export function isReport(report) {
  return (
    isRecord(report) &&
    report.version === 1 &&
    isRecord(report.checks) &&
    Object.values(report.checks).every((state) =>
      ['pass', 'fail', 'not_checked', 'not_applicable'].includes(state),
    ) &&
    Array.isArray(report.findings) &&
    report.findings.every((f) => isRecord(f) && typeof f.message === 'string') &&
    Array.isArray(report.evidence) &&
    report.evidence.every(
      (e) =>
        isRecord(e) &&
        Number.isInteger(e.page) &&
        (e.quote === null || typeof e.quote === 'string') &&
        Array.isArray(e.grades) &&
        e.grades.every(Number.isInteger),
    )
  );
}
export function validatePreview(value) {
  if (!isRecord(value)) invalid('The API returned an invalid draft preview.');
  requireString(value.draftId, 'a draft ID');
  if (!Number.isInteger(value.baseRevision) || value.baseRevision < 1) {
    invalid('The API returned a draft without a valid base revision.');
  }
  if (!isRecord(value.document) || !Array.isArray(value.document.rules)) {
    invalid('The API returned a draft without document rules.');
  }
  requireString(String(value.document.id ?? ''), 'a document ID');
  if (!DATE_PATTERN.test(value.document.date ?? '')) {
    invalid('The API returned a draft without a valid document date.');
  }

  const { report, document } = value;
  if (report != null || ['bedrock', 'gemini'].includes(document.method)) {
    if (
      !isReport(report) ||
      report.status !== 'VERIFIED_FOR_REVIEW' ||
      report.checks.intake !== 'pass' ||
      Object.values(report.checks).includes('fail') ||
      report.findings.length ||
      String(report.circularId) !== String(document.id) ||
      report.date !== document.date
    )
      invalid('Draft verification failed. Request a new preview.');
  }
  if (!Array.isArray(value.issues)) invalid('The API returned a draft without an issues list.');
  if (!isRecord(value.diff)) invalid('The API returned a draft without a change summary.');

  return {
    ...value,
    document: {
      ...value.document,
      id: String(value.document.id),
      rules: value.document.rules.map((rule) => ({ ...rule, grades: [...(rule.grades ?? [])] })),
    },
    issues: [...value.issues],
    board: validateBoard(value.board, { requireRevision: false }),
    diff: {
      changedGrades: validateGradeList(value.diff.changedGrades, 'changed grades'),
      unchangedGrades: validateGradeList(value.diff.unchangedGrades, 'unchanged grades'),
      reviewGrades: validateGradeList(value.diff.reviewGrades, 'review grades'),
    },
  };
}
