// Inject an identity for isolated route tests only.
import { createApp as build } from './app.js';
export function createApp(options) {
  return build({
    ...options,
    identity(req, res, next) {
      const role = req.get('X-Demo-Role');
      res.locals.user = { role, username: role };
      next();
    },
  });
}
