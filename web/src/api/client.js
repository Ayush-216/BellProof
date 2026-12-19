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
    throw normalize(error);
  }
}

const roleHeader = (role) => ({ headers: { 'X-Demo-Role': role } });

const httpApi = {
  getBoard: (role) => call(http.get('/board', roleHeader(role))),
  preview: ({ sampleId, file, role }) => {
    const options = { ...roleHeader(role), timeout: 45000 };
    if (file) {
      const form = new FormData();
      form.append('file', file);
      return call(http.post('/preview', form, options));
    }
    return call(http.post('/preview', { sampleId }, options));
  },
  publish: ({ draftId, baseRevision, role }) =>
    call(http.post('/publish', { draftId, baseRevision }, roleHeader(role))),
  reset: (role) => call(http.post('/reset', {}, roleHeader(role))),
};

const implementation = apiMode === 'http' ? httpApi : mockApi;

export const api = {
  async getHistory() {
    return validateHistory(await call(http.get('/history', roleHeader('admin'))));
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
