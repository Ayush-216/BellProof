import { createAdminRoutes } from '../admin.js';
import { createIntake } from '../ai/intake.js';
import { createApp } from '../app.js';
import {
  cloudIdentity,
  createAccessTokenVerifier,
  createGlobalSignOut,
} from './auth.js';
import { createDynamoStore } from './dynamo.js';
import { createCloudUploads } from './uploads.js';
import { getCurrentInvoke } from '@vendia/serverless-express';

export function cloudLogger(entry) {
  // Deliberately structured and allow-listed by callers: no headers, tokens,
  // presigned URLs, student names, or request bodies are logged.
  console.log(JSON.stringify(entry));
}

export function createCloudApp({ env = process.env, store, uploads, verifyToken } = {}) {
  const tableName = env.TABLE_NAME;
  const bucket = env.PDF_BUCKET;
  const userPoolId = env.COGNITO_USER_POOL_ID;
  const clientId = env.COGNITO_CLIENT_ID;
  const allowedOrigin = env.ALLOWED_ORIGIN;
  if (!tableName || !bucket || !userPoolId || !clientId || !allowedOrigin) {
    throw new Error(
      'TABLE_NAME, PDF_BUCKET, COGNITO_USER_POOL_ID, COGNITO_CLIENT_ID and ALLOWED_ORIGIN are required.',
    );
  }

  const dynamoStore = store ?? createDynamoStore({ tableName });
  const cloudUploads = uploads ?? createCloudUploads({ store: dynamoStore, bucket });
  const verifier = verifyToken ?? createAccessTokenVerifier({ userPoolId, clientId });
  const extractionEnv =
    env.ALLOW_EXTERNAL_EXTRACTION === 'true' ? env : { AI_MODE: 'reviewed' };
  const ingest = createIntake({ env: extractionEnv });

  return createApp({
    store: dynamoStore,
    ingest,
    identity: cloudIdentity({
      store: dynamoStore,
      verifyToken: verifier,
      globalSignOut: createGlobalSignOut(),
    }),
    adminRoutes: createAdminRoutes({
      store: dynamoStore,
      ingest,
      cloudUploads,
    }),
    source: 'dynamodb',
    allowedOrigin,
    logger: cloudLogger,
    eventProvider: () => getCurrentInvoke().event,
  });
}
