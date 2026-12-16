/**
 * Imports a CV file in the browser: the file is read here and converted to
 * plain text, never uploaded. The PDF and DOCX libraries are large, so they
 * are loaded with a dynamic `import()` only when such a file is picked
 * (`extract-pdf.ts`, `extract-docx.ts`). The result is plain text that the UI
 * puts in an editable textarea; it is never rendered as HTML.
 */

export const MAX_CV_FILE_BYTES = 5 * 1024 * 1024;
/** Extracted text beyond this is not a CV (the API accepts 30000). */
export const MAX_EXTRACTED_CHARS = 200_000;
/** Reading a file is stopped after this long (a hostile or huge file). */
export const IMPORT_TIMEOUT_MS = 30_000;
/** A zip bomb is small on disk and huge once unpacked; a CV unpacks to well under this. */
export const MAX_DOCX_UNPACKED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 10_000;

export type CvFileKind = 'txt' | 'pdf' | 'docx';

export type CvImportErrorKind =
  | 'unsupported_type'
  | 'too_large'
  | 'empty'
  | 'encrypted'
  | 'corrupt'
  | 'no_text'
  | 'too_long'
  | 'too_many_pages'
  | 'timeout';

const MESSAGES: Record<CvImportErrorKind, string> = {
  unsupported_type:
    'Unsupported file type. Use a .txt, .pdf or .docx file, or paste the text.',
  too_large: 'This file is too large. Paste the text instead.',
  empty: 'The file is empty. Paste the text instead.',
  encrypted:
    'This file is password-protected or encrypted, so it cannot be read. Remove the protection and pick it again, or paste the text instead.',
  corrupt:
    'This file could not be read: it looks corrupt or is not a valid PDF or DOCX. Export it again, or paste the text instead.',
  no_text:
    'No text was found in this file. If it is a PDF it probably has no text layer (a scan or images), which cannot be read here: open it, select all and copy the text, or paste the text instead.',
  too_long:
    'This file has far more text than a CV. Check that it is the right file, or paste the text instead.',
  too_many_pages:
    'This PDF has too many pages for a CV. Check that it is the right file, or paste the text instead.',
  timeout:
    'Reading this file took too long, so it was stopped. Check that it is the right file, or paste the text instead.',
};

/** A failed import, with a message that is safe to show. */
export class CvImportError extends Error {
  readonly kind: CvImportErrorKind;

  constructor(kind: CvImportErrorKind, message?: string) {
    super(message ?? MESSAGES[kind]);
    this.name = 'CvImportError';
    this.kind = kind;
  }
}

export interface CvExtractors {
  pdf(data: ArrayBuffer): Promise<string>;
  docx(data: ArrayBuffer): Promise<string>;
}

/** The real extractors: each library is fetched only when it is first used. */
export const defaultExtractors: CvExtractors = {
  pdf: async (data) => (await import('./extract-pdf')).extractPdfText(data),
  docx: async (data) => (await import('./extract-docx')).extractDocxText(data),
};

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** By extension, then by MIME type when the name has no usable extension. */
export function detectCvFileKind(
  file: Pick<File, 'name' | 'type'>,
): CvFileKind | null {
  const extension = /\.([A-Za-z0-9]+)$/.exec(file.name)?.[1]?.toLowerCase();
  if (extension === 'txt' || extension === 'pdf' || extension === 'docx') {
    return extension;
  }
  if (extension !== undefined) return null;
  if (file.type === 'text/plain') return 'txt';
  if (file.type === 'application/pdf') return 'pdf';
  if (file.type === DOCX_MIME) return 'docx';
  return null;
}

/** Plain-text cleanup: line endings, BOM, NULs, trailing spaces, blank runs. */
export function normalizeCvText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const startsWith = (data: Uint8Array, bytes: readonly number[]) =>
  bytes.every((byte, index) => data[index] === byte);

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function formatMegabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/**
 * Sums the sizes that a zip declares for its entries, from its central
 * directory (nothing is unpacked). `null` when there is no readable directory:
 * the DOCX library then reports the file as corrupt. A huge or unknown (zip64)
 * size counts as infinite.
 */
export function declaredZipContents(
  data: ArrayBuffer,
): { entries: number; bytes: number } | null {
  const view = new DataView(data);
  const lowest = Math.max(0, data.byteLength - 22 - 0xffff);
  for (let at = data.byteLength - 22; at >= lowest; at--) {
    if (view.getUint32(at, true) !== 0x06054b50) continue;
    const entries = view.getUint16(at + 10, true);
    let cursor = view.getUint32(at + 16, true);
    if (entries > MAX_ZIP_ENTRIES) return { entries, bytes: Infinity };
    let bytes = 0;
    for (let n = 0; n < entries; n++) {
      if (cursor + 46 > data.byteLength) return null;
      if (view.getUint32(cursor, true) !== 0x02014b50) return null;
      const size = view.getUint32(cursor + 24, true);
      bytes += size === 0xffffffff ? Infinity : size;
      cursor +=
        46 +
        view.getUint16(cursor + 28, true) +
        view.getUint16(cursor + 30, true) +
        view.getUint16(cursor + 32, true);
    }
    return { entries, bytes };
  }
  return null;
}

async function extractWith(
  extract: (data: ArrayBuffer) => Promise<string>,
  data: ArrayBuffer,
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new CvImportError('timeout')),
      IMPORT_TIMEOUT_MS,
    );
  });
  try {
    return await Promise.race([extract(data), timeout]);
  } catch (error) {
    if (error instanceof CvImportError) throw error;
    // Library errors are never shown: they can name internals.
    throw new CvImportError('corrupt');
  } finally {
    clearTimeout(timer);
  }
}

/** UTF-8, or UTF-16 when the file starts with that byte order mark (Notepad's "Unicode"). */
function decodeText(buffer: ArrayBuffer): string {
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 2));
  if (startsWith(head, [0xff, 0xfe])) {
    return new TextDecoder('utf-16le').decode(buffer);
  }
  if (startsWith(head, [0xfe, 0xff])) {
    return new TextDecoder('utf-16be').decode(buffer);
  }
  if (new Uint8Array(buffer).includes(0)) {
    throw new CvImportError(
      'corrupt',
      'This file does not look like a text file. Save it as plain text (UTF-8) or paste the text instead.',
    );
  }
  return new TextDecoder('utf-8').decode(buffer);
}

/**
 * Validates the file (type, size), converts it to plain text and returns it
 * normalized. Throws `CvImportError` for every expected failure.
 */
export async function importCvFile(
  file: File,
  extractors: CvExtractors = defaultExtractors,
): Promise<string> {
  const kind = detectCvFileKind(file);
  if (kind === null) {
    if (/\.doc$/i.test(file.name)) {
      throw new CvImportError(
        'unsupported_type',
        'Legacy .doc files are not supported. Save the document as .docx or .txt (or paste the text) and try again.',
      );
    }
    throw new CvImportError('unsupported_type');
  }
  if (file.size > MAX_CV_FILE_BYTES) {
    throw new CvImportError(
      'too_large',
      `This file is ${formatMegabytes(file.size)} MB; the limit is ${formatMegabytes(MAX_CV_FILE_BYTES).replace(/\.0$/, '')} MB. Paste the text instead.`,
    );
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new CvImportError('corrupt');
  }
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16));

  let raw: string;
  if (kind === 'txt') {
    raw = decodeText(buffer);
  } else if (kind === 'pdf') {
    if (!startsWith(head, PDF_MAGIC)) {
      if (buffer.byteLength === 0) throw new CvImportError('empty');
      throw new CvImportError('corrupt');
    }
    raw = await extractWith(extractors.pdf, buffer);
  } else {
    if (startsWith(head, OLE_MAGIC)) throw new CvImportError('encrypted');
    if (!startsWith(head, ZIP_MAGIC)) {
      if (buffer.byteLength === 0) throw new CvImportError('empty');
      throw new CvImportError('corrupt');
    }
    const contents = declaredZipContents(buffer);
    if (contents !== null && contents.bytes > MAX_DOCX_UNPACKED_BYTES) {
      throw new CvImportError(
        'too_long',
        'This document unpacks to far more data than a CV, so it was not opened. Check that it is the right file, or paste the text instead.',
      );
    }
    raw = await extractWith(extractors.docx, buffer);
  }

  if (raw.length > MAX_EXTRACTED_CHARS) throw new CvImportError('too_long');
  const text = normalizeCvText(raw);
  if (text === '') {
    throw new CvImportError(kind === 'txt' ? 'empty' : 'no_text');
  }
  return text;
}
