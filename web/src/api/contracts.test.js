import { describe, expect, it } from 'vitest';
import { validateBoard, validatePreview } from './contracts.js';
import { MOCK_BOARDS, MOCK_PREVIEWS } from './mockData.js';

describe('API contract validation', () => {
  it('normalizes a complete board into grade order', () => {
    const board = structuredClone(MOCK_BOARDS['1054']);
    board.decisions.reverse();
    const validated = validateBoard(board);
    expect(validated.decisions.map((decision) => decision.grade)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
  });

  it('rejects incomplete or unknown-mode boards instead of rendering guesses', () => {
    const incomplete = structuredClone(MOCK_BOARDS['1054']);
    incomplete.decisions.pop();
    expect(() => validateBoard(incomplete)).toThrow(/all 12 grade decisions/);

    const unknown = structuredClone(MOCK_BOARDS['1054']);
    unknown.decisions[0].mode = 'probably_open';
    expect(() => validateBoard(unknown)).toThrow(/unknown attendance mode/);
  });

  it('validates preview boards without requiring a published revision', () => {
    const preview = validatePreview(structuredClone(MOCK_PREVIEWS['1056']));
    expect(preview.board).not.toHaveProperty('revision');
    expect(preview.diff.changedGrades).toEqual([1, 2, 3, 4, 5]);
  });
});
