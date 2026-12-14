import {
  SYNTHETIC_CV_TEXT,
  SYNTHETIC_REDACT_TERMS,
} from '../../test/support/synthetic-cv.js';
import { chunkCv, MAX_CHUNK_CHARS, MIN_CHUNK_CHARS } from './cv-chunker.js';
import { redact } from './pii-redactor.js';

const redactedCv = redact(SYNTHETIC_CV_TEXT, {
  terms: SYNTHETIC_REDACT_TERMS,
}).text;

describe('chunkCv: sections and entries', () => {
  it('attaches the employment entry header to each of its bullets', () => {
    const chunks = chunkCv(`EXPERIENCE

Acme Corp | Backend Developer | 2020 – 2022
- Built a payments API with NestJS and PostgreSQL for card refunds.
- Reduced p95 latency of the search endpoint by forty percent using caching.

Globex | Engineer | 2018 – 2020
- Maintained the Kubernetes clusters used by every product team.
`);

    expect(chunks).toEqual([
      {
        source: 'Experience — Acme Corp | Backend Developer | 2020 – 2022',
        text: 'Built a payments API with NestJS and PostgreSQL for card refunds.',
      },
      {
        source: 'Experience — Acme Corp | Backend Developer | 2020 – 2022',
        text: 'Reduced p95 latency of the search endpoint by forty percent using caching.',
      },
      {
        source: 'Experience — Globex | Engineer | 2018 – 2020',
        text: 'Maintained the Kubernetes clusters used by every product team.',
      },
    ]);
  });

  it('detects headings case-insensitively and with a trailing colon', () => {
    const chunks = chunkCv(`Summary:
Backend engineer who ships reliable APIs and mentors junior developers.

skills
Languages: TypeScript, JavaScript, Java, Python, SQL and shell scripting

Education
Example University | BSc in Computer Science | 2003 – 2008
`);

    expect(chunks.map((chunk) => chunk.source)).toEqual([
      'Summary',
      'Skills',
      'Education',
    ]);
  });

  it('emits an entry with a header and no bullets as one item', () => {
    const chunks = chunkCv(`EDUCATION
Example University | BSc in Computer Science | 2003 – 2008
`);

    expect(chunks).toEqual([
      {
        source: 'Education',
        text: 'Example University | BSc in Computer Science | 2003 – 2008',
      },
    ]);
  });

  it('treats a long non-bullet line as a paragraph of the entry', () => {
    const paragraph =
      'Led the migration of the billing platform to an event-driven design using Kafka and PostgreSQL.';
    const chunks = chunkCv(`EXPERIENCE
Acme Corp | Tech Lead | 2021 – 2023
${paragraph}
`);

    expect(chunks).toEqual([
      {
        source: 'Experience — Acme Corp | Tech Lead | 2021 – 2023',
        text: paragraph,
      },
    ]);
  });

  it('joins a wrapped bullet continuation into the same item', () => {
    const chunks = chunkCv(`EXPERIENCE
Acme Corp | Developer | 2020 – 2022
- Built a payments API with NestJS and PostgreSQL
  for card refunds and chargebacks.
`);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toBe(
      'Built a payments API with NestJS and PostgreSQL for card refunds and chargebacks.',
    );
  });

  it('accepts other bullet markers', () => {
    const chunks = chunkCv(`COURSES
• Advanced Kubernetes Operations, Example Academy, 2022
* Distributed Systems Design, Example Academy, 2020
1. Event-driven architectures with Kafka, Example Academy, 2019
`);

    expect(chunks.map((chunk) => chunk.text)).toEqual([
      'Advanced Kubernetes Operations, Example Academy, 2022',
      'Distributed Systems Design, Example Academy, 2020',
      'Event-driven architectures with Kafka, Example Academy, 2019',
    ]);
    expect(chunks.every((chunk) => chunk.source === 'Courses')).toBe(true);
  });

  it('keeps text before the first heading as a header item and drops placeholder-only lines', () => {
    const chunks = chunkCv(`[REDACTED]
Senior Backend Engineer
[EMAIL] | [PHONE] | [URL]

SUMMARY
Backend engineer who ships reliable APIs and mentors junior developers.
`);

    expect(chunks).toEqual([
      { source: 'Header', text: 'Senior Backend Engineer' },
      {
        source: 'Summary',
        text: 'Backend engineer who ships reliable APIs and mentors junior developers.',
      },
    ]);
  });

  it('normalizes Windows line endings and extra whitespace', () => {
    const chunks = chunkCv(
      'SUMMARY\r\nBackend   engineer  who ships reliable APIs\r\nand mentors juniors.\r\n',
    );

    expect(chunks).toEqual([
      {
        source: 'Summary',
        text: 'Backend engineer who ships reliable APIs and mentors juniors.',
      },
    ]);
  });

  it('returns nothing for empty or whitespace-only text', () => {
    expect(chunkCv('')).toEqual([]);
    expect(chunkCv('  \n \n\t')).toEqual([]);
  });
});

describe('chunkCv: sizes', () => {
  it('merges fragments shorter than the minimum into a neighbour of the same source', () => {
    const chunks = chunkCv(`SKILLS
Languages: TypeScript, Java
Messaging: RabbitMQ
Infrastructure: Kubernetes, Docker, Terraform, AWS and GCP
`);

    expect(chunks.map((chunk) => chunk.text)).toEqual([
      'Languages: TypeScript, Java Messaging: RabbitMQ',
      'Infrastructure: Kubernetes, Docker, Terraform, AWS and GCP',
    ]);
  });

  it('merges a short last fragment into the previous item', () => {
    const chunks = chunkCv(`EXPERIENCE
Acme Corp | Developer | 2020 – 2022
- Built a payments API with NestJS and PostgreSQL for card refunds.
- Mentored juniors.
`);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toBe(
      'Built a payments API with NestJS and PostgreSQL for card refunds. Mentored juniors.',
    );
  });

  it('never merges fragments of different sources', () => {
    const chunks = chunkCv(`EXPERIENCE
Acme Corp | Developer | 2020 – 2022
- Built an API with NestJS and PostgreSQL for card refunds and more.
Globex | Developer | 2018 – 2020
- Short one.
`);

    expect(chunks.map((chunk) => chunk.source)).toEqual([
      'Experience — Acme Corp | Developer | 2020 – 2022',
      'Experience — Globex | Developer | 2018 – 2020',
    ]);
    expect(chunks[1]!.text).toBe('Short one.');
  });

  it('splits long items on sentence boundaries', () => {
    const sentences = Array.from(
      { length: 30 },
      (_, i) => `Project number ${i} shipped a reliable service to users.`,
    );
    const paragraph = sentences.join(' ');
    const chunks = chunkCv(`SUMMARY\n${paragraph}\n`);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      expect(chunk.text.endsWith('.')).toBe(true);
    }
    // No sentence is lost or cut: the pieces rebuild the paragraph.
    expect(chunks.map((chunk) => chunk.text).join(' ')).toBe(paragraph);
  });

  it('splits a very long sentence without punctuation at word boundaries', () => {
    const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkCv(`SUMMARY\n${words}\n`);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      expect(chunk.text).not.toMatch(/^\s|\s$/);
    }
    expect(chunks.map((chunk) => chunk.text).join(' ')).toBe(words);
  });

  it('drops duplicate items of the same source', () => {
    const bullet =
      '- Built a payments API with NestJS and PostgreSQL for card refunds.';
    const chunks = chunkCv(`EXPERIENCE
Acme Corp | Developer | 2020 – 2022
${bullet}
${bullet.toUpperCase()}
`);

    expect(chunks).toHaveLength(1);
  });

  it('keeps a lone short item that has no neighbour', () => {
    const chunks = chunkCv(`SKILLS
Docker
`);

    expect(chunks).toEqual([{ source: 'Skills', text: 'Docker' }]);
  });
});

describe('chunkCv: synthetic CV', () => {
  const chunks = chunkCv(redactedCv);

  it('is deterministic', () => {
    expect(chunkCv(redactedCv)).toEqual(chunks);
  });

  it('produces self-contained items within the size limits', () => {
    expect(chunks.length).toBeGreaterThanOrEqual(12);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      expect(chunk.text.trim()).toBe(chunk.text);
      expect(chunk.source.trim()).toBe(chunk.source);
      expect(chunk.source).not.toBe('');
    }
    const keys = chunks.map((chunk) => `${chunk.source}\n${chunk.text}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps the company and dates with each bullet', () => {
    const rabbit = chunks.find((chunk) => chunk.text.includes('RabbitMQ'));
    expect(rabbit?.source).toBe(
      'Experience — Northwind Logistics (Fictional Inc.) | Senior Backend Engineer | Jan 2021 – Mar 2025',
    );
    const lambda = chunks.find((chunk) => chunk.text.includes('AWS Lambda'));
    expect(lambda?.source).toContain('Fabrikam Cloud Services');
    expect(lambda?.source).toContain('Mar 2016 – Jan 2018');
    const loyalty = chunks.find((chunk) => chunk.text.includes('loyalty'));
    expect(loyalty?.source).toContain('Contoso Retail');
  });

  it('covers every section and contains no placeholder-only items', () => {
    const sections = new Set(
      chunks.map((chunk) => chunk.source.split(' — ')[0]),
    );
    for (const name of [
      'Summary',
      'Experience',
      'Education',
      'Skills',
      'Courses',
    ]) {
      expect(sections).toContain(name);
    }
    for (const chunk of chunks) {
      expect(chunk.text.replace(/\[[A-Z]+\]|[\s|,]/g, '')).not.toBe('');
    }
  });

  it('keeps every short item at or above the minimum unless it is alone', () => {
    const bySource = Map.groupBy(chunks, (chunk) => chunk.source);
    for (const group of bySource.values()) {
      if (group.length > 1) {
        for (const chunk of group) {
          expect(chunk.text.length).toBeGreaterThanOrEqual(MIN_CHUNK_CHARS);
        }
      }
    }
  });
});
