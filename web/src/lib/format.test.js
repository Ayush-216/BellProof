import { describe, expect, it } from 'vitest';
import { classLabel, formatDate, gradeRange } from './format.js';

describe('format helpers', () => {
  it('labels classes in Roman numerals', () => {
    expect(classLabel(3)).toBe('Class III');
    expect(classLabel(8)).toBe('Class VIII');
    expect(classLabel(12)).toBe('Class XII');
  });

  it('formats ISO dates for parents', () => {
    expect(formatDate('2025-12-15')).toBe('15 December 2025');
  });

  it('compresses contiguous grade ranges only', () => {
    expect(gradeRange([1, 2, 3, 4, 5])).toBe('Classes I–V');
    expect(gradeRange([6, 7, 8, 9, 10, 11, 12])).toBe('Classes VI–XII');
    expect(gradeRange([10, 12])).toBe('Classes X, XII');
  });
});
