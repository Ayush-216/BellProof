import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client.js';
import { MOCK_BOARDS } from '../api/mockData.js';
import FamilyPage from './FamilyPage.jsx';

function renderFamily(view = 'overview', account) {
  const context = {
    account,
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

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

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
  it('starts a new signed-in family empty and saves only the child they enter', async () => {
    const user = userEvent.setup();
    const account = { binding: 'new-family', role: 'parent' };
    vi.spyOn(api, 'family').mockResolvedValue({ version: 0, children: null });
    const save = vi
      .spyOn(api, 'saveFamily')
      .mockImplementation(async (_version, children) => ({ version: 1, children }));
    renderFamily('overview', account);

    expect(await screen.findByText('No children added yet')).toBeInTheDocument();
    expect(screen.queryByText('Aarav')).not.toBeInTheDocument();
    expect(screen.queryByText('Meera')).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Add a child' }));
    const name = screen.getByLabelText('Student name for child 1');
    const grade = screen.getByLabelText('Change class for child 1');
    expect(name).toHaveValue('');
    expect(grade).toHaveValue('');
    await user.type(name, 'Fictional child');
    const review = screen.getByRole('button', { name: 'Review changes' });
    expect(review).toBeDisabled();
    await user.selectOptions(grade, '4');
    await user.click(review);
    await user.click(screen.getByRole('button', { name: 'Confirm and save' }));

    expect(save).toHaveBeenCalledWith(0, [
      expect.objectContaining({ name: 'Fictional child', grade: 4 }),
    ]);
    expect(await screen.findByText('Fictional child')).toBeInTheDocument();
    expect(screen.queryByText('No children added yet')).not.toBeInTheDocument();
  });

  it('keeps saved profiles when a signed-in family opens Children', async () => {
    vi.spyOn(api, 'family').mockResolvedValue({
      version: 2,
      children: [{ id: 'saved-1', name: 'Previously saved', grade: 7 }],
    });
    renderFamily('children', { binding: 'returning-family', role: 'parent' });

    expect(await screen.findByText('Previously saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit details' })).toBeInTheDocument();
    expect(screen.queryByText('No children added yet')).not.toBeInTheDocument();
  });
});
