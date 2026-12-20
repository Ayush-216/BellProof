import { randomUUID } from 'node:crypto';
import { createIntake } from './ai/intake.js';
import { accountRoutes } from './auth.js';
import express from 'express';
import { createAdminRoutes, apiError } from './admin.js';
import helmet from 'helmet';
import { authorize } from './middleware/authorize.js';

function unavailable(req, res) {
  res.status(501).json({ code: 'NOT_IMPLEMENTED', message: 'This operation is not enabled yet.' });
}

export function createApp({
  store,
  ingest = createIntake({ env: {} }),
  identity,
  readBoard = store?.readBoard,
  source = 'sqlite',
  adminRoutes = store ? createAdminRoutes({ store, ingest }) : {},
  allowedOrigin,
  logger,
  eventProvider,
}) {
  const app = express();
  app.use(helmet());
  app.disable('etag');
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const started = Date.now();
    const event = eventProvider?.();
    if (event) req.apiGateway = { event };
    const gatewayRequestId = event?.requestContext?.requestId;
    res.locals.requestId = gatewayRequestId || randomUUID();
    res.locals.logger = logger;
    res.set('X-Request-Id', res.locals.requestId);

    if (allowedOrigin) {
      res.set('Vary', 'Origin');
      if (req.get('origin') === allowedOrigin) {
        res.set('Access-Control-Allow-Origin', allowedOrigin);
        res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
        res.set(
          'Access-Control-Allow-Headers',
          'Authorization,Content-Type,X-BellProof,X-Session',
        );
        res.set('Access-Control-Expose-Headers', 'X-Request-Id,X-Board-Source');
        res.set('Access-Control-Max-Age', '600');
      }
      if (req.method === 'OPTIONS') return res.status(204).end();
    }

    if (logger) {
      res.on('finish', () => {
        logger({
          event: 'http_request',
          requestId: res.locals.requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started,
          role: res.locals.user?.role ?? 'anonymous',
        });
      });
    }
    return next();
  });

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', identity ?? accountRoutes(store.accounts));
  app.get('/api/history', authorize('history'), adminRoutes.history ?? unavailable);

  app.get('/api/board', authorize('read'), async (req, res) => {
    const board = await readBoard();
    res.set('X-Board-Source', source);
    res.json(board);
  });

  if (adminRoutes.uploads) {
    app.post('/api/uploads', authorize('upload'), adminRoutes.uploads);
  }

  for (const action of ['preview', 'publish', 'reset']) {
    app.post(`/api/${action}`, authorize(action), adminRoutes[action] ?? unavailable);
  }

  app.use((req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Unknown API route.' });
  });

  app.use(apiError);

  return app;
}
