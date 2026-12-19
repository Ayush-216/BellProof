import { afterEach, expect, it, vi } from 'vitest';
import { MOCK_PREVIEWS } from './mockData.js';
import { api } from './client.js';

vi.hoisted(() => {
  vi.stubEnv('VITE_API_MODE', 'http');
  vi.stubEnv('VITE_PDF_MODE', 's3');
});
const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('axios', () => ({ default: { create: () => http } }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('sends the PDF directly to S3 without API credentials and sends only an upload ID for preview', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 204 });
  vi.stubGlobal('fetch', fetch);
  const file = new File(['sample PDF'], 'circular.pdf', { type: 'application/pdf' });
  http.post
    .mockResolvedValueOnce({
      data: {
        uploadId: 'issued-id',
        url: 'https://private-s3.example.invalid/',
        fields: { key: 'staging/issued-id', Policy: 'signed' },
      },
    })
    .mockResolvedValueOnce({ data: MOCK_PREVIEWS['1056'] });
  await api.preview({ file });
  expect(http.post).toHaveBeenNthCalledWith(1, '/uploads', { size: file.size }, expect.any(Object));
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://private-s3.example.invalid/');
  expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
  expect(options).not.toHaveProperty('headers');
  expect([...options.body.keys()]).toEqual(['key', 'Policy', 'file']);
  expect(options.body.get('file').name).toBe(file.name);
  expect(http.post).toHaveBeenNthCalledWith(
    2,
    '/preview',
    { uploadId: 'issued-id' },
    expect.any(Object),
  );
});

it('stops after an upload fails and rejects non-HTTPS source links', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));
  http.post.mockResolvedValueOnce({
    data: {
      uploadId: 'issued-id',
      url: 'https://private-s3.example.invalid/',
      fields: {},
    },
  });
  await expect(api.preview({ file: new File(['pdf'], 'a.pdf') })).rejects.toMatchObject({
    code: 'UPLOAD_FAILED',
  });
  expect(http.post).toHaveBeenCalledTimes(1);
  http.get.mockResolvedValueOnce({ data: { url: 'javascript:alert(1)' } });
  await expect(api.sourceUrl('1056')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
});
