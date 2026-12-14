import {
  SYNTHETIC_CV_TEXT,
  SYNTHETIC_PII,
  SYNTHETIC_REDACT_TERMS,
} from '../../test/support/synthetic-cv.js';
import { redact } from './pii-redactor.js';

const out = (text: string, terms?: string[]) =>
  redact(text, terms === undefined ? {} : { terms }).text;

describe('redact: emails', () => {
  it.each([
    ['plain', 'Write to jane.doe@example.com today', 'Write to [EMAIL] today'],
    ['plus tag', 'a+b@sub.example.co.uk.', '[EMAIL].'],
    ['accents', 'josé.pérez@ejemplo.com', '[EMAIL]'],
    ['uppercase', 'JANE@EXAMPLE.COM', '[EMAIL]'],
    ['in parentheses', '(jane@example.com)', '([EMAIL])'],
  ])('%s', (_label, input, expected) => {
    expect(out(input)).toBe(expected);
  });

  it('counts each email', () => {
    const result = redact('a@b.com and c@d.org');
    expect(result.counts).toEqual({ email: 2, phone: 0, url: 0, term: 0 });
  });
});

describe('redact: URLs', () => {
  it.each([
    ['https', 'see https://example.com/a/b?x=1#y now', 'see [URL] now'],
    ['http with trailing dot', 'Site: http://example.org.', 'Site: [URL].'],
    ['www', 'www.example.com/portfolio', '[URL]'],
    ['linkedin without scheme', 'linkedin.com/in/jane-doe', '[URL]'],
    ['github without scheme', 'github.com/jane-doe/repo', '[URL]'],
    ['bare domain', 'my site is janedoe.dev ok', 'my site is [URL] ok'],
    ['in parentheses', '(https://example.com/x)', '([URL])'],
  ])('%s', (_label, input, expected) => {
    expect(out(input)).toBe(expected);
  });

  it('keeps technology names that look like domains', () => {
    for (const text of [
      'Node.js',
      'Vue.js and Next.js',
      'ASP.NET Core',
      'e.g. Redis',
    ]) {
      expect(out(text)).toBe(text);
    }
  });
});

describe('redact: phones', () => {
  it.each([
    [
      'international with spaces',
      'Call +54 9 11 5555-0142 now',
      'Call [PHONE] now',
    ],
    ['international with dashes', '+1-555-010-0199', '[PHONE]'],
    ['parentheses area code', '(011) 5555-0199', '[PHONE]'],
    ['plus with parentheses', '+1 (555) 010-0199', '[PHONE]'],
    ['local with a dash', 'tel 5555-0199 fin', 'tel [PHONE] fin'],
    ['dots', '555.010.0199', '[PHONE]'],
    ['compact international', '+541155550142', '[PHONE]'],
    ['compact local', '1155550142', '[PHONE]'],
    ['after a label', 'Phone:+44 20 7946 0958.', 'Phone:[PHONE].'],
  ])('%s', (_label, input, expected) => {
    expect(out(input)).toBe(expected);
  });

  it.each([
    'Jan 2021 – Mar 2025',
    '2021 – 2025',
    '2021 - 2025',
    '2021-2025',
    '2019 2020 2021',
    'Node 22.6',
    'Node.js 22.6.0',
    '15+ years of experience',
    'vectors of 3072 dimensions',
    'Spring Boot 3.2.1 2024 2025',
    '12-03-2021',
    '2021-03-12',
    'processing about 2 million messages',
    'up to 300k members',
    'cut deploys from 40 to 8 minutes',
    'ISO 27001',
    'scaling to 1000000 requests',
    'version 3.141592653',
  ])('keeps non-phone numbers: %s', (input) => {
    const result = redact(input);
    expect(result.text).toBe(input);
    expect(result.counts.phone).toBe(0);
  });
});

describe('redact: caller terms', () => {
  it('replaces a term case- and accent-insensitively', () => {
    expect(out('Name: José PÉREZ.', ['jose perez'])).toBe('Name: [REDACTED].');
    expect(out('JOSE perez y josé Pérez', ['José Pérez'])).toBe(
      '[REDACTED] y [REDACTED]',
    );
  });

  it('matches a term across different whitespace', () => {
    expect(out('Calle   Falsa\n123', ['Calle Falsa 123'])).toBe('[REDACTED]');
  });

  it('does not match inside longer words', () => {
    expect(out('Ana works on Analytics', ['ana'])).toBe(
      '[REDACTED] works on Analytics',
    );
  });

  it('ignores empty and blank terms', () => {
    expect(out('nothing changes', ['', '   '])).toBe('nothing changes');
  });

  it('handles overlapping terms as one redaction', () => {
    const result = redact('Alex Example Smith', {
      terms: ['Alex Example', 'Example Smith'],
    });
    expect(result.text).toBe('[REDACTED]');
    expect(result.counts.term).toBe(1);
  });

  it('treats regex characters in terms literally', () => {
    expect(out('id (a+b)* here', ['(a+b)*'])).toBe('id [REDACTED] here');
  });

  it('redacts terms that contain digits and punctuation', () => {
    expect(out('License LIC-0000-FAKE-99.', ['LIC-0000-FAKE-99'])).toBe(
      'License [REDACTED].',
    );
  });

  it('does not let a term break a phone, an email or a URL', () => {
    const text = 'a@b.com +54 9 11 5555-0142 https://x.dev/alex';
    const result = redact(text, { terms: ['alex', '5555'] });
    expect(result.text).toBe('[EMAIL] [PHONE] [URL]');
  });

  it('counts per type and never returns the redacted values', () => {
    const result = redact('Ann a@b.com +1 (555) 010-0199 https://x.dev', {
      terms: ['Ann'],
    });
    expect(result.counts).toEqual({ email: 1, phone: 1, url: 1, term: 1 });
    expect(JSON.stringify(result.counts)).not.toMatch(/Ann|a@b|555/);
  });
});

describe('redact: properties', () => {
  const samples = [
    SYNTHETIC_CV_TEXT,
    'a@b.com +1 (555) 010-0199 https://x.dev Ann 2021-2025',
    'Ana works on Analytics at ana@x.org',
    '',
    '[EMAIL] [PHONE] [URL] [REDACTED]',
  ];

  it.each(samples.map((s, i) => [i, s] as const))(
    'is idempotent (sample %i)',
    (_i, text) => {
      const options = { terms: [...SYNTHETIC_REDACT_TERMS, 'ana'] };
      const once = redact(text, options);
      const twice = redact(once.text, options);
      expect(twice.text).toBe(once.text);
      expect(twice.counts).toEqual({ email: 0, phone: 0, url: 0, term: 0 });
    },
  );

  it('does not re-redact its own placeholders even if a term matches them', () => {
    const once = redact('a@b.com', { terms: ['email'] });
    expect(once.text).toBe('[EMAIL]');
    expect(redact(once.text, { terms: ['email'] }).text).toBe('[EMAIL]');
  });

  it('leaves text without PII untouched', () => {
    const text = 'Designed an event-driven pipeline on RabbitMQ (v3.13).';
    expect(redact(text)).toEqual({
      text,
      counts: { email: 0, phone: 0, url: 0, term: 0 },
    });
  });

  it('removes every synthetic PII string from the synthetic CV', () => {
    const { text, counts } = redact(SYNTHETIC_CV_TEXT, {
      terms: SYNTHETIC_REDACT_TERMS,
    });
    for (const secret of SYNTHETIC_PII) {
      expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
    }
    expect(counts.email).toBe(1);
    expect(counts.phone).toBe(2);
    expect(counts.url).toBe(2);
    expect(counts.term).toBeGreaterThanOrEqual(3);
  });

  it('keeps the employment dates and technical numbers of the synthetic CV', () => {
    const { text } = redact(SYNTHETIC_CV_TEXT, {
      terms: SYNTHETIC_REDACT_TERMS,
    });
    for (const keep of [
      'Jan 2021 – Mar 2025',
      '2008 – 2010',
      '2003 – 2008',
      'Node.js 22.6',
      '12+ years',
      'Java 8',
      'about 2 million messages per day',
    ]) {
      expect(text).toContain(keep);
    }
  });

  it('is linear on long digit runs (no catastrophic backtracking)', () => {
    const started = performance.now();
    redact(`${'1 '.repeat(5000)}x ${'9'.repeat(5000)}!`);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
