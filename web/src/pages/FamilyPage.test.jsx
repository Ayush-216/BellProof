import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MOCK_BOARDS } from '../api/mockData.js';
import FamilyPage from './FamilyPage.jsx';

function renderFamily() {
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
          <Route path="/family" element={<FamilyPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());

describe('FamilyPage', () => {
  it('adds Class X as an explicit needs-review profile', async () => {
    renderFamily();
    expect(
      screen.getByRole('heading', { name: /does my child go to school/i }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /inspect class x/i })[0]);
    expect(await screen.findByRole('heading', { name: 'Class X' })).toBeInTheDocument();
    expect(screen.getByText('Needs review — check with the school')).toBeInTheDocument();
  });

  it('allows one remaining child but never removes the last profile', async () => {
    renderFamily();
    await userEvent.click(screen.getByRole('button', { name: /remove aarav/i }));
    expect(screen.queryByDisplayValue('Aarav')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Meera')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remove meera/i })).not.toBeInTheDocument();
  });
});
