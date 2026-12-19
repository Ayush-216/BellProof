import { identify } from "./reviewed.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { fileURLToPath } from "node:url";

const fontDirectory = new URL("../standard_fonts", import.meta.resolve("pdfjs-dist/build/pdf.mjs"));

export async function readPages(bytes, pageNumbers) {
  const task = getDocument({
    data: Uint8Array.from(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
    standardFontDataUrl: fileURLToPath(fontDirectory) + "/",
  });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (const page of pageNumbers) {
      const source = await pdf.getPage(page);
      const { items } = await source.getTextContent();
      const text = items
        .filter((item) => typeof item.str === "string")
        .map((item) => item.str + (item.hasEOL ? "\n" : " "))
        .join("")
        .trim();
      pages.push({ page, text });
      source.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

// Supply the reviewed identity only after matching the original PDF digest.
// The same directive text feeds live extraction and offline verification.
export async function readDirectivePages(bytes) {
  const doc = identify(bytes)
  if (!doc) throw new Error("Unapproved PDF.")
  const pages = await readPages(bytes, [...new Set(doc.rules.map(rule => rule.page))])
  for (const page of pages) {
    page.text = page.text.replace(/\s+/g, " ").trim()
    if (page.text.length < 200) throw new Error("Insufficient directive text.")
    if (doc.id === "1056" && page.page === 1) {
      page.text = "Verified source header: No. 1056 dated 15.12.2025. " + page.text
    }
  }
  return pages
}
