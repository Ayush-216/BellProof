import { describe, expect, it } from 'vitest';
import { diffBoards, publicMockDocument, resolveMockBoard } from './mockData.js';

describe('mock circular resolution', () => {
  it('keeps omitted baseline grades in review with evidence', () => {
    const board = resolveMockBoard('1054');
    for (const grade of [10, 12]) {
      const decision = board.decisions.find((item) => item.grade === grade);
      expect(decision.mode).toBe('needs_review');
      expect(decision.evidence).toEqual([
        {
          id: '1054',
          page: 1,
          note: 'This grade is outside the stated scope of the hybrid rule.',
        },
      ]);
    }
  });

  it('inherits the earlier decision and prepends the referring circular', () => {
    const board = resolveMockBoard('1056');
    const grade8 = board.decisions.find((item) => item.grade === 8);
    const grade10 = board.decisions.find((item) => item.grade === 10);
    expect(grade8.mode).toBe('hybrid_where_feasible');
    expect(grade8.evidence.map((item) => item.id)).toEqual(['1056', '1054']);
    expect(grade10.mode).toBe('needs_review');
    expect(grade10.evidence.map((item) => item.id)).toEqual(['1056', '1054']);
  });

  it('computes a direct 1054 to 1071 diff without pretending I–V changed', () => {
    const diff = diffBoards(resolveMockBoard('1054'), resolveMockBoard('1071'));
    expect(diff.unchangedGrades).toEqual([1, 2, 3, 4, 5]);
    expect(diff.changedGrades).toEqual([6, 7, 8, 9, 10, 11, 12]);
    expect(diff.reviewGrades).toEqual([]);
  });

  it('does not leak resolver-only fields or shared mutable objects', () => {
    const document = publicMockDocument('1054');
    expect(document).not.toHaveProperty('omittedNote');
    document.rules[0].grades.push(10);
    expect(publicMockDocument('1054').rules[0].grades).not.toContain(10);

    const first = resolveMockBoard('1056');
    first.decisions[0].evidence[0].note = 'mutated';
    expect(resolveMockBoard('1056').decisions[0].evidence[0].note).not.toBe('mutated');
  });
});
