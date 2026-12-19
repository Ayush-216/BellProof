import express from 'express';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { SimpleJwksCache } from 'aws-jwt-verify/jwk';

// Roles come exclusively from a Cognito access token for this user pool and app client.
export function createCognitoIdentity({ userPoolId, clientId, verifier }) {
  if (!userPoolId || !clientId) throw new Error('Set COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID.');
  const tokens =
    verifier ??
    CognitoJwtVerifier.create(
      { userPoolId, clientId, tokenUse: 'access' },
      {
        jwksCache: new SimpleJwksCache({
          fetcher: {
            async fetch(uri) {
              const response = await globalThis.fetch(uri, {
                signal: AbortSignal.timeout(8000),
                redirect: 'error',
              });
              if (!response.ok) throw new Error('Could not load Cognito public signing keys.');
              return response.arrayBuffer();
            },
          },
        }),
      },
    );
  const router = express.Router();
  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const bearer = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(
      req.get('Authorization') ?? '',
    );
    let claims;
    if (bearer) {
      try {
        claims = await tokens.verify(bearer[1]);
      } catch {
        /* Fail closed. */
      }
    }
    if (typeof claims?.sub !== 'string' || !claims.sub) {
      return res.status(401).json({ code: 'SESSION_EXPIRED', message: 'Sign in again.' });
    }
    const groups = claims['cognito:groups'];
    const role = Array.isArray(groups) && groups.includes('BellProofAdmins') ? 'admin' : 'parent';
    const user = { subject: claims.sub, username: claims.username ?? claims.sub, role };
    res.locals.user = user;
    if (req.method === 'GET' && req.path === '/session') {
      return res.json({ binding: user.subject, username: user.username, role });
    }
    next();
  });
  return router;
}
