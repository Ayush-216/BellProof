import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { api, apiMode } from './client.js';
import { ServerHistory, Verification } from '../components/AdminRecords.jsx';
import { MOCK_PREVIEWS } from './mockData.js';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_MODE', undefined);
});
const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('axios', () => ({ default: { create: () => http } }));
const report = {
  version: 1,
  status: 'VERIFIED_FOR_REVIEW',
  circularId: '1056',
  date: '2025-12-15',
  header: { supplied: true },
  checks: { intake: 'pass' },
  findings: [],
  evidence: [{ page: 1, grades: [1], quote: 'Extracted passage' }],
};
const preview = {
  ...MOCK_PREVIEWS['1056'],
  document: { ...MOCK_PREVIEWS['1056'].document, method: 'gemini' },
  report,
};

it('previews samples and multipart uploads with the extended timeout and displays source evidence', async () => {
  expect(apiMode).toBe('http');
  http.post.mockResolvedValue({ data: preview });
  const options = { headers: { 'X-BellProof': '1', 'X-Session': '' }, timeout: 45000 };
  const draft = await api.preview({ sampleId: '1056', role: 'admin' });
  expect(http.post).toHaveBeenCalledWith('/preview', { sampleId: '1056' }, options);
  await api.preview({ file: new File(['pdf'], 'a.pdf'), role: 'admin' });
  expect(http.post).toHaveBeenCalledWith('/preview', expect.any(FormData), options);
  render(<Verification report={draft.report} />);
  await userEvent.click(screen.getByText(/verified for review/i));
  expect(screen.getByText('Extracted passage')).toBeVisible();
  expect(screen.getByText(/verified separately/)).toBeVisible();
});
it('rejects a mismatched report and preserves 422 findings', async () => {
  http.post.mockResolvedValueOnce({
    data: { ...preview, report: { ...report, circularId: '1071' } },
  });
  const request = () => api.preview({ sampleId: '1056', role: 'admin' });
  await expect(request()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  const blocked = {
    ...report,
    status: 'REVIEW_REQUIRED',
    findings: [{ grade: 1, message: 'Wrong reference' }],
  };
  http.post.mockRejectedValueOnce({
    response: {
      status: 422,
      data: { code: 'REVIEW_REQUIRED', message: 'Review', report: blocked },
    },
  });
  await expect(request()).rejects.toMatchObject({ status: 422, report: blocked });
  render(<Verification report={blocked} />);
  expect(screen.getByText(/Grade 1 - Wrong reference/)).toBeVisible();
});
it('retries malformed history and lists newest revisions first', async () => {
  const seed = {
    action: 'seed',
    revision: 1,
    circularId: '1054',
    createdAt: '2025-12-13 01:00:00',
  };
  http.get
    .mockResolvedValueOnce({ data: [{}] })
    .mockResolvedValueOnce({ data: [seed, { ...seed, revision: 2, action: 'reset' }] });
  render(<ServerHistory />);
  await userEvent.click(await screen.findByRole('button', { name: 'Retry history' }));
  expect((await screen.findAllByRole('listitem'))[0]).toHaveTextContent('Revision 2');
  expect(http.get).toHaveBeenCalledWith('/history', {
    headers: { 'X-BellProof': '1', 'X-Session': '' },
  });
});
