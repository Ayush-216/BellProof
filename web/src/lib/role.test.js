import { describe, expect, it } from 'vitest';
import {
  canAccessRoute,
  clearDemoRole,
  defaultRouteForRole,
  readDemoRole,
  saveDemoRole,
} from './role.js';

describe('demo role gate helpers', () => {
  it('stores only known roles per tab', () => {
    sessionStorage.clear();
    expect(readDemoRole()).toBeNull();
    saveDemoRole('parent');
    expect(readDemoRole()).toBe('parent');
    clearDemoRole();
    expect(readDemoRole()).toBeNull();
    sessionStorage.setItem('bellproof:demo-role', 'superuser');
    expect(readDemoRole()).toBeNull();
  });

  it('keeps each role on its own dashboard', () => {
    expect(canAccessRoute('parent', '/family')).toBe(true);
    expect(canAccessRoute('parent', '/admin')).toBe(false);
    expect(canAccessRoute('admin', '/family')).toBe(false);
    expect(canAccessRoute('admin', '/admin')).toBe(true);
    expect(canAccessRoute(null, '/family')).toBe(false);
    expect(defaultRouteForRole('parent')).toBe('/family');
    expect(defaultRouteForRole('admin')).toBe('/admin');
  });
});
