import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { endCognitoSession, readCognitoUser, startCognitoLogin } from '../api/cognito.js';

export default function CognitoGate({ children }) {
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
      await startCognitoLogin();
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
  return (
    <main className="mx-auto max-w-lg px-5 py-12">
      <div className="hero-panel">
        <div className="hero-content px-7 py-8">
          <h1 className="font-display text-4xl font-bold">Sign in to BellProof</h1>
          <p className="mt-3">View family advisories or review school circulars.</p>
        </div>
      </div>
      <div className="panel mt-5 space-y-4 p-7">
        {error && (
          <p role="alert" className="text-rust">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={signIn}
          className="w-full rounded-xl bg-primary p-3 font-bold text-white"
        >
          {busy ? 'Opening sign-in...' : 'Continue to AWS sign-in'}
        </button>
        <p className="text-sm text-muted">
          Parents can create an account on the sign-in page. School administrators need to be added
          by the school.
        </p>
      </div>
    </main>
  );
}
