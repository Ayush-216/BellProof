import { AsyncLocalStorage } from 'node:async_hooks';
import express from 'express';

const invocation = new AsyncLocalStorage();
const maxBytes = 8 * 1024;
const parseLocalJson = express.json({ limit: maxBytes, inflate: false });
const jsonType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i;

export function withGatewayEvent(event, work) {
  return invocation.run(event, work);
}

export function parseJsonBody(req, res, next) {
  const event = invocation.getStore();
  if (!event) return parseLocalJson(req, res, next);

  // API Gateway supplies the request body explicitly. Decode it once, after
  // the route's authorization middleware, and enforce the local JSON limits.
  const type = req.get('Content-Type')?.trim();
  if (
    (type && !jsonType.test(type)) ||
    (req.get('Content-Encoding') ?? 'identity').toLowerCase() !== 'identity'
  ) {
    return res.status(400).json({ code: 'INVALID_REQUEST', message: 'Send UTF-8 JSON.' });
  }
  if (typeof event.body !== 'string' || !event.body.length) {
    return res
      .status(400)
      .json({ code: 'INVALID_REQUEST', message: 'A JSON request body is required.' });
  }
  const encoding = event.isBase64Encoded ? 'base64' : 'utf8';
  if (Buffer.byteLength(event.body, encoding) > maxBytes) {
    return res
      .status(413)
      .json({ code: 'PAYLOAD_TOO_LARGE', message: 'JSON requests are limited to 8 KiB.' });
  }
  try {
    const raw = event.isBase64Encoded
      ? new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(event.body, 'base64'))
      : event.body;
    req.body = JSON.parse(raw);
  } catch {
    return res.status(400).json({ code: 'INVALID_REQUEST', message: 'Invalid JSON request body.' });
  }
  return next();
}
