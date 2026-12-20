import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import AuthEntry from './AuthEntry.jsx';
import { SiteLayout } from './PublicSite.jsx';
import { api } from '../api/client.js';
import {
  endCognitoSession,
  readCognitoUser,
  signInWithPassword,
  startCognitoLogin,
} from '../api/cognito.js';

export default function CognitoGate({ children, guestPage }) {
  const { pathname } = useLocation();
  const mode =
    pathname === '/sign-up'
      ? 'signup'
      : /^\/(admin(?:\/|$)|sign-in\/admin$)/.test(pathname)
        ? 'admin'
        : 'parent';
  const [account, setAccount] = useState(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const user = await readCognitoUser();
        const session = user && !user.expired ? await api.session() : null;
        if (active) setAccount(session);
      } catch {
        if (active) {
          setAccount(null);
          setError('Could not restore your session. Sign in again.');
        }
      }
    }
    function expired() {
      setAccount(null);
      setError('Your session ended. Sign in again.');
    }
    restore();
    window.addEventListener('bellproof:expired', expired);
    return () => {
      active = false;
      window.removeEventListener('bellproof:expired', expired);
    };
  }, []);
  async function openHosted({ recover = false } = {}) {
    setBusy(true);
    setError('');
    try {
      await startCognitoLogin({ register: mode === 'signup', recover });
    } catch {
      setError('Could not open the AWS page. Try again.');
      setBusy(false);
    }
  }
  async function signIn(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await signInWithPassword(fields.get('email'), fields.get('password'));
      setAccount(await api.session());
    } catch (failure) {
      switch (failure.name) {
        case 'NotAuthorizedException':
        case 'UserNotFoundException':
          setError('The email or password is incorrect.');
          break;
        case 'UserNotConfirmedException':
          setError('Confirm your email first. Use AWS sign-in if you need another code.');
          break;
        case 'PasswordResetRequiredException':
          setError('Reset your password to continue.');
          break;
        default:
          setError('Could not sign in here. Try again or use AWS sign-in.');
      }
    } finally {
      form.reset();
      setBusy(false);
    }
  }
  if (account === undefined)
    return (
      <main className="p-8" role="status">
        Checking your session...
      </main>
    );
  if (account) return children(account, endCognitoSession);
  if (guestPage) return guestPage;
  return (
    <SiteLayout>
      <AuthEntry
        key={mode}
        mode={mode}
        busy={busy}
        error={error}
        onSignIn={signIn}
        onHosted={openHosted}
      />
    </SiteLayout>
  );
}
