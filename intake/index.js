import { identify } from "./reviewed.js";
import { verifyProposal } from "./validate.js";

export const maxPdfBytes = 15 * 1024 * 1024;

function reject(reason, failure) {
  return { document: null, issues: [reason], ...(failure ? { failure } : {}) };
}

export async function extract({ bytes, inferRules } = {}) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) return reject("Expected a nonempty PDF Buffer.");
  if (bytes.length > maxPdfBytes) return reject("PDF exceeds the 15 MiB limit.");
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return reject("Invalid PDF signature.");
  const document = identify(bytes);
  if (!document) return reject("PDF bytes do not match an approved historical circular.");
  if (inferRules === undefined) return { document, issues: [] };
  if (typeof inferRules !== "function") return reject("Invalid extraction callback.");

  // Snapshot approved bytes before yielding control to another request or caller.
  const snapshot = Buffer.from(bytes);
  let pages;
  try {
    const { readDirectivePages } = await import("./pages.js");
    pages = await readDirectivePages(snapshot);
  } catch {
    return reject("PDF page text could not be extracted.");
  }
  if (!pages[0]?.text.trim()) return reject("The school directive on page 1 is unreadable.");

  let timer;
  try {
    const deadline = new Promise((_, fail) => {
      timer = setTimeout(() => fail(new Error("timeout")), 30_000);
    });
    const proposal = await Promise.race([inferRules({ pages: structuredClone(pages) }), deadline]);
    const issue = verifyProposal(proposal, document, pages);
    if (issue) return reject(issue);
    return { document: { ...document, method: "model", rules: structuredClone(proposal.rules) }, issues: [] };
  } catch (error) {
    const timedOut = /time.?out|timed out|abort/i.test(String(error));
    return reject(timedOut ? "Model extraction timed out." : "Model extraction failed.", timedOut ? "timeout" : error?.failure);
  } finally {
    clearTimeout(timer);
  }
}
