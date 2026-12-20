import { createS3Documents } from './documents/s3.js';
import { createCognitoIdentity } from './cognito.js';
import { createIntake } from './ai/intake.js';
import { createApp } from './app.js';
import { openStore } from './database/store.js';
import { openDynamoStore } from './database/dynamo.js';

export async function createRuntime(settings = process.env) {
  const env = settings.ALLOW_EXTERNAL_EXTRACTION === 'true' ? settings : { AI_MODE: 'reviewed' };
  const auth = settings.AUTH_MODE ?? 'local';
  const source = settings.STORE_MODE ?? 'sqlite';
  const pdfMode = settings.PDF_MODE ?? 'local';
  if (!['local', 'cognito'].includes(auth)) throw new Error('Unsupported AUTH_MODE.');
  if (!['sqlite', 'dynamodb'].includes(source)) throw new Error('Unsupported STORE_MODE.');
  if (!['local', 's3'].includes(pdfMode)) throw new Error('Unsupported PDF_MODE.');
  if (auth !== 'cognito' && (source === 'dynamodb' || pdfMode === 's3')) {
    throw new Error('Cloud storage requires Cognito authentication.');
  }
  const identity =
    auth === 'cognito'
      ? createCognitoIdentity({
          userPoolId: settings.COGNITO_USER_POOL_ID,
          clientId: settings.COGNITO_CLIENT_ID,
        })
      : undefined;
  const documents =
    pdfMode === 's3' ? createS3Documents({ bucket: settings.S3_DOCUMENT_BUCKET }) : undefined;
  let store;
  function close() {
    try {
      documents?.close();
    } finally {
      store?.close();
    }
  }
  try {
    store =
      source === 'dynamodb'
        ? await openDynamoStore({ tableName: settings.DYNAMODB_TABLE })
        : openStore(settings.DATABASE_PATH);
    const app = createApp({
      store,
      documents,
      ingest: createIntake({ env, documents }),
      identity,
      source,
    });
    return { app, close };
  } catch (error) {
    close();
    throw error;
  }
}
