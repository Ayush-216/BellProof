// crypto.randomUUID is unavailable in some non-secure demo contexts
// (for example a plain-HTTP LAN address). IDs here are local demo handles,
// not security tokens, so a unique-enough fallback is appropriate.
export function randomId(prefix = 'id') {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}
