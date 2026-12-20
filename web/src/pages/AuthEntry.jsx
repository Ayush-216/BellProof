import { ArrowRight, FileCheck2, LockKeyhole, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';

const modes = {
  parent: {
    title: 'Parent sign-in',
    description: 'Open your family dashboard and see the published instruction for each child.',
    button: 'Continue to parent sign-in',
    icon: Users,
    destination: '/sign-up',
    link: 'Create a parent account',
  },
  admin: {
    title: 'Administrator sign-in',
    description: 'Review official circulars, check changes by class, and publish advisories.',
    button: 'Continue to administrator sign-in',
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

export default function AuthEntry({ mode, onContinue, busy, error }) {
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
        <button
          type="button"
          disabled={busy}
          onClick={onContinue}
          className="mt-6 flex w-full items-center justify-between gap-3 rounded-xl bg-primary px-4 py-3 text-left font-bold text-white transition-colors hover:bg-primary-deep disabled:cursor-wait disabled:opacity-65"
        >
          {busy ? 'Opening secure sign-in...' : button}
          <ArrowRight size={17} aria-hidden="true" />
        </button>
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
