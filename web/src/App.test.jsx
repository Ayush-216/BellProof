import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api/client.js';
import { MOCK_BOARDS } from './api/mockData.js';
import App from './App.jsx';

vi.mock('./api/client.js', () => ({
  apiMode: 'mock',
  authMode: 'local',
  api: {
    getBoard: vi.fn(),
    preview: vi.fn(),
    publish: vi.fn(),
    reset: vi.fn(),
  },
}));

function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.dataset.theme = 'light';
  api.getBoard.mockResolvedValue(structuredClone(MOCK_BOARDS['1054']));
});

describe('demo role gate', () => {
  it('lets a parent into Family without showing Admin navigation', async () => {
    renderApp('/');
    expect(screen.getByRole('heading', { name: /who is using bellproof/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /continue as parent/i }));

    expect(
      await screen.findByRole('heading', { name: /does my child go to school/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('PARENT ROLE')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^admin$/i })).not.toBeInTheDocument();
    expect(sessionStorage.getItem('bellproof:demo-role')).toBe('parent');

    await userEvent.click(screen.getByRole('button', { name: /switch role/i }));
    expect(screen.getByRole('heading', { name: /who is using bellproof/i })).toBeInTheDocument();
    expect(sessionStorage.getItem('bellproof:demo-role')).toBeNull();
  });

  it.each([
    ['/family', 'admin'],
    ['/?next=/family', 'admin'],
    ['/admin', 'parent'],
  ])('prioritizes the selected role when arriving via %s as %s', async (path, role) => {
    renderApp(path);
    await userEvent.click(
      await screen.findByRole('button', { name: new RegExp('continue as ' + role, 'i') }),
    );
    expect(
      await screen.findByRole('heading', {
        name: role === 'admin' ? /review evidence/i : /does my child/i,
      }),
    ).toBeVisible();
  });
  it('redirects an admin opening a family URL back to review', async () => {
    sessionStorage.setItem('bellproof:demo-role', 'admin');
    renderApp('/family');
    expect(await screen.findByRole('heading', { name: /review evidence/i })).toBeVisible();
    expect(screen.queryByText('Your children')).toBeNull();
    expect(screen.queryByRole('link', { name: /family/i })).toBeNull();
  });
  it('denies a parent who requests Admin, then allows an explicit role switch', async () => {
    sessionStorage.setItem('bellproof:demo-role', 'parent');
    renderApp('/admin');
    expect(
      await screen.findByRole('heading', { name: /parents cannot open admin/i }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /switch demo role/i }));
    await userEvent.click(screen.getByRole('button', { name: /continue as admin/i }));

    expect(
      await screen.findByRole('heading', { name: /review evidence\. then publish/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('ADMIN ROLE')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^family$/i })).toBeNull();
    expect(screen.getByRole('link', { name: /^admin$/i })).toBeInTheDocument();
  });
});
