import { createAccessTokenVerifier, createAuthorizer } from './cloud/auth.js';

let cachedAuthorizer;
export async function handler(event) {
  cachedAuthorizer ??= createAuthorizer({
    verifyToken: createAccessTokenVerifier({
      userPoolId: process.env.COGNITO_USER_POOL_ID,
      clientId: process.env.COGNITO_CLIENT_ID,
    }),
  });
  return cachedAuthorizer(event);
}
