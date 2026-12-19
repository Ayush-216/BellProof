import { createS3Documents } from './documents/s3.js';
import { createCognitoIdentity } from './cognito.js';
import 'dotenv/config';
import { createIntake } from './ai/intake.js';
import { createApp } from './app.js';
import { openStore } from './database/store.js';
import { openDynamoStore } from './database/dynamo.js';

const port = Number(process.env.PORT ?? 4188);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 through 65535.');
}

// Require explicit consent before sending even approved PDF text to a provider.
const env =
  process.env.ALLOW_EXTERNAL_EXTRACTION === 'true' ? process.env : { AI_MODE: 'reviewed' };
const mode = process.env.AUTH_MODE ?? 'local';
if (!['local', 'cognito'].includes(mode)) throw new Error('Unsupported AUTH_MODE.');
const identity =
  mode === 'cognito'
    ? createCognitoIdentity({
        userPoolId: process.env.COGNITO_USER_POOL_ID,
        clientId: process.env.COGNITO_CLIENT_ID,
      })
    : undefined;
const source = process.env.STORE_MODE ?? 'sqlite';
if (!['sqlite', 'dynamodb'].includes(source)) throw new Error('Unsupported STORE_MODE.');
if (source === 'dynamodb' && !identity)
  throw new Error('DynamoDB requires Cognito authentication.');
const store =
  source === 'dynamodb'
    ? await openDynamoStore({ tableName: process.env.DYNAMODB_TABLE })
    : openStore(process.env.DATABASE_PATH);
const pdfMode = process.env.PDF_MODE ?? 'local';
if (!['local', 's3'].includes(pdfMode)) throw new Error('Unsupported PDF_MODE.');
if (pdfMode === 's3' && !identity) throw new Error('S3 documents require Cognito authentication.');
const documents =
  pdfMode === 's3' ? createS3Documents({ bucket: process.env.S3_DOCUMENT_BUCKET }) : undefined;
const app = createApp({
  store,
  documents,
  ingest: createIntake({ env, readSample: documents?.readSample }),
  identity,
  source,
});

const server = app.listen(port, '127.0.0.1', () => {
  console.log(`BellProof historical board: http://127.0.0.1:${port}/api/board`);
});

server.once('close', () => {
  documents?.close();
  store.close();
});
process.once('SIGINT', () => server.close());
process.once('SIGTERM', () => server.close());
