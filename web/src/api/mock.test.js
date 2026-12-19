import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi } from './mock.js';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('mock adapter', () => {
  it('starts on the 13 December baseline with Classes X and XII in review', async () => {
    const board = await mockApi.getBoard('parent');
    expect(board.asOf).toBe('2025-12-13');
    expect(board.decisions.find((d) => d.grade === 3).mode).toBe('hybrid_where_feasible');
    expect(board.decisions.find((d) => d.grade === 10).mode).toBe('needs_review');
    expect(board.decisions.find((d) => d.grade === 12).mode).toBe('needs_review');
  });

  it('previews 1056 without changing the published board, then publishes it', async () => {
    const draft = await mockApi.preview({ sampleId: '1056', role: 'admin' });
    expect(draft.diff.changedGrades).toEqual([1, 2, 3, 4, 5]);
    expect(draft.diff.reviewGrades).toEqual([10, 12]);
    expect((await mockApi.getBoard('parent')).asOf).toBe('2025-12-13');

    const published = await mockApi.publish({
      draftId: draft.draftId,
      baseRevision: draft.baseRevision,
      role: 'admin',
    });
    expect(published.asOf).toBe('2025-12-15');
    expect(published.revision).toBe(draft.baseRevision + 1);
    const grade8 = published.decisions.find((d) => d.grade === 8);
    expect(grade8.evidence.map((item) => item.id)).toEqual(['1056', '1054']);
  });

  it('rejects the second of two drafts built on the same revision with 409', async () => {
    const first = await mockApi.preview({ sampleId: '1056', role: 'admin' });
    const second = await mockApi.preview({ sampleId: '1056', role: 'admin' });
    await mockApi.publish({
      draftId: first.draftId,
      baseRevision: first.baseRevision,
      role: 'admin',
    });
    await expect(
      mockApi.publish({
        draftId: second.draftId,
        baseRevision: second.baseRevision,
        role: 'admin',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'STALE_DRAFT' });
  });

  it('denies the parent role and sends unknown uploads to review', async () => {
    await expect(mockApi.preview({ sampleId: '1056', role: 'parent' })).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(
      mockApi.preview({ file: new File(['x'], '1056.pdf'), role: 'admin' }),
    ).rejects.toMatchObject({ status: 422, code: 'REVIEW_REQUIRED' });
  });

  it('resolves every grade on 1071 and resets with a higher revision', async () => {
    const first = await mockApi.preview({ sampleId: '1056', role: 'admin' });
    await mockApi.publish({
      draftId: first.draftId,
      baseRevision: first.baseRevision,
      role: 'admin',
    });
    const second = await mockApi.preview({ sampleId: '1071', role: 'admin' });
    expect(second.diff.changedGrades).toHaveLength(12);
    const published = await mockApi.publish({
      draftId: second.draftId,
      baseRevision: second.baseRevision,
      role: 'admin',
    });
    expect(published.decisions.every((d) => d.mode !== 'needs_review')).toBe(true);

    const reset = await mockApi.reset('admin');
    expect(reset.asOf).toBe('2025-12-13');
    expect(reset.revision).toBe(published.revision + 1);
  });
});
