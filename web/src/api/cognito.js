import { CognitoAuth } from 'amazon-cognito-identity-js';
import { UserManager, WebStorageStateStore } from 'oidc-client-ts';

export const cognitoEnabled = import.meta.env.VITE_AUTH_MODE === 'cognito';
let manager;
let nativeClient;
let callback;
const returnUrl = () => new window.URL('/', window.location.origin).href;
const callbackUrl = () => new window.URL('/auth/callback', window.location.origin).href;

function createClient(authPath) {
  const issuer = import.meta.env.VITE_COGNITO_ISSUER;
  const domain = import.meta.env.VITE_COGNITO_DOMAIN;
  const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
  if (!issuer || !domain || !clientId) throw new Error('Cognito sign-in is missing configuration.');
  return new UserManager({
    authority: issuer,
    client_id: clientId,
    redirect_uri: callbackUrl(),
    response_type: 'code',
    scope: 'openid email',
    automaticSilentRenew: true,
    loadUserInfo: false,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
    metadata: {
      issuer,
      authorization_endpoint: new window.URL(authPath, domain).href,
      token_endpoint: new window.URL('/oauth2/token', domain).href,
      revocation_endpoint: new window.URL('/oauth2/revoke', domain).href,
      jwks_uri: issuer.replace(/\/$/, '') + '/.well-known/jwks.json',
    },
  });
}

function client() {
  return (manager ??= createClient('/oauth2/authorize'));
}

function passwordClient() {
  if (nativeClient) return nativeClient;
  const issuer = import.meta.env.VITE_COGNITO_ISSUER;
  const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
  if (!issuer || !clientId) throw new Error('Cognito sign-in is missing configuration.');
  const userPoolId = new window.URL(issuer).pathname.split('/').filter(Boolean).at(-1);
  const storage = {
    getItem: async (key) => window.sessionStorage.getItem(key),
    setItem: async (key, value) => window.sessionStorage.setItem(key, value),
    removeItem: async (key) => window.sessionStorage.removeItem(key),
  };
  nativeClient = new CognitoAuth({ userPoolId, clientId, tokenStorage: storage }, storage, false);
  return nativeClient;
}

async function passwordSession() {
  const session = await passwordClient()
    .fetchAuthSession()
    .catch(() => null);
  return session?.tokens?.accessToken?.toString() ?? null;
}

export async function signInWithPassword(email, password) {
  const result = await passwordClient().signIn({
    username: email.trim().toLowerCase(),
    password,
    options: { authFlowType: 'USER_SRP_AUTH' },
  });
  if (!result.isSignedIn) {
    throw new Error('This account needs another verification step. Use AWS sign-in to continue.');
  }
}

export function registerParent(email, password) {
  const username = email.trim().toLowerCase();
  return passwordClient().signUp({
    username,
    password,
    options: { userAttributes: { email: username } },
  });
}

export function confirmParentRegistration(email, code) {
  return passwordClient().confirmSignUp({
    username: email.trim().toLowerCase(),
    confirmationCode: code.trim(),
  });
}

export function resendRegistrationCode(email) {
  return passwordClient().resendSignUpCode({ username: email.trim().toLowerCase() });
}

export async function readCognitoUser() {
  if (window.location.pathname === '/auth/callback') {
    callback ??= client()
      .signinRedirectCallback()
      .finally(() => {
        window.history.replaceState(null, '', '/');
      });
    return callback;
  }
  if (await passwordSession()) return { expired: false };
  return client().getUser();
}
export function startCognitoLogin({ register = false, recover = false } = {}) {
  const auth = register
    ? createClient('/signup')
    : recover
      ? createClient('/forgotPassword')
      : client();
  return auth.signinRedirect();
}
export async function cognitoAccessToken() {
  const token = await passwordSession();
  if (token) return token;
  const user = await client().getUser();
  return user && !user.expired ? user.access_token : null;
}
export async function endCognitoSession() {
  const auth = client();
  await passwordClient()
    .signOut()
    .catch(() => {});
  try {
    await auth.revokeTokens(['refresh_token']);
  } catch {
    /* Still clear local state and end the hosted session. */
  }
  await auth.removeUser();
  const logout = new window.URL('/logout', import.meta.env.VITE_COGNITO_DOMAIN);
  logout.searchParams.set('client_id', import.meta.env.VITE_COGNITO_CLIENT_ID);
  logout.searchParams.set('logout_uri', returnUrl());
  window.location.assign(logout.href);
}
