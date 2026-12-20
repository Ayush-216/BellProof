import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_BOARDS } from '../api/mockData.js';
import FamilyPage from './FamilyPage.jsx';

function renderFamily(view = 'overview') {
  const context = {
    board: structuredClone(MOCK_BOARDS['1054']),
    previousModes: {},
    loading: false,
    loadError: null,
    refresh: vi.fn(),
  };
  return render(
    <MemoryRouter initialEntries={['/family']}>
      <Routes>
        <Route element={<Outlet context={context} />}>
          <Route path="/family" element={<FamilyPage view={view} />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());

describe('FamilyPage', () => {
  it('keeps student details locked until edit, review, and confirmation', async () => {
    renderFamily('children');
    expect(screen.getByRole('heading', { name: 'Children' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/change class for child 1/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /edit details/i }));
    await userEvent.selectOptions(screen.getByLabelText(/change class for child 1/i), '10');
    await userEvent.click(screen.getByRole('button', { name: /review changes/i }));
    expect(screen.getByRole('heading', { name: /confirm profile changes/i })).toBeInTheDocument();
    expect(screen.getByText('Needs review')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /confirm and save/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Class X')).toBeInTheDocument();
    expect(screen.queryByLabelText(/change class for child 1/i)).not.toBeInTheDocument();
  });

  it('allows removing a child in the editor but never the last profile', async () => {
    renderFamily('children');
    await userEvent.click(screen.getByRole('button', { name: /edit details/i }));
    await userEvent.click(screen.getAllByRole('button', { name: /remove/i })[0]);
    expect(screen.queryByDisplayValue('Aarav')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Meera')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remove/i })).toBeDisabled();
  });
});
