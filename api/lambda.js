import serverlessExpress from '@vendia/serverless-express';
import { createCloudApp } from './cloud/app.js';

export function createHandler(app = createCloudApp()) {
  return serverlessExpress({ app });
}

let cachedHandler;
export async function handler(event, context) {
  cachedHandler ??= createHandler();
  return cachedHandler(event, context);
}
