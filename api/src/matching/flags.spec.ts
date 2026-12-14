import { computeFlags, type CandidateAttributes } from './flags.js';
import { validRequirements } from '../../test/support/valid-requirements.js';
import type { JobRequirements } from '../jobs/job-requirements.schema.js';

const AR: CandidateAttributes = {
  countryCode: 'AR',
  authorizedCountries: ['AR'],
  utcOffsetMinutes: -180,
};
const UNKNOWN: CandidateAttributes = {
  countryCode: null,
  authorizedCountries: [],
  utcOffsetMinutes: null,
};

const job = (
  patch: {
    usOnly?: boolean | null;
    notes?: string | null;
    required?: boolean | null;
    country?: string | null;
    sponsorshipOffered?: boolean | null;
    timezone?: string | null;
  } = {},
): JobRequirements => {
  const base = validRequirements();
  return {
    ...base,
    location: {
      allowedRegions: [],
      usOnly: patch.usOnly ?? null,
      notes: patch.notes ?? null,
    },
    workAuthorization: {
      required: patch.required ?? null,
      country: patch.country ?? null,
      sponsorshipOffered: patch.sponsorshipOffered ?? null,
    },
    timezone: patch.timezone ?? null,
  };
};

const codes = (flags: { code: string; severity: string }[]) =>
  flags.map((f) => `${f.code}:${f.severity}`);

describe('computeFlags', () => {
  it('returns no flags for a job with no restrictions', () => {
    expect(computeFlags(job(), AR)).toEqual([]);
    expect(computeFlags(job({ usOnly: false, required: false }), AR)).toEqual(
      [],
    );
    expect(computeFlags(job(), UNKNOWN)).toEqual([]);
  });

  describe('us_only', () => {
    it('is a blocker when the candidate is neither in nor authorized for the US', () => {
      const flags = computeFlags(
        job({ usOnly: true, notes: 'Remote within the US' }),
        AR,
      );

      expect(flags).toHaveLength(1);
      expect(flags[0]).toMatchObject({ code: 'us_only', severity: 'blocker' });
      expect(flags[0]!.message).toEqual(expect.any(String));
      expect(flags[0]!.source).toContain('usOnly');
      expect(flags[0]!.source).toContain('true');
      expect(flags[0]!.source).toContain('Remote within the US');
    });

    it('does not flag a candidate located in the US', () => {
      expect(
        computeFlags(job({ usOnly: true }), {
          countryCode: 'US',
          authorizedCountries: [],
          utcOffsetMinutes: -300,
        }),
      ).toEqual([]);
    });

    it('does not flag a candidate authorized for the US while living elsewhere', () => {
      expect(
        computeFlags(job({ usOnly: true }), {
          countryCode: 'AR',
          authorizedCountries: ['AR', 'us'],
          utcOffsetMinutes: -180,
        }),
      ).toEqual([]);
    });

    it('treats a known country with no authorizations as not authorized', () => {
      const flags = computeFlags(job({ usOnly: true }), {
        countryCode: 'AR',
        authorizedCountries: [],
        utcOffsetMinutes: null,
      });
      expect(codes(flags)).toEqual(['us_only:blocker']);
    });

    it('treats a missing authorized list like an empty one', () => {
      const flags = computeFlags(job({ usOnly: true }), {
        countryCode: 'AR',
        authorizedCountries: null,
        utcOffsetMinutes: null,
      });
      expect(codes(flags)).toEqual(['us_only:blocker']);
    });

    it('is not raised for usOnly false or null', () => {
      expect(computeFlags(job({ usOnly: false }), AR)).toEqual([]);
      expect(computeFlags(job({ usOnly: null }), AR)).toEqual([]);
    });
  });

  describe('work_authorization', () => {
    it.each([
      'United States',
      'US',
      'USA',
      'U.S.',
      'the United States',
      'united states of america',
    ])(
      'is a blocker when %j authorization is required and the candidate lacks it',
      (country) => {
        const flags = computeFlags(job({ required: true, country }), AR);

        expect(codes(flags)).toEqual(['work_authorization:blocker']);
        expect(flags[0]!.source).toContain('required');
        expect(flags[0]!.source).toContain(country);
      },
    );

    it('is a warning when the employer offers sponsorship', () => {
      const flags = computeFlags(
        job({ required: true, country: 'US', sponsorshipOffered: true }),
        AR,
      );
      expect(codes(flags)).toEqual(['work_authorization:warning']);
      expect(flags[0]!.source).toContain('sponsorshipOffered');
    });

    it('stays a blocker when sponsorship is explicitly not offered or not stated', () => {
      expect(
        codes(
          computeFlags(
            job({ required: true, country: 'US', sponsorshipOffered: false }),
            AR,
          ),
        ),
      ).toEqual(['work_authorization:blocker']);
      expect(
        codes(
          computeFlags(
            job({ required: true, country: 'US', sponsorshipOffered: null }),
            AR,
          ),
        ),
      ).toEqual(['work_authorization:blocker']);
    });

    it('does not flag a candidate authorized in the required country, in any spelling', () => {
      expect(
        computeFlags(job({ required: true, country: 'Argentina' }), AR),
      ).toEqual([]);
      expect(computeFlags(job({ required: true, country: 'ar' }), AR)).toEqual(
        [],
      );
      expect(
        computeFlags(job({ required: true, country: 'United States' }), {
          countryCode: 'AR',
          authorizedCountries: ['US'],
          utcOffsetMinutes: null,
        }),
      ).toEqual([]);
    });

    it('counts living in the country as authorization', () => {
      expect(
        computeFlags(job({ required: true, country: 'Argentina' }), {
          countryCode: 'AR',
          authorizedCountries: [],
          utcOffsetMinutes: null,
        }),
      ).toEqual([]);
    });

    it('is not raised when authorization is not required', () => {
      expect(computeFlags(job({ required: false, country: 'US' }), AR)).toEqual(
        [],
      );
      expect(computeFlags(job({ required: null, country: 'US' }), AR)).toEqual(
        [],
      );
    });

    it('warns instead of guessing when the posting names no country', () => {
      const flags = computeFlags(job({ required: true, country: null }), AR);
      expect(codes(flags)).toEqual(['work_authorization:warning']);
      expect(flags[0]!.message).toMatch(/country/i);
    });

    it('warns instead of guessing when the country is not recognized', () => {
      const flags = computeFlags(
        job({ required: true, country: 'Narnia' }),
        AR,
      );
      expect(codes(flags)).toEqual(['work_authorization:warning']);
      expect(flags[0]!.source).toContain('Narnia');
    });

    it('raises both us_only and work_authorization for a US-only job needing authorization', () => {
      const flags = computeFlags(
        job({ usOnly: true, required: true, country: 'United States' }),
        AR,
      );
      expect(codes(flags)).toEqual([
        'us_only:blocker',
        'work_authorization:blocker',
      ]);
    });
  });

  describe('timezone_overlap', () => {
    it.each<[string, number | null, string[]]>([
      // candidate is UTC-3 (-180)
      ['UTC-3', -180, []],
      ['UTC-4', -180, []],
      ['UTC-2', -180, []],
      ['UTC-1:01', -180, []], // 119 minutes: below the info threshold
      ['UTC-1', -180, ['timezone_overlap:info']], // exactly 2h
      ['UTC-5', -180, ['timezone_overlap:info']],
      ['EST business hours', -180, ['timezone_overlap:info']],
      ['UTC+0:59', -180, ['timezone_overlap:info']], // 239 minutes
      ['UTC+1', -180, ['timezone_overlap:warning']], // exactly 4h
      ['CST', -180, ['timezone_overlap:info']], // 3h
      ['MST', -180, ['timezone_overlap:warning']], // 4h
      ['PST', -180, ['timezone_overlap:warning']],
      ['CET', -180, ['timezone_overlap:warning']],
      ['UTC', -180, ['timezone_overlap:info']], // 3h
      ['Mexico City', -180, ['timezone_overlap:info']],
      ['EDT', -180, []], // 1h
      ['EST to PST', -180, ['timezone_overlap:info']], // nearest edge of the window
      ['PST or MST', -180, ['timezone_overlap:warning']],
      ['EST to PST', -400, []], // inside the window
      ['EST', null, ['candidate_profile_incomplete:info']],
    ])(
      'timezone %j with candidate offset %s gives %j',
      (timezone, utc, expected) => {
        const candidate: CandidateAttributes = { ...AR, utcOffsetMinutes: utc };

        expect(codes(computeFlags(job({ timezone }), candidate))).toEqual(
          expected,
        );
      },
    );

    it('quotes the job timezone text and the distance', () => {
      const [flag] = computeFlags(job({ timezone: 'EST business hours' }), AR);

      expect(flag!.source).toBe('timezone: "EST business hours"');
      expect(flag!.message).toContain('2');
      expect(flag!.message).toContain('UTC-03:00');
    });

    it('is distance-symmetric (candidate east of the job zone)', () => {
      const east: CandidateAttributes = { ...AR, utcOffsetMinutes: 120 };
      expect(codes(computeFlags(job({ timezone: 'UTC+0' }), east))).toEqual([
        'timezone_overlap:info',
      ]);
      expect(codes(computeFlags(job({ timezone: 'UTC-3' }), east))).toEqual([
        'timezone_overlap:warning',
      ]);
    });

    it('emits timezone_unparsed (info) when text exists but cannot be parsed', () => {
      const flags = computeFlags(job({ timezone: 'flexible hours' }), AR);

      expect(codes(flags)).toEqual(['timezone_unparsed:info']);
      expect(flags[0]!.source).toBe('timezone: "flexible hours"');
    });

    it('does not ask for the candidate offset when the text cannot be parsed', () => {
      expect(
        codes(computeFlags(job({ timezone: 'flexible hours' }), UNKNOWN)),
      ).toEqual(['timezone_unparsed:info']);
    });

    it('emits nothing for a missing or blank timezone', () => {
      expect(computeFlags(job({ timezone: null }), AR)).toEqual([]);
      expect(computeFlags(job({ timezone: '' }), AR)).toEqual([]);
      expect(computeFlags(job({ timezone: '   ' }), AR)).toEqual([]);
    });

    it('never throws on odd text', () => {
      for (const timezone of [
        'x'.repeat(50_000),
        'UTC+',
        '\0',
        '\u{1F680} EST \u{1F680}',
        'UTC+99',
      ]) {
        expect(() => computeFlags(job({ timezone }), AR)).not.toThrow();
      }
    });
  });

  describe('candidate_profile_incomplete', () => {
    it('is raised instead of us_only when the candidate country is unknown', () => {
      const flags = computeFlags(job({ usOnly: true }), UNKNOWN);

      expect(codes(flags)).toEqual(['candidate_profile_incomplete:info']);
      expect(flags[0]!.message).toMatch(/country/i);
      expect(flags[0]!.source).toContain('usOnly');
    });

    it('is raised instead of work_authorization when the candidate country is unknown', () => {
      const flags = computeFlags(
        job({ required: true, country: 'United States' }),
        UNKNOWN,
      );

      expect(codes(flags)).toEqual(['candidate_profile_incomplete:info']);
      expect(flags[0]!.source).toContain('United States');
    });

    it('is raised instead of timezone_overlap when the candidate offset is unknown', () => {
      const flags = computeFlags(job({ timezone: 'EST' }), {
        ...AR,
        utcOffsetMinutes: null,
      });

      expect(codes(flags)).toEqual(['candidate_profile_incomplete:info']);
      expect(flags[0]!.message).toMatch(/offset|time ?zone/i);
    });

    it('is raised once per rule the job triggers and the candidate cannot answer', () => {
      const flags = computeFlags(
        job({ usOnly: true, timezone: 'PST' }),
        UNKNOWN,
      );
      expect(codes(flags)).toEqual([
        'candidate_profile_incomplete:info',
        'candidate_profile_incomplete:info',
      ]);
    });

    it('is not raised when the job triggers no rule', () => {
      expect(computeFlags(job(), UNKNOWN)).toEqual([]);
    });

    it('is not raised when only an authorized country is known', () => {
      expect(
        computeFlags(job({ usOnly: true }), {
          countryCode: null,
          authorizedCountries: ['US'],
          utcOffsetMinutes: null,
        }),
      ).toEqual([]);
    });
  });

  it('keeps a stable order: us_only, work_authorization, then timezone', () => {
    const flags = computeFlags(
      job({
        usOnly: true,
        required: true,
        country: 'US',
        timezone: 'PST',
      }),
      AR,
    );
    expect(codes(flags)).toEqual([
      'us_only:blocker',
      'work_authorization:blocker',
      'timezone_overlap:warning',
    ]);
  });

  it('does not mutate its inputs', () => {
    const requirements = job({ usOnly: true, timezone: 'EST' });
    const snapshot = structuredClone(requirements);
    const candidate = structuredClone(AR);
    computeFlags(requirements, candidate);
    expect(requirements).toEqual(snapshot);
    expect(candidate).toEqual(AR);
  });
});
