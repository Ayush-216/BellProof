import {
  AdminAddUserToGroupCommand,
  CognitoIdentityProviderClient,
  GlobalSignOutCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import express from 'express';
import { profiles } from '../auth.js';
import { authorize } from '../middleware/authorize.js';

const json = express.json({ limit: '8kb', inflate: false });
const fail = (res, status, code, message) => res.status(status).json({ code, message });

export function roleFromClaims(claims = {}) {
  const groups = claims['cognito:groups'];
  return Array.isArray(groups) && groups.includes('admin') ? 'admin' : 'parent';
}

export function userFromClaims(claims) {
  if (!claims?.sub) throw new Error('Verified token has no subject.');
  const email = typeof claims.email === 'string' ? claims.email : '';
  const username = typeof claims.username === 'string' ? claims.username : email || claims.sub;
  return {
    sub: claims.sub,
    username,
    email,
    role: roleFromClaims(claims),
    binding: claims.sub,
  };
}

export function createAccessTokenVerifier({ userPoolId, clientId }) {
  if (!userPoolId || !clientId) throw new Error('Cognito user pool and client IDs are required.');
  const verifier = CognitoJwtVerifier.create({
    userPoolId,
    clientId,
    tokenUse: 'access',
  });
  return (token) => verifier.verify(token);
}

function bearerToken(req) {
  const header = req.get?.('authorization') ?? req.headers?.authorization ?? '';
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header);
  return match?.[1] ?? '';
}

function authorizerUser(req) {
  const context = req.apiGateway?.event?.requestContext?.authorizer?.lambda;
  if (!context?.sub || !['parent', 'admin'].includes(context.role)) return null;
  return {
    sub: context.sub,
    username: context.username || context.email || context.sub,
    email: context.email || '',
    role: context.role,
    binding: context.sub,
  };
}

// API Gateway's Lambda authorizer is the first gate. This middleware is the
// application boundary: it either consumes that verified context or, when the
// Express app is exercised directly in tests, verifies the access token itself.
// Client-supplied role/user fields are never read.
export function cloudIdentity({ store, verifyToken, globalSignOut }) {
  const router = express.Router();

  router.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && req.get('X-BellProof') !== '1') {
      return fail(res, 403, 'FORBIDDEN', 'Invalid request.');
    }

    const fromGateway = authorizerUser(req);
    if (fromGateway) {
      res.locals.user = fromGateway;
      res.locals.accessToken = bearerToken(req);
      return next();
    }

    const token = bearerToken(req);
    if (!token || !verifyToken) {
      return fail(res, 401, 'UNAUTHORIZED', 'Sign in again.');
    }
    try {
      const claims = await verifyToken(token);
      res.locals.user = userFromClaims(claims);
      res.locals.accessToken = token;
      return next();
    } catch (error) {
      const expired = /expired/i.test(String(error?.message ?? error));
      return fail(
        res,
        401,
        expired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
        expired ? 'Session expired. Sign in again.' : 'Sign in again.',
      );
    }
  });

  router.get('/session', (req, res) => {
    const { username, email, role, binding } = res.locals.user;
    res.json({ username, email, role, binding });
  });

  router.post('/logout', async (req, res, next) => {
    try {
      if (globalSignOut && res.locals.accessToken) {
        await globalSignOut(res.locals.accessToken);
      }
      res.json({ ok: true });
    } catch (error) {
      // An already-expired token is signed out for practical purposes. Other
      // failures are surfaced so the UI does not claim revocation succeeded.
      if (/expired|invalid/i.test(String(error?.message ?? error))) {
        return res.json({ ok: true });
      }
      return next(error);
    }
  });

  router.get('/family', authorize('family'), async (req, res, next) => {
    try {
      res.json(await store.family(res.locals.user.sub));
    } catch (error) {
      next(error);
    }
  });

  router.put('/family', authorize('family'), json, async (req, res, next) => {
    const data = profiles.safeParse(req.body);
    if (!data.success) {
      return fail(res, 400, 'INVALID_PROFILE', 'Enter a name and grade for each child.');
    }
    try {
      const saved = await store.saveFamily(res.locals.user.sub, data.data);
      if (!saved) {
        return fail(
          res,
          409,
          'CONFLICT',
          'Another tab saved changes. Reload before editing again.',
        );
      }
      return res.json(await store.family(res.locals.user.sub));
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

export function createAuthorizer({ verifyToken }) {
  return async function authorizer(event) {
    const headers = event.headers ?? {};
    const authorization =
      headers.authorization ?? headers.Authorization ?? event.identitySource?.[0] ?? '';
    const token = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization)?.[1] ?? '';
    if (!token) return { isAuthorized: false, context: {} };
    try {
      const user = userFromClaims(await verifyToken(token));
      return {
        isAuthorized: true,
        context: {
          sub: user.sub,
          username: user.username,
          email: user.email,
          role: user.role,
        },
      };
    } catch {
      return { isAuthorized: false, context: {} };
    }
  };
}

export function createPostConfirmation({ client = new CognitoIdentityProviderClient({}) } = {}) {
  return async function postConfirmation(event) {
    if (event.triggerSource === 'PostConfirmation_ConfirmSignUp') {
      await client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: event.userPoolId,
          Username: event.userName,
          GroupName: 'parent',
        }),
      );
    }
    return event;
  };
}

export function createGlobalSignOut({
  client = new CognitoIdentityProviderClient({}),
} = {}) {
  return (accessToken) => client.send(new GlobalSignOutCommand({ AccessToken: accessToken }));
}
