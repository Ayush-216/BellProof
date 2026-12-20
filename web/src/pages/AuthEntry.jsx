import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, FileCheck2, LockKeyhole, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';

const modes = {
  parent: {
    title: 'Parent sign-in',
    description: 'Open your family dashboard and see the published instruction for each child.',
    button: 'Sign in',
    icon: Users,
    destination: '/sign-up',
    link: 'Create a parent account',
  },
  admin: {
    title: 'Administrator sign-in',
    description: 'Review official circulars, check changes by class, and publish advisories.',
    button: 'Sign in',
    icon: ShieldCheck,
    destination: '/sign-in',
    link: 'Go to parent sign-in',
  },
  signup: {
    title: 'Create a parent account',
    description: 'Register with your email, then confirm it to open your family dashboard.',
    button: 'Continue to registration',
    icon: Users,
    destination: '/sign-in',
    link: 'Already have an account? Sign in',
  },
};

export default function AuthEntry({ mode, onSignIn, onHosted, busy, error }) {
  const [visible, setVisible] = useState(false);
  const { title, description, button, icon: Icon, destination, link } = modes[mode];
  return (
    <div className="rise-in mx-auto grid max-w-5xl overflow-hidden px-5 py-8 sm:px-8 sm:py-14 md:grid-cols-2">
      <aside className="hero-panel rounded-2xl md:rounded-r-none">
        <div className="hero-content flex h-full flex-col justify-between gap-8 p-7 sm:p-10">
          <FileCheck2 size={32} aria-hidden="true" />
          <div>
            <p className="font-display text-3xl leading-tight font-bold sm:text-4xl">
              The circular. The class. The instruction.
            </p>
            <p className="mt-3 text-white/85">Delhi school advisories &middot; Historical replay</p>
          </div>
        </div>
      </aside>
      <section className="mt-4 rounded-2xl border border-line bg-surface p-7 shadow-sm sm:p-10 md:mt-0 md:rounded-l-none">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-leaf-soft text-primary-text">
          <Icon size={23} aria-hidden="true" />
        </div>
        <h1 className="mt-5 font-display text-4xl font-bold">{title}</h1>
        <p className="mt-3 leading-relaxed text-muted">{description}</p>
        {mode === 'admin' && (
          <p className="mt-4 rounded-lg border border-line bg-surface-2 p-3 text-sm text-muted">
            Use the administrator account issued by your BellProof deployment administrator.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-rust">
            {error}
          </p>
        )}
        {mode === 'signup' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onHosted()}
            className="mt-6 flex w-full items-center justify-between rounded-xl bg-primary px-4 py-3 font-bold text-white transition-colors hover:bg-primary-strong disabled:opacity-65"
          >
            {busy ? 'Opening registration...' : button}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={onSignIn}>
            <label className="block text-sm font-bold">
              Email
              <input
                type="email"
                name="email"
                autoComplete="username"
                required
                className="mt-2 block w-full rounded-xl border border-line bg-surface-2 px-4 py-3 font-normal outline-none focus:ring-2 focus:ring-primary"
              />
            </label>
            <div>
              <label htmlFor="bellproof-password" className="text-sm font-bold">
                Password
              </label>
              <div className="relative mt-2">
                <input
                  id="bellproof-password"
                  type={visible ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  required
                  className="block w-full rounded-xl border border-line bg-surface-2 px-4 py-3 pr-12 outline-none focus:ring-2 focus:ring-primary"
                />
                <button
                  type="button"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  aria-pressed={visible}
                  onClick={() => setVisible(!visible)}
                  className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted hover:text-primary-text"
                >
                  {visible ? (
                    <EyeOff size={19} aria-hidden="true" />
                  ) : (
                    <Eye size={19} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-between rounded-xl bg-primary px-4 py-3 font-bold text-white transition-colors hover:bg-primary-strong disabled:opacity-65"
            >
              {busy ? 'Signing in...' : button}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            <div className="flex flex-wrap justify-between gap-3 text-sm">
              <button
                type="button"
                disabled={busy}
                onClick={() => onHosted({ recover: true })}
                className="font-semibold text-primary-text underline"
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
          <Link to={destination} className="font-bold text-primary-text underline">
            {link}
          </Link>
        </div>
      </section>
    </div>
  );
}
