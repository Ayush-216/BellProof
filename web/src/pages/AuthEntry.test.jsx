import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import {
  confirmParentRegistration,
  registerParent,
  resendRegistrationCode,
} from '../api/cognito.js';
import AuthEntry from './AuthEntry.jsx';

vi.mock('../api/cognito.js', () => ({
  registerParent: vi.fn(),
  confirmParentRegistration: vi.fn(),
  resendRegistrationCode: vi.fn(),
}));

it('creates a parent account, resends a code, and confirms the account in place', async () => {
  registerParent.mockResolvedValue({ isSignUpComplete: false });
  confirmParentRegistration.mockResolvedValue({ isSignUpComplete: true });
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <AuthEntry mode="signup" busy={false} />
    </MemoryRouter>,
  );

  await user.type(screen.getByLabelText('Email'), 'parent@example.com');
  await user.type(screen.getByLabelText('Password', { exact: true }), 'ExamplePassword12!');
  await user.click(screen.getByRole('button', { name: 'Create account' }));
  expect(registerParent).toHaveBeenCalledWith('parent@example.com', 'ExamplePassword12!');
  await screen.findByRole('heading', { name: 'Confirm your email' });

  await user.click(screen.getByRole('button', { name: 'Resend code' }));
  expect(resendRegistrationCode).toHaveBeenCalledWith('parent@example.com');
  await user.type(screen.getByLabelText('Confirmation code'), '123456');
  await user.click(screen.getByRole('button', { name: 'Confirm email' }));
  expect(confirmParentRegistration).toHaveBeenCalledWith('parent@example.com', '123456');
  expect(await screen.findByRole('link', { name: 'Continue to parent sign-in' })).toBeVisible();
});
