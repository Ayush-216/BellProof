import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Bell, Eye, EyeOff, FileCheck2, ShieldCheck, Users } from 'lucide-react';
import { api, authMode } from '../api/client.js';

function PasswordInput(props) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="relative mt-2 block">
      <input {...props} type={visible ? 'text' : 'password'} className="block w-full rounded-xl border border-line bg-surface-2 p-3 pr-12" />
      <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} title={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)} className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-ink">
        {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
      </button>
    </span>
  );
}

function GateShell({ title, description, children, footer }) {
  return (
    <main className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-8 px-5 py-10 lg:grid-cols-[1.05fr_0.95fr] lg:py-16">
      <section className="hero-panel">
        <div className="hero-content px-7 py-9 sm:px-10 sm:py-12">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/12 text-white">
              <Bell className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-2xl font-bold">BellProof</p>
              <p className="text-xs font-bold tracking-widest text-[#ffe1a8]">DELHI SCHOOL ADVISORIES</p>
            </div>
          </div>
          <h1 className="mt-10 max-w-xl font-display text-4xl leading-tight font-bold sm:text-5xl">{title}</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#d8eee5]">{description}</p>
          <ul className="mt-8 space-y-3 text-sm font-semibold text-[#eef8f3]">
            <li className="flex items-center gap-3"><Users className="h-5 w-5 text-[#ffe1a8]" aria-hidden="true" /> One clear instruction for every child</li>
            <li className="flex items-center gap-3"><FileCheck2 className="h-5 w-5 text-[#ffe1a8]" aria-hidden="true" /> Every answer linked to the official circular</li>
            <li className="flex items-center gap-3"><ShieldCheck className="h-5 w-5 text-[#ffe1a8]" aria-hidden="true" /> Family profiles stay private to your account</li>
          </ul>
        </div>
      </section>
      <section>
        {children}
        <p className="mt-5 text-center text-sm text-muted">{footer}</p>
      </section>
    </main>
  );
}

function useAccount() {
  const [account, setAccount] = useState(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api.session().then(
      (user) => {
        if (active) setAccount(user);
      },
      () => {
        if (active) {
          setError(
            authMode === 'cognito'
              ? 'Cannot reach BellProof. Check your connection and try again.'
              : 'Cannot reach the local server. Check that it is running.',
          );
          setAccount(null);
        }
      },
    );
    const expire = () => {
      setAccount(null);
      setError('Session ended. Please sign in again.');
    };
    window.addEventListener('bellproof:expired', expire);
    return () => {
      active = false;
      window.removeEventListener('bellproof:expired', expire);
    };
  }, []);
  return { account, setAccount, error, setError };
}

function CloudAccountGate({ children }) {
  const location = useLocation();
  const administratorRoute = location.pathname === '/admin';
  const { account, setAccount, error, setError } = useAccount();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  async function logout() {
    try {
      await api.logout();
    } catch {
      // Local Cognito sign-out still happens in the API adapter.
    }
    setAccount(null);
    setMode('signin');
    setPassword('');
    setCode('');
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'signin') {
        setAccount(await api.cloud.signIn(email, password));
      } else if (mode === 'register') {
        await api.cloud.signUp(email, password);
        setMode('confirm');
        setNotice('Enter the confirmation code sent to your email.');
      } else if (mode === 'confirm') {
        setAccount(await api.cloud.confirm(email, code, password));
      } else if (mode === 'forgot') {
        await api.cloud.forgotPassword(email);
        setMode('reset');
        setNotice('Enter the reset code sent to your email and choose a new password.');
      } else if (mode === 'reset') {
        await api.cloud.confirmForgotPassword(email, code, password);
        setMode('signin');
        setPassword('');
        setCode('');
        setNotice('Password updated. Sign in with the new password.');
      }
    } catch (err) {
      if (err?.code === 'UserNotConfirmedException') {
        setMode('confirm');
        setNotice('Confirm your email before signing in.');
      } else {
        setError(
          mode === 'signin'
            ? 'Incorrect email or password, or the account is not confirmed.'
            : err.message,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (account === undefined) return <p className="p-8">Restoring session...</p>;
  if (account) return children(account, logout);

  const titles = {
    signin: administratorRoute
      ? ['Administrator sign in', 'Review official circulars and publish advisories for families.']
      : ['Welcome back', 'Sign in to see the published instruction for every child.'],
    register: [
      'Create a parent account',
      'Register as a parent. Administrator access is issued by the school.',
    ],
    confirm: ['Confirm your email', 'Enter the code sent to your email address.'],
    forgot: ['Reset your password', 'We will email a reset code if the account exists.'],
    reset: ['Choose a new password', 'Enter the reset code and a password of at least 12 characters.'],
  };
  const [title, description] = titles[mode];

  return (
    <GateShell
      title={title}
      description={description}
      footer="Official circulars, explained for every class."
    >
      <form className="panel space-y-5 p-7" onSubmit={submit}>
        <label className="block font-bold">
          Email
          <input
            required
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            className="mt-2 block w-full rounded-xl border border-line bg-surface-2 p-3"
          />
        </label>
        {mode !== 'forgot' && (
          <label className="block font-bold">
            {mode === 'reset' ? 'New password' : 'Password'}
            <PasswordInput
              required={mode !== 'confirm'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              minLength={12}
              maxLength={128}
            />
          </label>
        )}
        {(mode === 'confirm' || mode === 'reset') && (
          <label className="block font-bold">
            Confirmation code
            <input
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="one-time-code"
              inputMode="numeric"
              className="mt-2 block w-full rounded-xl border border-line bg-surface-2 p-3"
            />
          </label>
        )}
        {mode === 'register' && (
          <p className="text-sm text-muted">
            Use at least 12 characters. Administrator access is issued separately by the school.
          </p>
        )}
        {notice && <p className="text-sm font-bold text-primary-text">{notice}</p>}
        {error && (
          <p role="alert" className="text-rust">
            {error}
          </p>
        )}
        <button disabled={busy} className="w-full rounded-xl bg-primary p-3 font-bold text-white">
          {busy
            ? 'Please wait...'
            : {
                signin: 'Sign in',
                register: 'Create parent account',
                confirm: 'Confirm and sign in',
                forgot: 'Email reset code',
                reset: 'Update password',
              }[mode]}
        </button>
        {mode === 'confirm' && (
          <button
            type="button"
            disabled={busy || !email}
            className="w-full text-sm font-bold text-primary-text"
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await api.cloud.resendCode(email);
                setNotice('A new confirmation code was sent.');
              } catch (err) {
                setError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Resend confirmation code
          </button>
        )}
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-bold text-primary-text">
          {mode !== 'signin' && (
            <button type="button" disabled={busy} onClick={() => setMode('signin')}>
              Back to sign in
            </button>
          )}
          {mode === 'signin' && (
            <>
              {!administratorRoute && (
                <button type="button" disabled={busy} onClick={() => setMode('register')}>
                  Create a parent account
                </button>
              )}
              <button type="button" disabled={busy} onClick={() => setMode('forgot')}>
                Forgot password?
              </button>
            </>
          )}
        </div>
      </form>
    </GateShell>
  );
}

function LocalAccountGate({ children }) {
  const { account, setAccount, error, setError } = useAccount();
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);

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
  return (
    <GateShell
      title={register ? 'Create an account' : 'Welcome back'}
      description={
        register
          ? 'Register as a parent. School administrators need an invitation.'
          : 'Sign in to view family advisories or review school circulars.'
      }
      footer="Official circulars, explained for every class."
    >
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
          <PasswordInput
            required
            name="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            minLength={12}
            maxLength={128}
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
                <PasswordInput name="invite" autoComplete="off" />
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
    </GateShell>
  );
}

export default function AccountGate({ children }) {
  return authMode === 'cognito' ? (
    <CloudAccountGate>{children}</CloudAccountGate>
  ) : (
    <LocalAccountGate>{children}</LocalAccountGate>
  );
}
