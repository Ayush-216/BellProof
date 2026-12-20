import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, FileCheck2, LockKeyhole, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  confirmParentRegistration,
  registerParent,
  resendRegistrationCode,
} from '../api/cognito.js';

const inputClass =
  'mt-2 block w-full rounded-xl border border-line bg-surface-2 px-4 py-3 font-normal outline-none focus:ring-2 focus:ring-primary';
const actionClass =
  'flex w-full items-center justify-between rounded-xl bg-primary px-4 py-3 font-bold text-white transition-colors hover:bg-primary-strong disabled:opacity-65';
const linkClass = 'font-semibold text-primary-text underline disabled:opacity-65';

function EmailField({ defaultValue, signingIn = false }) {
  return (
    <label className="block text-sm font-bold">
      Email
      <input
        type="email"
        name="email"
        autoComplete={signingIn ? 'username' : 'email'}
        required
        defaultValue={defaultValue}
        className={inputClass}
      />
    </label>
  );
}

function PasswordField({ newPassword = false }) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor="bellproof-password" className="text-sm font-bold">
        Password
      </label>
      <div className="relative">
        <input
          id="bellproof-password"
          type={visible ? 'text' : 'password'}
          name="password"
          autoComplete={newPassword ? 'new-password' : 'current-password'}
          minLength={newPassword ? 12 : undefined}
          aria-describedby={newPassword ? 'password-rules' : undefined}
          required
          className={inputClass + ' pr-12'}
        />
        <button
          type="button"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted hover:text-primary-text"
        >
          {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
        </button>
      </div>
      {newPassword && (
        <p id="password-rules" className="mt-2 text-sm text-muted">
          Use at least 12 characters, with uppercase and lowercase letters, a number, and a symbol.
        </p>
      )}
    </div>
  );
}

function SubmitButton({ busy, label, busyLabel }) {
  return (
    <button type="submit" disabled={busy} className={actionClass}>
      {busy ? busyLabel : label}
      <ArrowRight size={17} aria-hidden="true" />
    </button>
  );
}

const registrationErrors = {
  UsernameExistsException:
    'This email already has an account. Sign in or enter your confirmation code.',
  InvalidPasswordException: 'Choose a password that meets the requirements below.',
  CodeMismatchException: 'That code is incorrect. Check the latest email and try again.',
  ExpiredCodeException: 'That code has expired. Request a new one below.',
  LimitExceededException: 'Too many attempts. Wait a moment and try again.',
  TooManyRequestsException: 'Too many attempts. Wait a moment and try again.',
};

function RegistrationForm({ onHosted, hostedBusy }) {
  const [step, setStep] = useState('create');
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event, resend = false) {
    event.preventDefault();
    const form = resend ? event.currentTarget.form : event.currentTarget;
    const fields = new FormData(form);
    const address = fields.get('email');
    const action = resend ? 'resend' : step;
    if (action === 'resend' && !form.elements.email.reportValidity()) return;
    setPending(action);
    setError('');
    setNotice('');
    try {
      if (action === 'create') {
        const result = await registerParent(address, fields.get('password'));
        setEmail(address);
        setStep(result.isSignUpComplete ? 'complete' : 'verify');
        if (!result.isSignUpComplete) setNotice('Enter the code sent to your email.');
      } else if (action === 'resend') {
        await resendRegistrationCode(address);
        setNotice('A new code was sent. Check your inbox or spam folder.');
      } else {
        await confirmParentRegistration(address, fields.get('code'));
        setStep('complete');
      }
    } catch (failure) {
      setError(
        registrationErrors[failure.name] ??
          'Could not complete this step. Try again or use AWS registration.',
      );
    } finally {
      setPending('');
    }
  }

  if (step === 'complete') {
    return (
      <div className="mt-6 space-y-4">
        <p
          role="status"
          className="rounded-lg bg-leaf-soft p-4 text-sm font-semibold text-primary-text"
        >
          Email confirmed. Your parent account is ready to use.
        </p>
        <Link to="/sign-in" className={actionClass}>
          Continue to parent sign-in <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </div>
    );
  }

  const verifying = step === 'verify';
  const busy = Boolean(pending) || hostedBusy;
  return (
    <form key={step} className="mt-6 space-y-4" onSubmit={submit}>
      {verifying && <h2 className="text-xl font-bold">Confirm your email</h2>}
      {notice && (
        <p role="status" className="text-sm text-primary-text">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-rust">
          {error}
        </p>
      )}
      <EmailField defaultValue={email} />
      {verifying ? (
        <label className="block text-sm font-bold">
          Confirmation code
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            className={inputClass}
          />
        </label>
      ) : (
        <PasswordField newPassword />
      )}
      <SubmitButton
        busy={busy}
        label={verifying ? 'Confirm email' : 'Create account'}
        busyLabel={verifying ? 'Checking...' : 'Creating account...'}
      />
      <div className="flex flex-wrap justify-between gap-3 text-sm">
        {verifying ? (
          <button
            type="button"
            onClick={(event) => submit(event, true)}
            disabled={busy}
            className={linkClass}
          >
            Resend code
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            className={linkClass}
            onClick={(event) => {
              setEmail(new FormData(event.currentTarget.form).get('email'));
              setError('');
              setStep('verify');
            }}
          >
            I already have a code
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          className="font-semibold text-muted underline"
          onClick={() => onHosted()}
        >
          Use AWS registration
        </button>
      </div>
    </form>
  );
}

export default function AuthEntry({ mode, onSignIn, onHosted, busy, error }) {
  const signup = mode === 'signup';
  const admin = mode === 'admin';
  const title = signup
    ? 'Create a parent account'
    : admin
      ? 'Administrator sign-in'
      : 'Parent sign-in';
  const description = signup
    ? 'Register with your email, then confirm it to open your family dashboard.'
    : admin
      ? 'Review official circulars, check changes by class, and publish advisories.'
      : 'Open your family dashboard and see the published instruction for each child.';
  const Icon = admin ? ShieldCheck : Users;
  return (
    <div className="rise-in mx-auto grid max-w-5xl overflow-hidden px-5 py-8 sm:px-8 sm:py-14 md:grid-cols-2">
      <aside className="hero-panel rounded-2xl md:rounded-r-none">
        <div className="hero-content flex h-full flex-col justify-between gap-8 p-7 sm:p-10">
          <FileCheck2 size={32} aria-hidden="true" />
          <div>
            <p className="font-display text-3xl leading-tight font-bold sm:text-4xl">
              Delhi school advisories
            </p>
            <p className="mt-3 text-white/85">Historical replay from December 2025</p>
          </div>
        </div>
      </aside>
      <section className="mt-4 rounded-2xl border border-line bg-surface p-7 shadow-sm sm:p-10 md:mt-0 md:rounded-l-none">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-leaf-soft text-primary-text">
          <Icon size={23} aria-hidden="true" />
        </div>
        <h1 className="mt-5 font-display text-4xl font-bold">{title}</h1>
        <p className="mt-3 leading-relaxed text-muted">{description}</p>
        {admin && (
          <p className="mt-4 rounded-lg border border-line bg-surface-2 p-3 text-sm text-muted">
            Use the administrator account issued by your BellProof deployment administrator.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-rust">
            {error}
          </p>
        )}
        {signup ? (
          <RegistrationForm onHosted={onHosted} hostedBusy={busy} />
        ) : (
          <form className="mt-6 space-y-4" onSubmit={onSignIn}>
            <EmailField signingIn />
            <PasswordField />
            <SubmitButton busy={busy} label="Sign in" busyLabel="Signing in..." />
            <div className="flex flex-wrap justify-between gap-3 text-sm">
              <button
                type="button"
                disabled={busy}
                onClick={() => onHosted({ recover: true })}
                className={linkClass}
              >
                Forgot password?
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onHosted()}
                className="font-semibold text-muted underline"
              >
                Use AWS sign-in
              </button>
            </div>
          </form>
        )}
        <p className="mt-3 flex items-center gap-2 text-sm text-muted">
          <LockKeyhole size={14} aria-hidden="true" /> Secured by AWS Cognito
        </p>
        <div className="mt-6 border-t border-line pt-4 text-sm">
          <Link
            to={signup || admin ? '/sign-in' : '/sign-up'}
            className="font-bold text-primary-text underline"
          >
            {signup
              ? 'Already have an account? Sign in'
              : admin
                ? 'Go to parent sign-in'
                : 'Create a parent account'}
          </Link>
        </div>
      </section>
    </div>
  );
}
