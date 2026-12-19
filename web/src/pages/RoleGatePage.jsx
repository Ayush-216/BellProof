import { Link } from 'react-router-dom';
import { ArrowRight, Check, ShieldCheck, TriangleAlert, Users, X } from 'lucide-react';

const ROLES = [
  {
    id: 'parent',
    title: 'Parent',
    eyebrow: 'FAMILY VIEW',
    description: 'See the published instruction for each child and the circular behind it.',
    icon: Users,
    accent: 'bg-navy-soft text-navy',
    button: 'Continue as Parent',
    allowed: ['View published advisories', 'Inspect evidence and source PDFs'],
    denied: ['Preview circulars', 'Publish or reset advisories'],
  },
  {
    id: 'admin',
    title: 'Admin',
    eyebrow: 'REVIEW DESK',
    description: 'Preview a circular, inspect its impact, and publish only after review.',
    icon: ShieldCheck,
    accent: 'bg-ochre-soft text-ochre',
    button: 'Continue as Admin',
    allowed: ['Preview and compare circulars', 'Publish reviewed advisories'],
    denied: ['Change a family profile for parents'],
  },
];

export default function RoleGatePage({ intendedPath, onSelect }) {
  return (
    <section className="rise-in">
      <div className="hero-panel">
        <div className="hero-content px-6 py-8 sm:px-9 sm:py-10">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-extrabold tracking-wide text-[#ffe1a8]">
            <span className="status-dot h-2 w-2 rounded-full bg-accent" />
            DEMO ROLE GATE
          </p>
          <h1 className="mt-5 max-w-3xl font-display text-4xl leading-[1.03] font-bold tracking-tight sm:text-5xl lg:text-6xl">
            Who is using BellProof?
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#d8eee5] sm:text-lg">
            Choose the role for this tab. Parents see only published advice; admins review and
            publish. Open another tab to run the other role beside it.
          </p>
          {intendedPath === '/admin' && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-xl bg-ochre-soft px-3.5 py-2 text-sm font-extrabold text-ochre">
              <TriangleAlert className="h-4 w-4" aria-hidden="true" />
              Admin access requested — the Parent role will be denied at the route guard.
            </p>
          )}
        </div>
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        {ROLES.map((role) => {
          const Icon = role.icon;
          return (
            <article key={role.id} className="panel flex flex-col p-6 sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <span
                  className={`flex h-14 w-14 items-center justify-center rounded-2xl ${role.accent}`}
                >
                  <Icon className="h-7 w-7" aria-hidden="true" />
                </span>
                <span className="rounded-full bg-surface-2 px-3 py-1.5 text-[11px] font-extrabold tracking-wide text-muted">
                  {role.eyebrow}
                </span>
              </div>
              <h2 className="mt-5 font-display text-3xl font-bold">{role.title}</h2>
              <p className="mt-2 leading-relaxed text-muted">{role.description}</p>

              <ul className="mt-5 space-y-2.5 text-sm font-semibold">
                {role.allowed.map((item) => (
                  <li key={item} className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-leaf-soft text-leaf">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    {item}
                  </li>
                ))}
                {role.denied.map((item) => (
                  <li key={item} className="flex items-center gap-2.5 text-muted">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rust-soft text-rust">
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => onSelect(role.id)}
                className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-primary-strong"
              >
                {role.button}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </article>
          );
        })}
      </div>

      <p className="mt-5 rounded-2xl border border-line bg-surface px-5 py-4 text-sm leading-relaxed text-muted">
        <strong className="text-ink">Demo boundary:</strong> this gate controls the interface and
        sends the selected role through the frozen <code>X-Demo-Role</code> contract. It is not
        login or identity proof; production role enforcement belongs on the API.
      </p>
    </section>
  );
}

export function AccessDeniedPage({ onSwitchRole }) {
  return (
    <section className="panel rise-in mx-auto max-w-2xl p-7 text-center sm:p-10">
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-rust-soft text-rust">
        <ShieldCheck className="h-8 w-8" aria-hidden="true" />
      </span>
      <p className="mt-5 text-xs font-extrabold tracking-wide text-rust">403 · ROLE GUARD</p>
      <h1 className="mt-2 font-display text-4xl font-bold">Parents cannot open Admin.</h1>
      <p className="mx-auto mt-3 max-w-xl leading-relaxed text-muted">
        This tab is using the Parent role, so preview, publish, and reset controls are not
        available. The API also rejects parent preview requests with 403.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-3">
        <Link
          to="/family"
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-extrabold text-white hover:bg-primary-strong"
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          Go to Family
        </Link>
        <button
          type="button"
          onClick={onSwitchRole}
          className="inline-flex items-center gap-2 rounded-xl border border-primary bg-surface px-4 py-2.5 text-sm font-extrabold text-primary-text hover:bg-leaf-soft"
        >
          Switch demo role
        </button>
      </div>
    </section>
  );
}
