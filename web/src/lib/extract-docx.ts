import { CvImportError } from './cv-import';

/**
 * Extracts the plain text of a DOCX with mammoth, in the browser. Loaded only
 * through a dynamic `import()` from `cv-import.ts`. `extractRawText` returns
 * text only (no HTML, no images, no styles), so nothing from the document is
 * ever rendered as markup.
 */
export async function extractDocxText(data: ArrayBuffer): Promise<string> {
  const mammoth = await import('mammoth');
  try {
    // Bundlers use mammoth's browser build (`arrayBuffer`); Node (the unit
    // tests) uses `buffer`. The same bytes go to both.
    const { value } = await mammoth.extractRawText({
      arrayBuffer: data,
      buffer: data,
    } as Parameters<typeof mammoth.extractRawText>[0]);
    // mammoth separates paragraphs with a blank line; a CV has one paragraph
    // per line, so one newline per paragraph keeps it readable (an empty
    // paragraph still leaves a blank line).
    return value.replace(/\n\n/g, '\n');
  } catch {
    throw new CvImportError('corrupt');
  }
}
