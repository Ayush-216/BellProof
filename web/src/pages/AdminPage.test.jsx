import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api/client.js';
import { MOCK_BOARDS, MOCK_PREVIEWS } from '../api/mockData.js';
import AdminPage from './AdminPage.jsx';

vi.mock('../api/client.js', () => ({
  apiMode: 'mock',
  api: {
    preview: vi.fn(),
    publish: vi.fn(),
    reset: vi.fn(),
  },
}));

function renderAdmin() {
  const context = {
    board: {
      ...structuredClone(MOCK_BOARDS['1056']),
      revision: 2,
    },
    loading: false,
    loadError: null,
    refresh: vi.fn(),
    applyBoard: vi.fn(),
    history: [],
  };
  return render(
    <MemoryRouter initialEntries={['/admin']}>
      <Routes>
        <Route element={<Outlet context={context} />}>
          <Route path="/admin" element={<AdminPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AdminPage', () => {
  it('removes the previous publish action when the replacement preview fails', async () => {
    api.preview
      .mockResolvedValueOnce({ ...structuredClone(MOCK_PREVIEWS['1071']), baseRevision: 2 })
      .mockRejectedValueOnce(new Error('Review required'));
    renderAdmin();
    const sample = screen.getByRole('button', { name: /circular 1071/i });
    await userEvent.click(sample);
    expect(await screen.findByRole('button', { name: /hold to publish/i })).toBeEnabled();
    await userEvent.click(sample);
    expect(await screen.findByText('Review required')).toBeVisible();
    expect(screen.queryByRole('button', { name: /hold to publish/i })).toBeNull();
  });
  it('marks a preview stale immediately when its base revision is behind', async () => {
    api.preview.mockResolvedValue({
      ...structuredClone(MOCK_PREVIEWS['1071']),
      baseRevision: 1,
    });
    renderAdmin();

    await userEvent.click(screen.getByRole('button', { name: /circular 1071/i }));

    expect(await screen.findByText('OUTDATED — DO NOT PUBLISH')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /press and hold to publish/i })).toBeDisabled();
    for (const retry of screen.getAllByRole('button', { name: /refresh and preview again/i })) {
      expect(retry).toBeEnabled();
    }
  });
});
