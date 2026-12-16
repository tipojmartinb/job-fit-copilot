import { CvImportError, IMPORT_TIMEOUT_MS } from './cv-import';

/** A CV is a few pages; more than this is the wrong file (and slow to read). */
export const MAX_PDF_PAGES = 50;
const PDF_TIMEOUT_MS = IMPORT_TIMEOUT_MS - 2_000;

interface TextItemLike {
  str?: string;
  hasEOL?: boolean;
}

/**
 * Extracts the text layer of a PDF with PDF.js, in the browser. Loaded only
 * through a dynamic `import()` from `cv-import.ts`. The "legacy" build runs on
 * older browsers (iOS Safari before 17.4 among them). The worker is bundled
 * as an asset URL by `new URL(..., import.meta.url)`, so nothing is fetched
 * from a CDN. Only plain strings are read from the document (no rendering, no
 * annotations, no forms): the result is never rendered as HTML.
 */
export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
      import.meta.url,
    ).toString();
  }

  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    enableXfa: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  // Stops the worker if the file takes too long (a backstop for the race in
  // `cv-import.ts`, which cannot cancel a library call).
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void task.destroy().catch(() => undefined);
  }, PDF_TIMEOUT_MS);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new CvImportError('too_many_pages');
    }
    const pages: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items as TextItemLike[]) {
        if (typeof item.str !== 'string') continue;
        text += item.str;
        if (item.hasEOL) text += '\n';
      }
      pages.push(text);
      page.cleanup();
    }
    return pages.join('\n\n');
  } catch (error) {
    if (error instanceof CvImportError) throw error;
    if (timedOut) throw new CvImportError('timeout');
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new CvImportError('encrypted');
    }
    throw new CvImportError('corrupt');
  } finally {
    clearTimeout(timer);
    // Stops the worker whatever the outcome.
    await task.destroy().catch(() => undefined);
  }
}
