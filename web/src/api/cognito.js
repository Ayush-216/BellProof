import { CognitoAuth } from 'amazon-cognito-identity-js';

const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID;
const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;

export const cloudAuthEnabled = Boolean(userPoolId && clientId);

const auth = cloudAuthEnabled ? new CognitoAuth({ userPoolId, clientId }) : null;
const normalizeEmail = (email) => email.trim().toLowerCase();

export async function getAccessToken(forceRefresh = false) {
  if (!auth) return '';
  const session = await auth.fetchAuthSession({ forceRefresh }).catch(() => null);
  return session?.tokens?.accessToken?.toString() ?? '';
}

export async function hasCloudSession() {
  return Boolean(await getAccessToken());
}

export async function cloudSignIn(email, password) {
  const result = await auth.signIn({ username: normalizeEmail(email), password });
  if (result.isSignedIn) return result;
  const error = new Error(
    result.nextStep?.signInStep === 'CONFIRM_SIGN_UP'
      ? 'Confirm your email before signing in.'
      : 'This account needs another sign-in step that BellProof does not use.',
  );
  error.code =
    result.nextStep?.signInStep === 'CONFIRM_SIGN_UP'
      ? 'UserNotConfirmedException'
      : result.nextStep?.signInStep;
  throw error;
}

export function cloudSignUp(email, password) {
  const normalized = normalizeEmail(email);
  return auth.signUp({
    username: normalized,
    password,
    options: { userAttributes: { email: normalized } },
  });
}

export function cloudConfirm(email, code) {
  return auth.confirmSignUp({
    username: normalizeEmail(email),
    confirmationCode: code.trim(),
  });
}

export function cloudResendCode(email) {
  return auth.resendSignUpCode({ username: normalizeEmail(email) });
}

export function cloudForgotPassword(email) {
  return auth.resetPassword({ username: normalizeEmail(email) });
}

export function cloudConfirmForgotPassword(email, code, password) {
  return auth.confirmResetPassword({
    username: normalizeEmail(email),
    confirmationCode: code.trim(),
    newPassword: password,
  });
}

export async function cloudSignOut() {
  await auth?.signOut({ global: true }).catch(() => auth?.signOut());
}
