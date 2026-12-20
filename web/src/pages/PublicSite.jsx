import { ArrowRight, Bell, FileCheck2, ShieldCheck, Users } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';

const links = [
  ['/about', 'About'],
  ['/help', 'Help'],
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
];

const information = {
  '/about': {
    title: 'About BellProof',
    intro: 'A school circular should tell a family what to do tomorrow.',
    sections: [
      [
        'For families',
        "Save each child's class and see the published attendance instruction with its source circular.",
      ],
      [
        'For school administrators',
        'Review the effect of an approved circular on each class before publishing a new advisory.',
      ],
      [
        'What this site covers',
        'BellProof replays three Delhi Directorate of Education circulars from December 2025. The site is a student project and does not provide current closure notices.',
      ],
    ],
  },
  '/help': {
    title: 'How to use BellProof',
    intro: 'Choose the workspace that matches your account.',
    sections: [
      [
        'Families',
        'Create and confirm an account, sign in, and open Children to save the classes you want to follow. Open Official Sources to see the evidence behind the advisory. Use fictional names for this historical replay.',
      ],
      [
        'Administrators',
        'Choose Administrator sign-in and use the account provisioned by the project administrator. Open Review circulars to preview an approved PDF. Publication history shows which advisories were approved.',
      ],
      [
        'Trouble signing in?',
        'Use Forgot your password on the secure sign-in page. If you need administrator access, ask the person who manages your BellProof deployment.',
      ],
    ],
  },
  '/privacy': {
    title: 'Privacy',
    intro: 'Use fictional child names when trying the replay.',
    sections: [
      [
        'Account information',
        'AWS Cognito handles sign-in, account email and password recovery. BellProof uses your verified account to determine which dashboard you can access.',
      ],
      [
        'Saved profiles',
        'BellProof stores the child names and classes you choose to save, linked to your account. These profiles are used to show the relevant grade instructions in your family workspace.',
      ],
      [
        'Documents',
        'Approved circulars and administrator uploads are held in private Amazon S3 storage. An authenticated user can request a short-lived link to the official source.',
      ],
    ],
  },
  '/terms': {
    title: 'Terms of use',
    intro: 'BellProof is an educational replay of published school circulars.',
    sections: [
      [
        'Check current instructions with your school',
        "Use your school's current official communication for attendance decisions. BellProof covers a historical set of Delhi circulars.",
      ],
      [
        'Use the workspace responsibly',
        'Use your own account. Use fictional names in profiles and upload only the approved circulars in the administrator workspace.',
      ],
      [
        'Review before publishing',
        'Administrators should compare the proposed changes with the original document before publishing an advisory in the replay.',
      ],
    ],
  },
};

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-6 sm:px-8">
        <p className="text-sm text-muted">
          BellProof &middot; Delhi school circulars, December 2025
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
          {links.map(([to, label]) => (
            <Link key={to} to={to} className="text-muted transition-colors hover:text-primary-text">
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

export function SiteLayout({ children }) {
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link to="/" className="inline-flex items-center gap-3 text-xl font-extrabold">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-white">
              <Bell size={20} aria-hidden="true" />
            </span>
            BellProof
          </Link>
          <nav
            aria-label="Public navigation"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold"
          >
            {links.slice(0, 2).map(([to, label]) => (
              <NavLink key={to} to={to} className="text-muted hover:text-primary-text">
                {label}
              </NavLink>
            ))}
            <Link to="/sign-in/admin" className="text-muted hover:text-primary-text">
              Administrator sign-in
            </Link>
            <Link to="/sign-in" className="rounded-lg bg-primary px-4 py-2.5 text-white">
              Parent sign-in
            </Link>
          </nav>
        </div>
      </header>
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

export const informationPaths = Object.keys(information);

const signedInHelp = {
  parent: [
    'Family workspace',
    'Open Children to save or update the classes you follow. Open Official Sources to see the circulars and evidence behind the published advisory.',
  ],
  admin: [
    'Administrator workspace',
    'Open Review circulars to preview an approved PDF before publishing. Open Publication history to see prior advisories, or Settings to restore the initial replay.',
  ],
};

export function InformationPage({ pathname, role }) {
  const { title, intro, sections } = information[pathname];
  const workspaceHelp = pathname === '/help' ? signedInHelp[role] : null;
  const content = workspaceHelp ? [workspaceHelp] : sections;
  return (
    <article className="rise-in mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
      <h1 className="font-display text-4xl font-bold sm:text-5xl">{title}</h1>
      <p className="mt-4 text-lg text-muted">
        {workspaceHelp ? 'Use the workspace navigation to find these tools.' : intro}
      </p>
      <div className="mt-8 divide-y divide-line border-y border-line">
        {content.map(([heading, content]) => (
          <section key={heading} className="py-6">
            <h2 className="text-xl font-bold">{heading}</h2>
            <p className="mt-2 leading-relaxed text-muted">{content}</p>
          </section>
        ))}
      </div>
    </article>
  );
}

export function PublicHome() {
  return (
    <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
      <section className="hero-panel rise-in">
        <div className="hero-content grid gap-8 px-6 py-10 sm:px-10 sm:py-14 lg:grid-cols-[1.35fr_0.65fr] lg:items-end">
          <div>
            <h1 className="max-w-3xl font-display text-4xl leading-tight font-bold sm:text-6xl">
              Know what the school circular means for your child.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-white/85">
              See class-by-class instructions and the official sources behind them.
            </p>
            <Link
              to="/sign-in"
              className="mt-7 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 font-bold text-[#124536] transition-transform hover:-translate-y-0.5"
            >
              Parent sign-in <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
          <aside className="rounded-2xl border border-white/30 bg-black/15 p-5">
            <FileCheck2 aria-hidden="true" />
            <h2 className="mt-3 text-xl font-bold">Explore a historical replay</h2>
            <p className="mt-2 leading-relaxed text-white/85">
              Follow three Delhi school circulars from December 2025 and see how class instructions
              changed.
            </p>
          </aside>
        </div>
      </section>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <section className="panel p-6">
          <Users className="text-primary-text" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold">New to BellProof?</h2>
          <p className="mt-2 text-muted">
            Create a parent account to save classes you want to follow.
          </p>
          <Link to="/sign-up" className="mt-4 inline-block font-bold text-primary-text underline">
            Create a parent account
          </Link>
        </section>
        <section className="panel p-6">
          <ShieldCheck className="text-primary-text" aria-hidden="true" />
          <h2 className="mt-3 text-xl font-bold">Review and publish circulars</h2>
          <p className="mt-2 text-muted">
            Open the administrator workspace with a provisioned account.
          </p>
          <Link
            to="/sign-in/admin"
            className="mt-4 inline-block font-bold text-primary-text underline"
          >
            Administrator sign-in
          </Link>
        </section>
      </div>
    </div>
  );
}
