import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ChildCard from './ChildCard.jsx';

const child = { id: 'child-2', label: 'Child 2', name: 'Meera', grade: 8 };

describe('ChildCard', () => {
  it('shows both circulars for an inherited hybrid decision', async () => {
    render(
      <ChildCard
        child={child}
        asOf="2025-12-15"
        previousMode="hybrid_where_feasible"
        onGradeChange={vi.fn()}
        onNameChange={vi.fn()}
        onRemove={vi.fn()}
        canRemove={false}
        decision={{
          grade: 8,
          mode: 'hybrid_where_feasible',
          reason:
            'Hybrid instruction applies through IX and to XI where online learning is feasible.',
          evidence: [
            { id: '1056', page: 1, note: 'Other grades continue under circular 1054.' },
            {
              id: '1054',
              page: 1,
              note: 'Hybrid instruction applies through IX and to XI where online learning is feasible.',
            },
          ],
        }}
      />,
    );
    expect(screen.getByText('Hybrid where online learning is feasible')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /why/i }));
    expect(await screen.findByText('Circular 1056, page 1')).toBeInTheDocument();
    expect(screen.getByText('Circular 1054, page 1')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /official circular/i })).toHaveLength(2);
  });

  it('never assumes attendance for a needs-review grade', () => {
    render(
      <ChildCard
        child={{ ...child, grade: 10 }}
        asOf="2025-12-15"
        previousMode={undefined}
        onGradeChange={vi.fn()}
        onNameChange={vi.fn()}
        onRemove={vi.fn()}
        canRemove={false}
        decision={{
          grade: 10,
          mode: 'needs_review',
          reason: 'Available circulars do not establish this grade’s mode. Check with the school.',
          evidence: [{ id: '1054', page: 1, note: 'Outside the stated scope.' }],
        }}
      />,
    );
    expect(screen.getByText('Needs review — check with the school')).toBeInTheDocument();
    expect(screen.getByText(/do not assume physical attendance/i)).toBeInTheDocument();
  });
});
