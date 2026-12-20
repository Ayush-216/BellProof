import express from 'express';
import { z } from 'zod';

const login = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,40}$/),
  password: z.string().min(12).max(128),
});
const signup = login.extend({
  invite: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export const profiles = z.strictObject({
  version: z.number().int().nonnegative(),
  children: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(100),
        name: z.string().trim().min(1).max(24),
        grade: z.number().int().min(1).max(12),
      }),
    )
    .min(1)
    .max(4)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
});
const json = express.json({ limit: '8kb' });
const cookie = 'bellproof_session';
const options = { httpOnly: true, sameSite: 'strict', path: '/api' };
const fail = (res, status, code, message) => res.status(status).json({ code, message });

export function accountRoutes(accounts) {
  const router = express.Router();
  let attempts = [];
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Require a custom header on writes. Cross-origin forms cannot set it.
    if (req.method !== 'GET' && req.get('X-BellProof') !== '1')
      return fail(res, 403, 'FORBIDDEN', 'Invalid request.');
    res.locals.token =
      req.get('cookie')?.match(/(?:^|;\s*)bellproof_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? '';
    next();
  });
  for (const action of ['login', 'register']) {
    router.post('/' + action, json, async (req, res) => {
      const registering = action === 'register';
      const input = (registering ? signup : login).safeParse(req.body);
      if (!input.success)
        return fail(
          res,
          400,
          'INVALID_INPUT',
          'Check your username, password and any invitation code.',
        );
      attempts = attempts.filter((time) => time > Date.now() - 60000);
      if (attempts.length >= 12)
        return fail(res, 429, 'RATE_LIMIT', 'Please wait a minute before trying again.');
      attempts.push(Date.now());
      const token = await accounts.authenticate(input.data, registering, res.locals.token);
      if (!token)
        return fail(
          res,
          401,
          'INVALID_LOGIN',
          registering ? 'Username taken or invitation invalid.' : 'Incorrect username or password.',
        );
      res.cookie(cookie, token, options).json(accounts.session(token));
    });
  }
  router.use((req, res, next) => {
    const user = accounts.session(res.locals.token);
    if (req.path === '/session' && req.method === 'GET') return res.json(user ?? null);
    // Bind requests to the session loaded by this tab, even after another tab signs in.
    if (!user || user.binding !== req.get('X-Session'))
      return fail(res, 401, 'SESSION_EXPIRED', 'Sign in again.');
    res.locals.user = user;
    next();
  });
  router.post('/logout', (req, res) => {
    accounts.logout(res.locals.token);
    res.clearCookie(cookie, options).json({ ok: true });
  });
  router.use('/family', (req, res, next) =>
    res.locals.user.role === 'parent'
      ? next()
      : fail(res, 403, 'FORBIDDEN', 'Parent account required.'),
  );
  router.get('/family', async (req, res) => res.json(await accounts.family(res.locals.user.username)));
  router.put('/family', json, async (req, res) => {
    const data = profiles.safeParse(req.body);
    if (!data.success)
      return fail(res, 400, 'INVALID_PROFILE', 'Enter a name and grade for each child.');
    if (!(await accounts.save(res.locals.user.username, data.data)))
      return fail(res, 409, 'CONFLICT', 'Another tab saved changes. Reload before editing again.');
    res.json(await accounts.family(res.locals.user.username));
  });
  return router;
}
