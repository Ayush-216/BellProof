import { createHash } from "node:crypto";
import documents from "../data/fixtures/documents.json" with { type: "json" };

// Digests of the original Team Kit v2 files, recorded during source review.
const approvedIds = new Map([
  ["dd7d73b3fae5b458f83d54ec80e305abfe29f26328a4b76d096c41a9c181e2d6", "1054"],
  ["39ad67574de71dc6d58eb243463ed80ab4cb8eebf1a25d073a0230acc0294d95", "1056"],
  ["7ddfe60495ee784fd0ce44b7fb917e2f4225cec0ffc237602af7d24ec86784fb", "1071"],
]);

export function identify(bytes) {
  return identifyDigest(createHash("sha256").update(bytes).digest("hex"));
}

export function identifyDigest(digest) {
  const id = approvedIds.get(digest);
  return structuredClone(documents.find((document) => document.id === id));
}

export const directiveIds = Object.freeze([...approvedIds.values()]);

export function approvedDigest(id) {
  for(const [digest,approvedId] of approvedIds) if(approvedId===id) return digest;
  return undefined;
}
