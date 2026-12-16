// @vitest-environment node
import { buildDocx, buildPdf } from '@/test/file-fixtures';
import { CvImportError, importCvFile } from './cv-import';
import { extractDocxText } from './extract-docx';
import { extractPdfText } from './extract-pdf';

/**
 * The real libraries (PDF.js and mammoth) on tiny synthetic files. In the
 * browser the PDF worker comes from a bundler asset URL; here it is the file
 * in node_modules.
 */
beforeAll(async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    '../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
});

const toBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

async function failure(promise: Promise<unknown>): Promise<CvImportError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CvImportError);
    return error as CvImportError;
  }
  throw new Error('expected the extraction to fail');
}

describe('extractPdfText (real PDF.js)', () => {
  it('reads the text layer, one line per line', async () => {
    const pdf = buildPdf(['SUMMARY', 'Backend engineer (Node.js)', 'Built a RabbitMQ pipeline.']);
    const text = await extractPdfText(toBuffer(pdf));
    expect(text.trim().split('\n').map((l) => l.trim())).toEqual([
      'SUMMARY',
      'Backend engineer (Node.js)',
      'Built a RabbitMQ pipeline.',
    ]);
  });

  it('returns no text for a page without a text layer (a scan)', async () => {
    const text = await extractPdfText(toBuffer(buildPdf([])));
    expect(text.trim()).toBe('');
  });

  it('reports a password-protected PDF as encrypted', async () => {
    const error = await failure(
      extractPdfText(toBuffer(buildPdf(['Secret line'], { userPassword: 'open-sesame' }))),
    );
    expect(error.kind).toBe('encrypted');
  });

  it('reports a damaged PDF as corrupt', async () => {
    const error = await failure(extractPdfText(toBuffer(new TextEncoder().encode('%PDF-1.4\nnot really a pdf'))));
    expect(error.kind).toBe('corrupt');
  });

  it('rejects a PDF with more pages than a CV can have', async () => {
    const error = await failure(extractPdfText(toBuffer(buildPdf(['Page text'], { pages: 51 }))));
    expect(error.kind).toBe('too_many_pages');
  });

  it('still reads a PDF with exactly the page limit', async () => {
    const text = await extractPdfText(toBuffer(buildPdf(['Page text'], { pages: 50 })));
    expect(text).toContain('Page text');
  });
});

describe('extractDocxText (real mammoth)', () => {
  it('returns the paragraphs as plain text, markup stays literal', async () => {
    const docx = await buildDocx(['SUMMARY', 'Uses <b>tags</b> & ampersands', 'Third paragraph']);
    const text = await extractDocxText(toBuffer(docx));
    expect(text.trim().split(/\n+/)).toEqual([
      'SUMMARY',
      'Uses <b>tags</b> & ampersands',
      'Third paragraph',
    ]);
  });

  it('keeps one line per paragraph and a blank line for an empty paragraph', async () => {
    const docx = await buildDocx(['SUMMARY', 'First line', '', 'Second block']);
    const text = await extractDocxText(toBuffer(docx));
    expect(text.trim()).toBe('SUMMARY\nFirst line\n\nSecond block');
  });

  it('reports a zip that is not a DOCX as corrupt', async () => {
    const error = await failure(extractDocxText(toBuffer(new TextEncoder().encode('PK\u0003\u0004 garbage'))));
    expect(error.kind).toBe('corrupt');
  });
});

describe('importCvFile with the real extractors', () => {
  it('imports a synthetic PDF and DOCX end to end', async () => {
    const pdf = new File([buildPdf(['Line A', 'Line B']) as BlobPart], 'cv.pdf');
    const docx = new File([(await buildDocx(['Line A', 'Line B'])) as BlobPart], 'cv.docx');
    const real = {
      pdf: extractPdfText,
      docx: extractDocxText,
    };
    expect(await importCvFile(pdf, real)).toMatch(/Line A\s+Line B/);
    expect(await importCvFile(docx, real)).toMatch(/Line A\s+Line B/);
  });

  it('flags a scanned PDF as having no text layer', async () => {
    const scan = new File([buildPdf([]) as BlobPart], 'scan.pdf');
    const error = await failure(importCvFile(scan, { pdf: extractPdfText, docx: extractDocxText }));
    expect(error.kind).toBe('no_text');
  });
});
