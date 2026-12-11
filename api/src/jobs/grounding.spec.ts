import { groundRequirements, normalizeForGrounding } from './grounding.js';
import type { JobRequirements } from './job-requirements.schema.js';
import { validRequirements } from '../../test/support/valid-requirements.js';

type Requirement = JobRequirements['requirements'][number];

function req(name: string, quote: string): Requirement {
  return {
    category: 'other',
    name,
    importance: 'required',
    minYears: null,
    quote,
  };
}

describe('normalizeForGrounding', () => {
  it('lowercases and collapses whitespace and line breaks', () => {
    expect(normalizeForGrounding('  Strong \n\t  NestJS   skills ')).toBe(
      'strong nestjs skills',
    );
  });

  it('treats typographic quotes and dashes like their ASCII forms', () => {
    expect(normalizeForGrounding('You’ll “own” it — fully')).toBe(
      normalizeForGrounding('You\'ll "own" it - fully'),
    );
  });
});

describe('groundRequirements', () => {
  const posting =
    'We need\n  6+ years of   experience with Node.js.\nPostgres is a plus.';

  it('keeps requirements whose quote appears in the posting (whitespace and case insensitive)', () => {
    const kept = req('Node.js', '6+ YEARS of experience with node.js');
    const result = groundRequirements(
      validRequirements({ requirements: [kept] }),
      posting,
    );

    expect(result.requirements.requirements).toEqual([kept]);
    expect(result.droppedUngrounded).toBe(0);
  });

  it('drops requirements with a hallucinated quote and counts them', () => {
    const good = req('Postgres', 'Postgres is a plus');
    const bad = req('Kubernetes', 'deep Kubernetes expertise');
    const result = groundRequirements(
      validRequirements({ requirements: [bad, good] }),
      posting,
    );

    expect(result.requirements.requirements).toEqual([good]);
    expect(result.droppedUngrounded).toBe(1);
  });

  it('drops requirements whose quote is only whitespace', () => {
    const result = groundRequirements(
      validRequirements({ requirements: [req('X', '   ')] }),
      posting,
    );

    expect(result.requirements.requirements).toEqual([]);
    expect(result.droppedUngrounded).toBe(1);
  });

  it('does not mutate its input and keeps the other fields', () => {
    const input = validRequirements({
      requirements: [req('Kubernetes', 'not in the posting')],
    });
    const result = groundRequirements(input, posting);

    expect(input.requirements).toHaveLength(1);
    expect(result.requirements.title).toBe(input.title);
    expect(result.requirements.location).toEqual(input.location);
  });
});
