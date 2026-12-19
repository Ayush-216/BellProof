import { createIntake } from './ai/intake.js';
import { accountRoutes } from './auth.js';
import { createFamilyRoutes } from './family.js';
import express from 'express';
import { createAdminRoutes, apiError } from './admin.js';
import helmet from 'helmet';
import { authorize } from './middleware/authorize.js';

function unavailable(req, res) {
  res.status(501).json({ code: 'NOT_IMPLEMENTED', message: 'This operation is not enabled yet.' });
}

export function createApp({
  store,
  documents,
  ingest = createIntake({ env: {}, readSample: documents?.readSample }),
  identity,
  readBoard = store?.readBoard,
  source = 'sqlite',
  profiles = store?.profiles,
  adminRoutes = store ? createAdminRoutes({ store, ingest, documents }) : {},
}) {
  const app = express();
  app.use(helmet());
  app.disable('etag');

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', identity ?? accountRoutes(store.accounts));
  if (identity && profiles)
    app.use(
      '/api/family',
      createFamilyRoutes(profiles, (user) => user.subject),
    );
  if (documents) {
    app.post('/api/uploads', authorize('preview'), adminRoutes.grantUpload ?? unavailable);
    app.get('/api/sources/:sampleId', authorize('read'), async (req, res) => {
      res.json(await documents.sourceLink(req.params.sampleId));
    });
  }
  app.get('/api/history', authorize('history'), adminRoutes.history ?? unavailable);

  app.get('/api/board', authorize('read'), async (req, res) => {
    const board = await readBoard();
    res.set('X-Board-Source', source);
    res.json(board);
  });

  for (const action of ['preview', 'publish', 'reset']) {
    app.post(`/api/${action}`, authorize(action), adminRoutes[action] ?? unavailable);
  }

  app.use((req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Unknown API route.' });
  });

  app.use(apiError);

  return app;
}
