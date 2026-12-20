// Demo role selection is deliberately per-tab (sessionStorage): a parent
// tab, an admin tab, and a second admin tab can run side by side for the
// stale-publish check. This is a role gate for the demo, not identity
// proof — production must derive the role from an authenticated session
// on Ayush's API and authorize it there (Cedar), never from the browser.
export const DEMO_ROLE_KEY = 'bellproof:demo-role';

export function readDemoRole(storage = globalThis.sessionStorage) {
  try {
    const role = storage?.getItem(DEMO_ROLE_KEY);
    return role === 'parent' || role === 'admin' ? role : null;
  } catch {
    return null;
  }
}

export function saveDemoRole(role, storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(DEMO_ROLE_KEY, role);
  } catch {
    // The in-memory role still applies for this page load.
  }
}

export function clearDemoRole(storage = globalThis.sessionStorage) {
  try {
    storage?.removeItem(DEMO_ROLE_KEY);
  } catch {
    // Nothing else to clear.
  }
}

export function defaultRouteForRole(role) {
  return role === 'admin' ? '/admin' : '/family';
}

export function canAccessRoute(role, pathname) {
  if (role !== 'parent' && role !== 'admin') return false;
  const base = defaultRouteForRole(role);
  return pathname === base || pathname.startsWith(base + '/');
}
