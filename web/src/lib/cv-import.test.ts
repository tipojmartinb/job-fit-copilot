import {
  CvImportError,
  IMPORT_TIMEOUT_MS,
  MAX_CV_FILE_BYTES,
  MAX_DOCX_UNPACKED_BYTES,
  declaredZipContents,
  detectCvFileKind,
  importCvFile,
  normalizeCvText,
  type CvExtractors,
  type CvImportErrorKind,
} from './cv-import';

const loaded = vi.hoisted(() => ({ pdf: vi.fn(), docx: vi.fn() }));

vi.mock('./extract-pdf', () => {
  loaded.pdf();
  return { extractPdfText: vi.fn(async () => 'text from the real pdf wrapper') };
});
vi.mock('./extract-docx', () => {
  loaded.docx();
  return { extractDocxText: vi.fn(async () => 'text from the real docx wrapper') };
});

const PDF_BYTES = [...'%PDF-1.7\n'].map((c) => c.charCodeAt(0));
const ZIP_BYTES = [0x50, 0x4b, 0x03, 0x04];
const OLE_BYTES = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function file(content: string | number[], name: string, type = '') {
  const part = typeof content === 'string' ? content : new Uint8Array(content);
  return new File([part], name, { type });
}

function fakeExtractors(overrides: Partial<CvExtractors> = {}) {
  return {
    pdf: vi.fn<CvExtractors['pdf']>(overrides.pdf ?? (async () => 'Extracted from PDF')),
    docx: vi.fn<CvExtractors['docx']>(overrides.docx ?? (async () => 'Extracted from DOCX')),
  };
}

async function failure(promise: Promise<unknown>): Promise<CvImportError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(CvImportError);
    return error as CvImportError;
  }
  throw new Error('expected the import to fail');
}

function expectKind(error: CvImportError, kind: CvImportErrorKind) {
  expect(error.kind).toBe(kind);
}

describe('detectCvFileKind', () => {
  it('uses the extension, case-insensitively', () => {
    expect(detectCvFileKind({ name: 'cv.TXT', type: '' })).toBe('txt');
    expect(detectCvFileKind({ name: 'My CV.pdf', type: '' })).toBe('pdf');
    expect(detectCvFileKind({ name: 'cv.final.docx', type: '' })).toBe('docx');
  });

  it('falls back to the MIME type when there is no usable extension', () => {
    expect(detectCvFileKind({ name: 'cv', type: 'application/pdf' })).toBe('pdf');
    expect(detectCvFileKind({ name: 'cv', type: 'text/plain' })).toBe('txt');
    expect(
      detectCvFileKind({
        name: 'cv',
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).toBe('docx');
  });

  it('returns null for everything else', () => {
    for (const name of ['cv.doc', 'cv.rtf', 'cv.png', 'cv.pdf.exe', 'cv']) {
      expect(detectCvFileKind({ name, type: '' })).toBeNull();
    }
  });
});

describe('normalizeCvText', () => {
  it('normalizes line endings, strips the BOM and NULs, trims and limits blank lines', () => {
    expect(normalizeCvText('\uFEFFa\r\nb\rc\u0000\n\n\n\n\nd  \n')).toBe('a\nb\nc\n\nd');
  });
});

describe('importCvFile — validation', () => {
  it('rejects an unsupported type before reading anything', async () => {
    const extractors = fakeExtractors();
    const error = await failure(importCvFile(file('x', 'cv.png', 'image/png'), extractors));
    expectKind(error, 'unsupported_type');
    expect(error.message).toBe(
      'Unsupported file type. Use a .txt, .pdf or .docx file, or paste the text.',
    );
    expect(extractors.pdf).not.toHaveBeenCalled();
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('explains what to do with a legacy .doc file', async () => {
    const error = await failure(importCvFile(file('x', 'cv.doc'), fakeExtractors()));
    expectKind(error, 'unsupported_type');
    expect(error.message).toMatch(/\.doc files are not supported/);
    expect(error.message).toMatch(/\.docx|\.txt/);
  });

  it('rejects a file over 5 MB with its size, and accepts exactly 5 MB', async () => {
    const extractors = fakeExtractors();
    const big = file([...PDF_BYTES], 'big.pdf');
    Object.defineProperty(big, 'size', { value: MAX_CV_FILE_BYTES + 1 });
    const error = await failure(importCvFile(big, extractors));
    expectKind(error, 'too_large');
    expect(error.message).toBe('This file is 5.0 MB; the limit is 5 MB. Paste the text instead.');
    expect(extractors.pdf).not.toHaveBeenCalled();

    const exact = file([...PDF_BYTES], 'exact.pdf');
    Object.defineProperty(exact, 'size', { value: MAX_CV_FILE_BYTES });
    await expect(importCvFile(exact, extractors)).resolves.toBe('Extracted from PDF');
  });

  it('rejects an empty file', async () => {
    expectKind(await failure(importCvFile(file('', 'cv.txt'), fakeExtractors())), 'empty');
    expectKind(await failure(importCvFile(file('  \n ', 'cv.txt'), fakeExtractors())), 'empty');
  });
});

describe('importCvFile — text files', () => {
  it('reads a .txt file as plain text without touching the extractors', async () => {
    const extractors = fakeExtractors();
    const text = await importCvFile(file('\uFEFFLine one\r\nLine two\r\n', 'cv.txt', 'text/plain'), extractors);
    expect(text).toBe('Line one\nLine two');
    expect(extractors.pdf).not.toHaveBeenCalled();
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('keeps markup as literal text (it is never rendered as HTML)', async () => {
    await expect(
      importCvFile(file('<img src=x onerror=alert(1)> **bold**', 'cv.txt'), fakeExtractors()),
    ).resolves.toBe('<img src=x onerror=alert(1)> **bold**');
  });

  it('rejects a binary file renamed to .txt as corrupt', async () => {
    const error = await failure(importCvFile(file([0x41, 0x00, 0x42, 0x00, 0xff], 'cv.txt'), fakeExtractors()));
    expectKind(error, 'corrupt');
  });
});

describe('importCvFile — PDF', () => {
  it('passes the file bytes to the PDF extractor and normalizes its text', async () => {
    const extractors = fakeExtractors({ pdf: vi.fn(async () => 'Page one\r\n\r\n\r\n\r\nPage two  ') });
    const text = await importCvFile(file(PDF_BYTES, 'cv.pdf', 'application/pdf'), extractors);
    expect(text).toBe('Page one\n\nPage two');
    const data = extractors.pdf.mock.calls[0]![0];
    expect(data).toBeInstanceOf(ArrayBuffer);
    expect(data.byteLength).toBe(PDF_BYTES.length);
  });

  it('reports a file that is not a PDF as corrupt, without calling the library', async () => {
    const extractors = fakeExtractors();
    const error = await failure(importCvFile(file('not a pdf at all', 'cv.pdf'), extractors));
    expectKind(error, 'corrupt');
    expect(error.message).toMatch(/not a valid PDF/);
    expect(extractors.pdf).not.toHaveBeenCalled();
  });

  it('advises pasting the text when the PDF has no text layer', async () => {
    const extractors = fakeExtractors({ pdf: vi.fn(async () => ' \n \n') });
    const error = await failure(importCvFile(file(PDF_BYTES, 'scan.pdf'), extractors));
    expectKind(error, 'no_text');
    expect(error.message).toMatch(/no text layer/);
    expect(error.message).toMatch(/scan/);
    expect(error.message).toMatch(/paste/i);
  });

  it('passes through the extractor\'s own import errors (encrypted)', async () => {
    const extractors = fakeExtractors({
      pdf: vi.fn(async () => {
        throw new CvImportError('encrypted');
      }),
    });
    const error = await failure(importCvFile(file(PDF_BYTES, 'cv.pdf'), extractors));
    expectKind(error, 'encrypted');
    expect(error.message).toMatch(/password-protected or encrypted/);
  });

  it('turns an unexpected library failure into a corrupt-file error without echoing it', async () => {
    const extractors = fakeExtractors({
      pdf: vi.fn(async () => {
        throw new Error('internal pdfjs detail with /secret/path');
      }),
    });
    const error = await failure(importCvFile(file(PDF_BYTES, 'cv.pdf'), extractors));
    expectKind(error, 'corrupt');
    expect(error.message).not.toContain('secret');
  });

  it('rejects text that is far too long for a CV', async () => {
    const extractors = fakeExtractors({ pdf: vi.fn(async () => 'x'.repeat(200_001)) });
    expectKind(await failure(importCvFile(file(PDF_BYTES, 'cv.pdf'), extractors)), 'too_long');
  });
});

describe('importCvFile — DOCX', () => {
  it('passes the bytes to the DOCX extractor', async () => {
    const extractors = fakeExtractors();
    await expect(importCvFile(file(ZIP_BYTES, 'cv.docx'), extractors)).resolves.toBe('Extracted from DOCX');
    expect(extractors.docx).toHaveBeenCalledTimes(1);
    expect(extractors.pdf).not.toHaveBeenCalled();
  });

  it('detects a password-protected DOCX (an OLE container) as encrypted', async () => {
    const extractors = fakeExtractors();
    const error = await failure(importCvFile(file(OLE_BYTES, 'cv.docx'), extractors));
    expectKind(error, 'encrypted');
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('reports a file that is not a zip as corrupt', async () => {
    expectKind(await failure(importCvFile(file('plain text', 'cv.docx'), fakeExtractors())), 'corrupt');
  });

  it('reports a document without text as having no text', async () => {
    const extractors = fakeExtractors({ docx: vi.fn(async () => '\n\n') });
    expectKind(await failure(importCvFile(file(ZIP_BYTES, 'cv.docx'), extractors)), 'no_text');
  });
});

describe('importCvFile — lazy loading', () => {
  it('loads the PDF and DOCX wrappers only when such a file is picked', async () => {
    expect(loaded.pdf).not.toHaveBeenCalled();
    expect(loaded.docx).not.toHaveBeenCalled();

    await importCvFile(file('plain', 'cv.txt'));
    expect(loaded.pdf).not.toHaveBeenCalled();
    expect(loaded.docx).not.toHaveBeenCalled();

    await expect(importCvFile(file(PDF_BYTES, 'cv.pdf'))).resolves.toBe('text from the real pdf wrapper');
    expect(loaded.pdf).toHaveBeenCalledTimes(1);
    expect(loaded.docx).not.toHaveBeenCalled();

    await expect(importCvFile(file(ZIP_BYTES, 'cv.docx'))).resolves.toBe('text from the real docx wrapper');
    expect(loaded.docx).toHaveBeenCalledTimes(1);
  });
});

/** A minimal zip: the 4-byte signature plus a central directory that declares sizes. */
function zipDeclaring(uncompressed: number[], entriesOverride?: number): number[] {
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const name = [0x61]; // "a"
  const header = (size: number) => [
    ...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(8), ...u16(0), ...u16(0),
    ...u32(0), ...u32(10), ...u32(size), ...u16(name.length), ...u16(0), ...u16(0),
    ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...name,
  ];
  const directory = uncompressed.flatMap(header);
  const count = entriesOverride ?? uncompressed.length;
  const eocd = [
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count),
    ...u32(directory.length), ...u32(ZIP_BYTES.length), ...u16(0),
  ];
  return [...ZIP_BYTES, ...directory, ...eocd];
}

describe('importCvFile — hostile input', () => {
  it('gives up on an extractor that never finishes, and says so', async () => {
    vi.useFakeTimers();
    try {
      const extractors = fakeExtractors({ pdf: () => new Promise<string>(() => {}) });
      const pending = failure(importCvFile(file([...PDF_BYTES], 'cv.pdf'), extractors));
      await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS + 1);
      const error = await pending;
      expectKind(error, 'timeout');
      expect(error.message).toBe(
        'Reading this file took too long, so it was stopped. Check that it is the right file, or paste the text instead.',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not call the DOCX extractor for a zip that unpacks to far more than a CV', async () => {
    const extractors = fakeExtractors();
    const bomb = file(zipDeclaring([MAX_DOCX_UNPACKED_BYTES + 1]), 'cv.docx');
    const error = await failure(importCvFile(bomb, extractors));
    expectKind(error, 'too_long');
    expect(error.message).toBe(
      'This document unpacks to far more data than a CV, so it was not opened. Check that it is the right file, or paste the text instead.',
    );
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('adds up the declared sizes of all entries, and rejects too many entries', async () => {
    const half = Math.floor(MAX_DOCX_UNPACKED_BYTES / 2) + 1;
    const extractors = fakeExtractors();
    expectKind(await failure(importCvFile(file(zipDeclaring([half, half]), 'cv.docx'), extractors)), 'too_long');
    expectKind(await failure(importCvFile(file(zipDeclaring([1], 20000), 'cv.docx'), extractors)), 'too_long');
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('opens a zip whose declared size is reasonable', async () => {
    const extractors = fakeExtractors();
    await expect(importCvFile(file(zipDeclaring([1000, 2000]), 'cv.docx'), extractors)).resolves.toBe(
      'Extracted from DOCX',
    );
  });

  it('treats a zip64 size marker as unlimited and does not open the file', async () => {
    const extractors = fakeExtractors();
    const error = await failure(importCvFile(file(zipDeclaring([0xffffffff]), 'cv.docx'), extractors));
    expectKind(error, 'too_long');
    expect(extractors.docx).not.toHaveBeenCalled();
  });

  it('gives no verdict on a truncated or inconsistent directory and leaves the file to the library', async () => {
    const honest = zipDeclaring([1000, 2000]);
    const lying = zipDeclaring([1000, 2000], 5); // says 5 entries, holds 2
    const truncated = honest.slice(0, honest.length - 10); // the end record is cut off
    for (const bytes of [lying, truncated]) {
      expect(declaredZipContents(new Uint8Array(bytes).buffer)).toBeNull();
      const extractors = fakeExtractors({
        docx: async () => {
          throw new Error('bad zip');
        },
      });
      const error = await failure(importCvFile(file(bytes, 'cv.docx'), extractors));
      expectKind(error, 'corrupt');
      expect(extractors.docx).toHaveBeenCalledTimes(1);
    }
  });

  it('reads a UTF-16 text file saved with a byte order mark', async () => {
    const units = [0xfeff, ...[...'Café — résumé'].map((c) => c.charCodeAt(0))];
    const bytes = units.flatMap((u) => [u & 255, u >> 8]);
    await expect(importCvFile(file(bytes, 'cv.txt'), fakeExtractors())).resolves.toBe('Café — résumé');
  });

  it('does not blame a PDF or DOCX when a .txt file is binary', async () => {
    const error = await failure(importCvFile(file([0x41, 0x00, 0x42, 0x00, 0xff], 'cv.txt'), fakeExtractors()));
    expect(error.message).toBe(
      'This file does not look like a text file. Save it as plain text (UTF-8) or paste the text instead.',
    );
  });
});
