import { createHash } from 'node:crypto';
import JSZip from 'jszip';

/**
 * Builders for tiny synthetic PDF and DOCX files, so tests can run the real
 * extraction libraries without committing binary fixtures. No personal data.
 */

const enc = (value: string) => new TextEncoder().encode(value);
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/** RC4, implemented here because OpenSSL 3 does not offer it by default. */
function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    [s[i], s[j]] = [s[j]!, s[i]!];
  }
  const out = new Uint8Array(data.length);
  let a = 0;
  let b = 0;
  for (let n = 0; n < data.length; n++) {
    a = (a + 1) & 255;
    b = (b + s[a]!) & 255;
    [s[a], s[b]] = [s[b]!, s[a]!];
    out[n] = data[n]! ^ s[(s[a]! + s[b]!) & 255]!;
  }
  return out;
}

const md5 = (data: Uint8Array) =>
  new Uint8Array(createHash('md5').update(data).digest());

const PAD = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff,
  0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c,
  0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);
const padPassword = (password: string) =>
  concat([enc(password), PAD]).slice(0, 32);
const hex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

export interface PdfOptions {
  /** Encrypts the file (RC4 40-bit): opening it then needs this password. */
  userPassword?: string;
  /** How many pages the document has (all share the same content). Default 1. */
  pages?: number;
}

/**
 * A one-page PDF with `lines` as its text layer (Helvetica). With no lines the
 * page is blank, like a scan without OCR. Cross-reference offsets are exact.
 */
export function buildPdf(lines: readonly string[], options: PdfOptions = {}): Uint8Array {
  const escape = (line: string) => line.replace(/[\\()]/g, '\\$&');
  const text =
    lines.length === 0
      ? '0.9 g 50 50 500 700 re f'
      : `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map((l) => `(${escape(l)}) '`).join(' ')} ET`;

  let content: Uint8Array = enc(text);
  let encryptEntry = '';
  let trailerId = '';
  if (options.userPassword !== undefined) {
    const id = md5(enc('synthetic-id'));
    const permissions = -64;
    const owner = rc4(md5(padPassword('owner-secret')).slice(0, 5), padPassword(options.userPassword));
    const p = new Uint8Array(4);
    new DataView(p.buffer).setInt32(0, permissions, true);
    const fileKey = md5(concat([padPassword(options.userPassword), owner, p, id])).slice(0, 5);
    const user = rc4(fileKey, PAD);
    // Object 4 is the content stream, generation 0.
    const objectKey = md5(concat([fileKey, Uint8Array.from([4, 0, 0, 0, 0])])).slice(0, 10);
    content = rc4(objectKey, content);
    encryptEntry = `/Encrypt << /Filter /Standard /V 1 /R 2 /O <${hex(owner)}> /U <${hex(user)}> /P ${permissions} >>`;
    trailerId = `/ID [<${hex(id)}> <${hex(id)}>]`;
  }

  // Objects 1-5 are fixed (catalog, page tree, first page, content, font);
  // extra pages are objects 6... that share the same content and font.
  const pageCount = Math.max(1, options.pages ?? 1);
  const pageObject = enc(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
  );
  const extraPages = Array.from({ length: pageCount - 1 }, () => pageObject);
  const kids = ['3 0 R', ...extraPages.map((_, index) => `${index + 6} 0 R`)].join(' ');
  const objects: Uint8Array[] = [
    enc('<< /Type /Catalog /Pages 2 0 R >>'),
    enc(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`),
    pageObject,
    concat([enc(`<< /Length ${content.length} >>\nstream\n`), content, enc('\nendstream')]),
    enc('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    ...extraPages,
  ];
  const parts: Uint8Array[] = [enc('%PDF-1.4\n')];
  const offsets: number[] = [];
  let length = parts[0]!.length;
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = concat([enc(`${index + 1} 0 obj\n`), body, enc('\nendobj\n')]);
    parts.push(chunk);
    length += chunk.length;
  });
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`),
  ].join('');
  parts.push(
    enc(xref),
    enc(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${encryptEntry} ${trailerId} >>\nstartxref\n${length}\n%%EOF\n`),
  );
  return concat(parts);
}

/** A minimal DOCX (a zip) with one paragraph per entry of `paragraphs`. */
export async function buildDocx(paragraphs: readonly string[]): Promise<Uint8Array> {
  const xmlEscape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(p)}</w:t></w:r></w:p>`)
    .join('');
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'uint8array' });
}
