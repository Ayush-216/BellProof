import { useState, useEffect } from 'react';
import { api } from '../api/client.js';

export default function AccountGate({ children, guestPage }) {
  const [account, setAccount] = useState(undefined);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.session().then(
      (user) => {
        if (active) setAccount(user);
      },
      () => {
        if (active) {
          setError('Cannot reach the local server. Check that it is running.');
          setAccount(null);
        }
      },
    );
    const expire = () => {
      setAccount(null);
      setRegister(false);
      setError('Session ended. Please sign in again.');
    };
    window.addEventListener('bellproof:expired', expire);
    return () => {
      active = false;
      window.removeEventListener('bellproof:expired', expire);
    };
  }, []);
  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (!data.invite) delete data.invite;
    setBusy(true);
    setError('');
    try {
      const user = await api.authenticate(register, data);
      setAccount(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await api.logout();
      setAccount(null);
      setRegister(false);
      setError('');
    } catch (err) {
      window.alert(err.message);
    }
  }
  if (account === undefined) return <p className="p-8">Restoring session...</p>;
  if (account) return children(account, logout);
  if (guestPage) return guestPage;
  return (
    <main className="mx-auto max-w-lg px-5 py-12">
      <div className="hero-panel">
        <div className="hero-content px-7 py-8">
          <p className="text-xs font-extrabold tracking-widest text-[#ffe1a8]">
            BELLPROOF &middot; DELHI
          </p>
          <h1 className="mt-3 font-display text-4xl font-bold">
            {register ? 'Create an account' : 'Welcome back'}
          </h1>
          <p className="mt-3 text-sm">
            {register
              ? 'Register as a parent. School administrators need an invitation.'
              : 'Sign in to view family advisories or review school circulars.'}
          </p>
        </div>
      </div>
      <form key={String(register)} className="panel mt-5 space-y-5 p-7" onSubmit={submit}>
        <label className="block font-bold">
          Username
          <input
            required
            name="username"
            autoComplete="username"
            pattern="[a-zA-Z0-9_.\-]{3,40}"
            title="3 to 40 letters, numbers, dots, underscores or hyphens"
            className="mt-2 block w-full rounded-xl border border-line bg-surface-2 p-3"
          />
        </label>
        <label className="block font-bold">
          Password
          <input
            type="password"
            required
            name="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            minLength={12}
            maxLength={128}
            className="mt-2 block w-full rounded-xl border border-line bg-surface-2 p-3"
          />
        </label>
        {register && (
          <>
            <p className="text-sm text-muted">
              Use 3 to 40 letters, numbers, dots, underscores or hyphens for your username and at
              least 12 characters for your password.
            </p>
            <details>
              <summary className="cursor-pointer text-sm font-bold text-primary-text">
                Have an admin invitation?
              </summary>
              <label className="mt-2 block text-sm">
                Invitation code
                <input
                  name="invite"
                  type="password"
                  autoComplete="off"
                  className="mt-2 block w-full rounded-xl border border-line bg-surface-2 p-3"
                />
              </label>
            </details>
          </>
        )}
        {error && (
          <p role="alert" className="text-rust">
            {error}
          </p>
        )}
        <button disabled={busy} className="w-full rounded-xl bg-primary p-3 font-bold text-white">
          {busy ? 'Please wait...' : register ? 'Create account' : 'Sign in'}
        </button>
        <button
          type="button"
          disabled={busy}
          className="w-full text-sm font-bold text-primary-text"
          onClick={() => {
            setError('');
            setRegister(!register);
          }}
        >
          {register ? 'Back to sign in' : 'Create an account'}
        </button>
      </form>
      <p className="mt-5 text-center text-sm text-muted">
        Local server &middot; Historical replay, December 2025
      </p>
    </main>
  );
}
