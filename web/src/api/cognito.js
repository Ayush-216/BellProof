import { UserManager, WebStorageStateStore } from 'oidc-client-ts';

export const cognitoEnabled = import.meta.env.VITE_AUTH_MODE === 'cognito';
let manager;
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

export function readCognitoUser() {
  if (window.location.pathname === '/auth/callback') {
    callback ??= client()
      .signinRedirectCallback()
      .finally(() => {
        window.history.replaceState(null, '', '/');
      });
    return callback;
  }
  return client().getUser();
}
export function startCognitoLogin({ register = false } = {}) {
  const auth = register ? createClient('/signup') : client();
  return auth.signinRedirect();
}
export async function cognitoAccessToken() {
  const user = await client().getUser();
  return user && !user.expired ? user.access_token : null;
}
export async function endCognitoSession() {
  const auth = client();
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
