import { cognitoAccessToken, cognitoEnabled } from './cognito.js';
import axios from 'axios';
import { validateBoard, validatePreview, validateHistory, isReport } from './contracts.js';
import { ApiError } from './errors.js';
import { mockApi } from './mock.js';

// One adapter, two implementations. VITE_API_MODE=mock is for isolated
// development only and is labelled in the UI; anything else talks to the
// API through the Vite proxy. A failed live request is never silently
// replaced with mock data. Both implementations pass through the same
// response validation, so the UI can trust the frozen contract shape.
export const apiMode = import.meta.env.VITE_API_MODE === 'mock' ? 'mock' : 'http';

const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000,
});

if (cognitoEnabled) {
  http.interceptors.request.use(async (request) => {
    const token = await cognitoAccessToken();
    if (!token) throw new ApiError(401, 'SESSION_EXPIRED', 'Sign in again.');
    request.headers.set('Authorization', 'Bearer ' + token);
    return request;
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
      'REQUEST_FAILED',
      'The server could not complete this request.',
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
    if (failure.code === 'SESSION_EXPIRED')
      window.dispatchEvent(new window.Event('bellproof:expired'));
    throw failure;
  }
}

let binding = '';
const optionsForSession = () =>
  cognitoEnabled ? {} : { headers: { 'X-BellProof': '1', 'X-Session': binding } };
async function remember(request) {
  const user = await call(request);
  binding = user?.binding ?? '';
  return user;
}

const httpApi = {
  getBoard: () => call(http.get('/board', optionsForSession())),
  preview: ({ sampleId, file }) => {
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

export const api = {
  session: () => remember(http.get('/session')),
  authenticate: (register, data) =>
    remember(http.post(register ? '/register' : '/login', data, optionsForSession())),
  logout: () => remember(http.post('/logout', {}, optionsForSession())),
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
