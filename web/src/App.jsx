import CognitoGate from './pages/CognitoGate.jsx';
import { cognitoEnabled } from './api/cognito.js';
import AccountGate from './pages/AccountGate.jsx';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Bell,
  FileSearch,
  History,
  Home,
  Moon,
  Repeat2,
  Settings,
  ShieldCheck,
  Sun,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { api, apiMode } from './api/client.js';
import {
  canAccessRoute,
  clearDemoRole,
  defaultRouteForRole,
  readDemoRole,
  saveDemoRole,
} from './lib/role.js';
import {
  InformationPage,
  informationPaths,
  PublicHome,
  SiteFooter,
  SiteLayout,
} from './pages/PublicSite.jsx';
import RoleGatePage, { AccessDeniedPage } from './pages/RoleGatePage.jsx';

const FamilyPage = lazy(() => import('./pages/FamilyPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));

const LAST_BOARD_KEY = 'bellproof:last-board:' + apiMode;
const HISTORY_KEY = 'bellproof:history';
const THEME_KEY = 'bellproof:theme';

function readHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY));
    if (Array.isArray(saved)) {
      return saved.filter(
        (entry) => Number.isInteger(entry?.revision) && typeof entry?.asOf === 'string',
      );
    }
  } catch {
    // start empty
  }
  return [];
}

function modesByGrade(board) {
  return Object.fromEntries((board?.decisions ?? []).map((d) => [d.grade, d.mode]));
}

function readLastBoard() {
  try {
    return JSON.parse(localStorage.getItem(LAST_BOARD_KEY));
  } catch {
    return null;
  }
}

function PageFallback() {
  return (
    <section aria-busy="true" aria-label="Loading BellProof">
      <div className="skeleton h-56 w-full" />
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <div className="skeleton h-64 w-full" />
        <div className="skeleton h-64 w-full" />
      </div>
    </section>
  );
}

export default function App() {
  const { pathname } = useLocation();
  if (apiMode === 'mock') return <Dashboard />;
  const Gate = cognitoEnabled ? CognitoGate : AccountGate;
  let guestPage;
  if (informationPaths.includes(pathname)) {
    guestPage = (
      <SiteLayout>
        <InformationPage pathname={pathname} />
      </SiteLayout>
    );
  } else if (cognitoEnabled && pathname === '/') {
    guestPage = (
      <SiteLayout>
        <PublicHome />
      </SiteLayout>
    );
  }
  return (
    <Gate guestPage={guestPage}>
      {(account, logout) => <Dashboard key={account.binding} account={account} logout={logout} />}
    </Gate>
  );
}
function Dashboard({ account, logout }) {
  const navigate = useNavigate();
  const [demoRole, setRole] = useState(() => (account ? null : readDemoRole()));
  const role = account?.role ?? demoRole;

  const [board, setBoard] = useState(null);
  const [previousModes, setPreviousModes] = useState({});
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [history, setHistory] = useState(() => (apiMode === 'mock' ? readHistory() : []));
  const [lastUpdated, setLastUpdated] = useState(null);
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light');
  const boardRef = useRef(null);
  const refreshSequence = useRef(0);

  const selectRole = useCallback(
    (nextRole) => {
      saveDemoRole(nextRole);
      setRole(nextRole);
      navigate(defaultRouteForRole(nextRole), { replace: true });
    },
    [navigate],
  );

  const switchRole = useCallback(() => {
    if (account) return logout();
    else {
      clearDemoRole();
      setRole(null);
    }
    navigate('/', { replace: true });
  }, [account, logout, navigate]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Accept a board only if it is at least as new as the one on screen.
  // Polling, tab focus, and cross-tab storage events can race; an older
  // revision must never replace a newer published advisory.
  const applyBoard = useCallback((incoming) => {
    const current = boardRef.current;
    if (current && incoming.revision < current.revision) return false;

    if (current && incoming.revision > current.revision) {
      setPreviousModes(modesByGrade(current));
    } else if (!current) {
      const last = readLastBoard();
      if (last?.board && last.board.revision < incoming.revision) {
        setPreviousModes(modesByGrade(last.board));
      } else if (last?.previousModes) {
        setPreviousModes(last.previousModes);
      }
    }

    if (apiMode === 'mock' && (!current || incoming.revision > current.revision)) {
      setHistory((entries) => {
        if (entries[0]?.revision === incoming.revision) return entries;
        const next = [
          { revision: incoming.revision, asOf: incoming.asOf, at: new Date().toISOString() },
          ...entries.filter((entry) => entry.revision !== incoming.revision),
        ].slice(0, 8);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        return next;
      });
    }

    boardRef.current = incoming;
    setBoard(incoming);
    setOffline(false);
    setLoadError(null);
    setLoading(false);
    setLastUpdated(new Date());
    return true;
  }, []);

  useEffect(() => {
    if (board) {
      localStorage.setItem(LAST_BOARD_KEY, JSON.stringify({ board, previousModes }));
    }
  }, [board, previousModes]);

  const refresh = useCallback(async () => {
    if (!role) return;
    const sequence = ++refreshSequence.current;
    try {
      const incoming = await api.getBoard(role);
      // A slower earlier request must not overwrite the state produced by
      // a newer refresh, even when both happen to carry the same revision.
      if (sequence === refreshSequence.current) applyBoard(incoming);
    } catch (error) {
      if (sequence !== refreshSequence.current) return;
      setLoading(false);
      if (boardRef.current) {
        setOffline(true); // keep last known data, warn visibly
      } else {
        setLoadError(error);
      }
    }
  }, [applyBoard, role]);

  useEffect(() => {
    if (!role) return undefined;
    // Initial load plus polling; state updates happen after the await.
    refresh();
    const timer = setInterval(refresh, 2500);
    const onFocus = () => refresh();
    const onStorage = (event) => {
      if (event.key === 'bellproof:mock-board') refresh();
      if (apiMode === 'mock' && event.key === HISTORY_KEY) setHistory(readHistory());
      if (event.key === THEME_KEY && (event.newValue === 'dark' || event.newValue === 'light')) {
        setTheme(event.newValue);
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh, role]);

  const denied = role ? (
    <AccessDeniedPage onSwitchRole={switchRole} authenticated={Boolean(account)} />
  ) : (
    <Navigate to="/" replace />
  );

  const navItems =
    role === 'admin'
      ? [
          { to: '/admin', label: 'Overview', icon: Home, end: true },
          { to: '/admin/review', label: 'Review circulars', icon: FileSearch },
          { to: '/admin/history', label: 'Publication history', icon: History },
          { to: '/admin/settings', label: 'Settings', icon: Settings },
        ]
      : role === 'parent'
        ? [
            { to: '/family', label: 'Overview', icon: Home, end: true },
            { to: '/family/children', label: 'Children', icon: Users },
            { to: '/family/sources', label: 'Official sources', icon: FileSearch },
          ]
        : [];

  return (
    <div className="flex min-h-screen flex-col">
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: 'var(--color-surface)',
            color: 'var(--color-ink)',
            border: '1px solid var(--color-line)',
            borderRadius: '14px',
            boxShadow: '0 16px 38px rgb(21 35 31 / 0.16)',
          },
        }}
      />

      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link
            to={role ? defaultRouteForRole(role) : '/'}
            className="flex items-center gap-3"
            aria-label="BellProof home"
          >
            <span className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-primary text-white shadow-sm">
              <Bell className="h-5 w-5" aria-hidden="true" />
              <span className="absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[10px] font-extrabold text-white">
                ✓
              </span>
            </span>
            <span>
              <span className="block font-display text-[1.45rem] leading-none font-bold tracking-tight">
                Bell<span className="text-accent">Proof</span>
              </span>
              <span className="mt-1 block text-xs font-semibold tracking-wide text-muted">
                Delhi school advisories
              </span>
            </span>
          </Link>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {role === 'admin' && board && (
              <span className="hidden items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs font-bold text-muted md:inline-flex">
                <span
                  className={`status-dot h-2 w-2 rounded-full ${offline ? 'bg-rust' : 'bg-leaf'}`}
                />
                Revision {board.revision}
                {lastUpdated &&
                  ` · checked ${lastUpdated.toLocaleTimeString('en-IN', {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}`}
              </span>
            )}

            {role && (
              <span className="hidden items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-xs font-extrabold tracking-wide text-muted sm:inline-flex">
                {role === 'admin' ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
                ) : (
                  <Users className="h-3.5 w-3.5 text-navy" aria-hidden="true" />
                )}
                {account?.username && account.username.includes('@')
                  ? account.username + ' · '
                  : ''}
                {role === 'admin' ? 'Administrator' : 'Parent'}
              </span>
            )}

            {role && (
              <button
                type="button"
                onClick={() => switchRole()}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-2 text-xs font-extrabold text-muted transition-colors hover:border-accent hover:text-ink"
              >
                <Repeat2 className="h-3.5 w-3.5" aria-hidden="true" />
                {account ? 'Sign out' : 'Switch role'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
              aria-pressed={theme === 'dark'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-paper transition-transform duration-150 hover:border-accent active:scale-[0.82]"
            >
              {theme === 'dark' ? (
                <Sun className="h-4.5 w-4.5" aria-hidden="true" />
              ) : (
                <Moon className="h-4.5 w-4.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {apiMode === 'mock' && (
          <p className="border-t border-line bg-ochre-soft px-4 py-1.5 text-center text-[13px] font-bold text-ochre">
            Mock data — the API is not connected. Publications are stored in this browser only.
          </p>
        )}
        {role && offline && board && (
          <p className="flex items-center justify-center gap-2 border-t border-line bg-rust-soft px-4 py-1.5 text-center text-[13px] font-bold text-rust">
            <TriangleAlert className="h-4 w-4" aria-hidden="true" />
            Connection interrupted. Showing the last published advisory.
          </p>
        )}
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] flex-1 items-start">
        {role && (
          <aside className="sticky top-[65px] hidden min-h-[calc(100vh-65px)] w-64 shrink-0 border-r border-line bg-surface px-4 py-6 lg:block">
            <p className="px-3 text-xs font-extrabold tracking-widest text-muted">
              {role === 'admin' ? 'ADMINISTRATION' : 'FAMILY ACCOUNT'}
            </p>
            <nav aria-label="Primary" className="mt-3 space-y-1">
              {navItems.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold ${isActive ? 'bg-primary text-white' : 'text-muted hover:bg-surface-2 hover:text-ink'}`
                  }
                >
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" /> {label}
                </NavLink>
              ))}
            </nav>
            <div className="mt-8 rounded-xl bg-surface-2 p-4 text-sm">
              <p className="font-extrabold">
                {role === 'admin' ? 'Administrator workspace' : 'Family workspace'}
              </p>
              <p className="mt-1 leading-relaxed text-muted">
                {role === 'admin'
                  ? 'Review circulars before anything reaches families.'
                  : 'Only published advisories are shown here.'}
              </p>
            </div>
          </aside>
        )}
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {role && (
            <nav
              aria-label="Primary mobile"
              className="mb-6 flex gap-2 overflow-x-auto pb-1 lg:hidden"
            >
              {navItems.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    `inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold ${isActive ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-muted'}`
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                </NavLink>
              ))}
            </nav>
          )}
          <Suspense fallback={<PageFallback />}>
            <Routes>
              {informationPaths.map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={<InformationPage pathname={path} role={account?.role} />}
                />
              ))}
              <Route
                path="/"
                element={
                  role ? (
                    <Navigate to={defaultRouteForRole(role)} replace />
                  ) : (
                    <RoleGatePage onSelect={selectRole} />
                  )
                }
              />
              <Route
                element={
                  <Outlet
                    context={{
                      board,
                      previousModes,
                      loading,
                      loadError,
                      refresh,
                      applyBoard,
                      history,
                      lastUpdated,
                      role,
                      account,
                    }}
                  />
                }
              >
                <Route
                  path="/family"
                  element={
                    canAccessRoute(role, '/family') ? (
                      <FamilyPage view="overview" />
                    ) : (
                      <Navigate to={role ? defaultRouteForRole(role) : '/'} replace />
                    )
                  }
                />
                <Route
                  path="/admin"
                  element={canAccessRoute(role, '/admin') ? <AdminPage view="overview" /> : denied}
                />
                <Route
                  path="/family/children"
                  element={
                    canAccessRoute(role, '/family/children') ? (
                      <FamilyPage view="children" />
                    ) : (
                      <Navigate to={role ? defaultRouteForRole(role) : '/'} replace />
                    )
                  }
                />
                <Route
                  path="/family/sources"
                  element={
                    canAccessRoute(role, '/family/sources') ? (
                      <FamilyPage view="sources" />
                    ) : (
                      <Navigate to={role ? defaultRouteForRole(role) : '/'} replace />
                    )
                  }
                />
                <Route
                  path="/admin/review"
                  element={
                    canAccessRoute(role, '/admin/review') ? <AdminPage view="review" /> : denied
                  }
                />
                <Route
                  path="/admin/history"
                  element={
                    canAccessRoute(role, '/admin/history') ? <AdminPage view="history" /> : denied
                  }
                />
                <Route
                  path="/admin/settings"
                  element={
                    canAccessRoute(role, '/admin/settings') ? <AdminPage view="settings" /> : denied
                  }
                />
                <Route
                  path="*"
                  element={<Navigate to={role ? defaultRouteForRole(role) : '/'} replace />}
                />
              </Route>
            </Routes>
          </Suspense>
        </main>
      </div>

      <SiteFooter />
    </div>
  );
}
