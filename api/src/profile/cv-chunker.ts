/**
 * Splits a plain-text CV into self-contained evidence items. Deterministic
 * and pure. Each item keeps the section and, for employment entries, the
 * entry header (company / role / dates) in `source`, so a bullet like
 * "Ran Kubernetes clusters" is understandable on its own.
 */

export interface CvChunk {
  /** Section, plus the entry header when there is one: "Experience — Acme | Dev | 2020 – 2022". */
  source: string;
  /** One bullet, paragraph, line or entry header. */
  text: string;
}

/** Items shorter than this are merged into a neighbour of the same source. */
export const MIN_CHUNK_CHARS = 40;
/** Items longer than this are split on sentence boundaries. */
export const MAX_CHUNK_CHARS = 700;

const MAX_SOURCE_CHARS = 300;
const SOURCE_SEPARATOR = ' — ';
/** A non-bullet line is an entry header only when short and unpunctuated. */
const MAX_HEADER_LINE_CHARS = 100;

/** `entries`: header lines + bullets; `paragraphs`: wrapped text; `lines`: one item per line. */
type SectionMode = 'entries' | 'paragraphs' | 'lines';

interface SectionKind {
  label: string;
  mode: SectionMode;
}

const SECTION_KINDS: Record<string, SectionKind> = {};
function defineSection(label: string, mode: SectionMode, names: string[]) {
  for (const name of names) SECTION_KINDS[name] = { label, mode };
}
defineSection('Summary', 'paragraphs', [
  'summary',
  'professional summary',
  'career summary',
  'profile',
  'professional profile',
  'about',
  'about me',
  'objective',
  'personal statement',
]);
defineSection('Experience', 'entries', [
  'experience',
  'work experience',
  'professional experience',
  'employment',
  'employment history',
  'work history',
  'career history',
]);
defineSection('Education', 'entries', [
  'education',
  'academic background',
  'education and training',
]);
defineSection('Skills', 'lines', [
  'skills',
  'technical skills',
  'key skills',
  'core skills',
  'core competencies',
  'technologies',
  'tech stack',
]);
defineSection('Projects', 'entries', [
  'projects',
  'personal projects',
  'selected projects',
  'side projects',
  'open source',
]);
defineSection('Courses', 'lines', [
  'courses',
  'training',
  'courses and training',
]);
defineSection('Certifications', 'lines', [
  'certifications',
  'certificates',
  'licenses',
]);
defineSection('Languages', 'lines', ['languages', 'spoken languages']);
defineSection('Other', 'lines', [
  'awards',
  'achievements',
  'interests',
  'publications',
  'volunteering',
]);

const HEADER_SECTION: SectionKind = { label: 'Header', mode: 'lines' };

const BULLET = /^(?:[-•*–·▪◦‣]|\d{1,2}[.)])\s+(.+)$/u;
const PLACEHOLDER = /\[(?:EMAIL|PHONE|URL|REDACTED)\]/g;

function headingOf(line: string): SectionKind | undefined {
  const name = line
    .replace(/[:\s]+$/, '')
    .replace(/\s*&\s*/g, ' and ')
    .toLowerCase();
  return SECTION_KINDS[name];
}

/** True for lines that only hold placeholders and separators ("[EMAIL] | [PHONE]"). */
function isPlaceholderOnly(line: string): boolean {
  return (
    line.includes('[') &&
    line.replace(PLACEHOLDER, '').replace(/[^\p{L}\p{N}]/gu, '') === ''
  );
}

const isHeaderLike = (line: string) =>
  line.length <= MAX_HEADER_LINE_CHARS && !/[.!?]$/.test(line);

const startsLowercase = (line: string) => /^\p{Ll}/u.test(line);

const collapse = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Pass 1: sections, entry headers, bullets and paragraphs. */
function parse(text: string): CvChunk[] {
  const items: CvChunk[] = [];
  let section = HEADER_SECTION;
  let headerLines: string[] = [];
  let bodySeen = false;
  let current: string | null = null;
  let blankBefore = false;

  const source = () => {
    const head =
      headerLines.length === 0
        ? section.label
        : `${section.label}${SOURCE_SEPARATOR}${headerLines.join(' | ')}`;
    return head.slice(0, MAX_SOURCE_CHARS);
  };
  const flushCurrent = () => {
    if (current !== null) items.push({ source: source(), text: current });
    current = null;
  };
  const closeEntry = () => {
    flushCurrent();
    if (headerLines.length > 0 && !bodySeen) {
      items.push({
        source: section.label,
        text: headerLines.join(' | '),
      });
    }
    headerLines = [];
    bodySeen = false;
  };

  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = collapse(rawLine);
    if (line === '') {
      blankBefore = true;
      continue;
    }
    if (isPlaceholderOnly(line)) continue;

    const heading = headingOf(line);
    if (heading !== undefined) {
      closeEntry();
      section = heading;
      blankBefore = false;
      continue;
    }

    const bullet = BULLET.exec(line);
    if (bullet !== null) {
      flushCurrent();
      current = bullet[1]!;
      bodySeen = true;
    } else if (current !== null && !blankBefore && startsLowercase(line)) {
      // A wrapped continuation of the previous bullet or line.
      current += ` ${line}`;
    } else if (section.mode === 'paragraphs') {
      if (current !== null && !blankBefore) current += ` ${line}`;
      else {
        flushCurrent();
        current = line;
      }
      bodySeen = true;
    } else if (section.mode === 'lines') {
      flushCurrent();
      current = line;
      bodySeen = true;
    } else if (isHeaderLike(line)) {
      if (bodySeen || (blankBefore && headerLines.length > 0)) closeEntry();
      headerLines.push(line);
    } else {
      flushCurrent();
      current = line;
      bodySeen = true;
    }
    blankBefore = false;
  }
  closeEntry();
  return items;
}

/** Packs `parts` into pieces of at most MAX_CHUNK_CHARS joined by a space. */
function pack(parts: string[]): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const part of parts) {
    if (piece !== '' && piece.length + 1 + part.length > MAX_CHUNK_CHARS) {
      pieces.push(piece);
      piece = part;
    } else {
      piece = piece === '' ? part : `${piece} ${part}`;
    }
  }
  if (piece !== '') pieces.push(piece);
  return pieces;
}

/** Pass 2: pieces of at most MAX_CHUNK_CHARS, cut on sentence then word boundaries. */
function splitLong(text: string): string[] {
  if (text.length <= MAX_CHUNK_CHARS) return [text];
  const sentences = text
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"'([])/u)
    .flatMap((sentence) =>
      sentence.length <= MAX_CHUNK_CHARS
        ? [sentence]
        : pack(sentence.split(' ')),
    );
  return pack(sentences);
}

/** Pass 3: folds fragments shorter than MIN_CHUNK_CHARS into a same-source neighbour. */
function mergeShort(items: CvChunk[]): CvChunk[] {
  const merged: CvChunk[] = [];
  let carry: CvChunk | null = null;
  const fits = (a: CvChunk, b: CvChunk) =>
    a.source === b.source &&
    a.text.length + 1 + b.text.length <= MAX_CHUNK_CHARS;

  for (const item of items) {
    let current = item;
    if (carry !== null) {
      if (fits(carry, current)) {
        current = {
          source: current.source,
          text: `${carry.text} ${current.text}`,
        };
      } else {
        merged.push(carry);
      }
      carry = null;
    }
    if (current.text.length >= MIN_CHUNK_CHARS) {
      merged.push(current);
      continue;
    }
    const previous = merged[merged.length - 1];
    if (previous !== undefined && fits(previous, current)) {
      previous.text = `${previous.text} ${current.text}`;
    } else {
      carry = current;
    }
  }
  if (carry !== null) merged.push(carry);
  return merged;
}

/** Chunks a plain-text CV (already redacted) into evidence items. */
export function chunkCv(text: string): CvChunk[] {
  const pieces = parse(text).flatMap((item) =>
    splitLong(item.text).map((piece) => ({ source: item.source, text: piece })),
  );
  const seen = new Set<string>();
  return mergeShort(pieces).filter((item) => {
    const key = `${item.source}\n${item.text}`.toLowerCase();
    if (item.text === '' || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
