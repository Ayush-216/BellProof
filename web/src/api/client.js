import axios from 'axios';
import {
  cloudAuthEnabled,
  cloudConfirm,
  cloudConfirmForgotPassword,
  cloudForgotPassword,
  cloudResendCode,
  cloudSignIn,
  cloudSignOut,
  cloudSignUp,
  getAccessToken,
  hasCloudSession,
} from './cognito.js';
import { validateBoard, validatePreview, validateHistory, isReport } from './contracts.js';
import { ApiError } from './errors.js';
import { mockApi } from './mock.js';

// One adapter, two implementations. VITE_API_MODE=mock is for isolated
// development only and is labelled in the UI; anything else talks to the
// API. In the cloud build Cognito supplies a verified access token and PDFs
// go directly to private S3. A failed live request is never silently
// replaced with mock data.
export const apiMode = import.meta.env.VITE_API_MODE === 'mock' ? 'mock' : 'http';
export const authMode = cloudAuthEnabled ? 'cognito' : 'local';

const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000,
});

if (cloudAuthEnabled && http.interceptors?.request?.use) {
  http.interceptors.request.use(async (config) => {
    const token = await getAccessToken();
    config.headers = config.headers ?? {};
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });
  http.interceptors.response.use(undefined, async (error) => {
    const config = error.config;
    if (
      error.response?.status === 401 &&
      config &&
      !config._bellproofRetry &&
      !String(config.url).endsWith('/session')
    ) {
      const token = await getAccessToken(true).catch(() => '');
      if (token) {
        config._bellproofRetry = true;
        config.headers = config.headers ?? {};
        config.headers.Authorization = `Bearer ${token}`;
        return http.request(config);
      }
    }
    throw error;
  });
}

function normalize(error) {
  if (error instanceof ApiError) return error;
  const data = error.response?.data;
  const payload = data?.error && typeof data.error === 'object' ? data.error : data;
  if (payload?.code && payload?.message) {
    return new ApiError(
      error.response.status,
      payload.code,
      payload.message,
      isReport(payload.report) && payload.report.status === 'REVIEW_REQUIRED'
        ? payload.report
        : undefined,
    );
  }
  if (error.code === 'ECONNABORTED') {
    return new ApiError(0, 'TIMEOUT', 'The BellProof API took too long to respond. Try again.');
  }
  if (error.response) {
    return new ApiError(
      error.response.status,
      error.response.status === 401 ? 'SESSION_EXPIRED' : 'REQUEST_FAILED',
      error.response.status === 401
        ? 'Session expired. Sign in again.'
        : 'The server could not complete this request.',
    );
  }
  return new ApiError(0, 'OFFLINE', 'Cannot reach the BellProof API. Check that it is running.');
}

async function call(request) {
  try {
    const response = await request;
    return response.data;
  } catch (error) {
    const failure = normalize(error);
    if (failure.code === 'SESSION_EXPIRED' || failure.code === 'UNAUTHORIZED')
      window.dispatchEvent(new window.Event('bellproof:expired'));
    throw failure;
  }
}

let binding = '';
const optionsForSession = () => ({ headers: { 'X-BellProof': '1', 'X-Session': binding } });
async function remember(request) {
  const user = await call(request);
  binding = user?.binding ?? '';
  return user;
}

async function cloudPreview({ sampleId, file }) {
  const options = { ...optionsForSession(), timeout: 45000 };
  if (!file) return call(http.post('/preview', { sampleId }, options));

  const upload = await call(
    http.post(
      '/uploads',
      { size: file.size, contentType: 'application/pdf' },
      optionsForSession(),
    ),
  );
  const uploaded = await window.fetch(upload.uploadUrl, {
    method: upload.method || 'PUT',
    headers: upload.headers || { 'Content-Type': 'application/pdf' },
    body: file,
  });
  if (!uploaded.ok) {
    throw new ApiError(uploaded.status, 'UPLOAD_FAILED', 'The PDF could not be uploaded.');
  }
  return call(http.post('/preview', { uploadId: upload.uploadId }, options));
}

const httpApi = {
  getBoard: () => call(http.get('/board', optionsForSession())),
  preview: ({ sampleId, file }) => {
    if (cloudAuthEnabled) return cloudPreview({ sampleId, file });
    const options = { ...optionsForSession(), timeout: 45000 };
    if (file) {
      const form = new FormData();
      form.append('file', file);
      return call(http.post('/preview', form, options));
    }
    return call(http.post('/preview', { sampleId }, options));
  },
  publish: ({ draftId, baseRevision }) =>
    call(http.post('/publish', { draftId, baseRevision }, optionsForSession())),
  reset: () => call(http.post('/reset', {}, optionsForSession())),
};

const implementation = apiMode === 'http' ? httpApi : mockApi;

async function cloudSession() {
  if (!(await hasCloudSession())) return null;
  try {
    return await remember(http.get('/session', optionsForSession()));
  } catch (error) {
    if (error.status === 401) return null;
    throw error;
  }
}

export const api = {
  cloud: {
    enabled: cloudAuthEnabled,
    signIn: async (email, password) => {
      await cloudSignIn(email, password);
      return cloudSession();
    },
    signUp: cloudSignUp,
    confirm: async (email, code, password) => {
      await cloudConfirm(email, code);
      if (password) await cloudSignIn(email, password);
      return cloudSession();
    },
    resendCode: cloudResendCode,
    forgotPassword: cloudForgotPassword,
    confirmForgotPassword: cloudConfirmForgotPassword,
  },
  session: () =>
    cloudAuthEnabled ? cloudSession() : remember(http.get('/session')),
  authenticate: (register, data) =>
    remember(http.post(register ? '/register' : '/login', data, optionsForSession())),
  logout: async () => {
    if (!cloudAuthEnabled) return remember(http.post('/logout', {}, optionsForSession()));
    try {
      return await remember(http.post('/logout', {}, optionsForSession()));
    } finally {
      await cloudSignOut();
      binding = '';
    }
  },
  family: () => call(http.get('/family', optionsForSession())),
  saveFamily: (version, children) =>
    call(
      http.put(
        '/family',
        { version, children: children.map(({ id, name, grade }) => ({ id, name, grade })) },
        optionsForSession(),
      ),
    ),
  async getHistory() {
    return validateHistory(await call(http.get('/history', optionsForSession())));
  },
  async getBoard(role) {
    return validateBoard(await implementation.getBoard(role));
  },
  async preview(input) {
    return validatePreview(await implementation.preview(input));
  },
  async publish(input) {
    return validateBoard(await implementation.publish(input));
  },
  async reset(role) {
    return validateBoard(await implementation.reset(role));
  },
};

export { ApiError };
