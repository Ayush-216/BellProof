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
