import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import AuthEntry from './AuthEntry.jsx';
import { SiteLayout } from './PublicSite.jsx';
import { api } from '../api/client.js';
import { endCognitoSession, readCognitoUser, startCognitoLogin } from '../api/cognito.js';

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
  async function signIn() {
    setBusy(true);
    setError('');
    try {
      await startCognitoLogin({ register: mode === 'signup' });
    } catch {
      setError('Could not start AWS sign-in. Try again.');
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
      <AuthEntry mode={mode} busy={busy} error={error} onContinue={signIn} />
    </SiteLayout>
  );
}
