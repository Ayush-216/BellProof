import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './api/client.js';
import { readCognitoUser } from './api/cognito.js';
import { MOCK_BOARDS } from './api/mockData.js';
import App from './App.jsx';

vi.mock('./api/cognito.js', () => ({
  cognitoEnabled: true,
  readCognitoUser: vi.fn(),
  startCognitoLogin: vi.fn(),
  endCognitoSession: vi.fn(),
}));

vi.mock('./api/client.js', () => ({
  apiMode: 'http',
  s3DocumentsEnabled: false,
  api: { session: vi.fn(), getBoard: vi.fn(), family: vi.fn() },
}));

function renderApp(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.getBoard.mockResolvedValue(structuredClone(MOCK_BOARDS['1054']));
  api.family.mockResolvedValue({ version: 0, children: [] });
});

describe('information pages and the signed-in workspace', () => {
  it.each([
    ['admin', '/admin', 'Overview'],
    ['parent', '/family', 'Does my child go to school?'],
  ])('keeps the %s session when opening information pages', async (role, dashboard, heading) => {
    readCognitoUser.mockResolvedValue({ expired: false });
    api.session.mockResolvedValue({ role, binding: role, username: 'tester' });
    renderApp('/about');

    await screen.findByRole('heading', { name: 'About BellProof' });
    const footer = screen.getByRole('navigation', { name: 'Footer' });
    for (const [label, pageTitle] of [
      ['Help', 'How to use BellProof'],
      ['Privacy', 'Privacy'],
      ['Terms', 'Terms of use'],
    ]) {
      await userEvent.click(within(footer).getByRole('link', { name: label }));
      expect(screen.getByRole('heading', { name: pageTitle })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Parent sign-in' })).toBeNull();
    }

    const logo = screen.getByRole('link', { name: 'BellProof home' });
    expect(logo).toHaveAttribute('href', dashboard);
    await userEvent.click(logo);
    expect(await screen.findByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(api.session).toHaveBeenCalledTimes(1);
  });

  it('offers public navigation when there is no session', async () => {
    readCognitoUser.mockResolvedValue(null);
    renderApp('/privacy');
    expect(await screen.findByRole('heading', { name: 'Privacy' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Parent sign-in' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(api.session).not.toHaveBeenCalled();
  });

  it('opens the correct dashboard when visiting home with a session', async () => {
    readCognitoUser.mockResolvedValue({ expired: false });
    api.session.mockResolvedValue({ role: 'admin', binding: 'admin', username: 'tester' });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Parent sign-in' })).toBeNull();
  });
});
