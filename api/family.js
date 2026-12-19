import express from 'express';
import { z } from 'zod';

const schema = z.strictObject({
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

export function createFamilyRoutes(profiles, resolveOwner) {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const user = res.locals.user;
    if (user?.role !== 'parent') {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Parent account required.' });
    }
    const owner = resolveOwner(user);
    if (!owner) return res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Sign in again.' });
    res.locals.familyOwner = owner;
    next();
  });
  router.get('/', async (_req, res) => res.json(await profiles.read(res.locals.familyOwner)));
  router.put('/', express.json({ limit: '8kb', inflate: false }), async (req, res) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ code: 'INVALID_PROFILE', message: 'Enter a name and grade for each child.' });
    const saved = await profiles.write(res.locals.familyOwner, parsed.data);
    if (!saved)
      return res
        .status(409)
        .json({
          code: 'CONFLICT',
          message: 'Another tab saved changes. Reload before editing again.',
        });
    res.json(saved);
  });
  return router;
}
