import { recommend, scoreVerdicts, type VerdictItem } from './scoring.js';

const item = (
  verdict: VerdictItem['verdict'],
  importance: VerdictItem['importance'] = 'required',
): VerdictItem => ({ verdict, importance });

describe('scoreVerdicts', () => {
  it('counts verdicts and scores 100 when everything is covered', () => {
    expect(
      scoreVerdicts([item('covered'), item('covered', 'preferred')]),
    ).toEqual({
      covered: 2,
      partial: 0,
      missing: 0,
      scorePct: 100,
    });
  });

  it('scores 0 when everything is missing', () => {
    expect(
      scoreVerdicts([item('missing'), item('missing', 'preferred')]),
    ).toEqual({
      covered: 0,
      partial: 0,
      missing: 2,
      scorePct: 0,
    });
  });

  it('gives partial half credit', () => {
    expect(scoreVerdicts([item('partial')]).scorePct).toBe(50);
  });

  it('weights required 2 and preferred 1', () => {
    // required covered (2) + preferred missing (0) over weight 3.
    expect(
      scoreVerdicts([item('covered'), item('missing', 'preferred')]).scorePct,
    ).toBe(66.7);
    // required missing (0) + preferred covered (1) over weight 3.
    expect(
      scoreVerdicts([item('missing'), item('covered', 'preferred')]).scorePct,
    ).toBe(33.3);
    // required partial (1) + preferred covered (1) over weight 3.
    expect(
      scoreVerdicts([item('partial'), item('covered', 'preferred')]).scorePct,
    ).toBe(66.7);
  });

  it('rounds to one decimal', () => {
    // 1 covered of 7 equally weighted: 14.2857...
    const items = [
      item('covered'),
      ...Array.from({ length: 6 }, () => item('missing')),
    ];
    expect(scoreVerdicts(items).scorePct).toBe(14.3);
  });

  it('is null without requirements', () => {
    expect(scoreVerdicts([])).toEqual({
      covered: 0,
      partial: 0,
      missing: 0,
      scorePct: null,
    });
  });
});

describe('recommend', () => {
  const flag = (severity: 'blocker' | 'warning' | 'info') => ({ severity });

  it.each<[number | null, ('blocker' | 'warning' | 'info')[], string]>([
    [100, [], 'apply'],
    [75, [], 'apply'],
    [74.9, [], 'apply_with_caveats'],
    [50, [], 'apply_with_caveats'],
    [49.9, [], 'skip'],
    [0, [], 'skip'],
    [49.9, ['warning'], 'apply_with_caveats'],
    [0, ['warning'], 'apply_with_caveats'],
    [80, ['warning'], 'apply'],
    [80, ['info'], 'apply'],
    [49.9, ['info'], 'skip'],
    [100, ['blocker'], 'skip'],
    [100, ['warning', 'blocker', 'info'], 'skip'],
    [null, [], 'skip'],
    [null, ['warning'], 'apply_with_caveats'],
    [null, ['blocker'], 'skip'],
  ])('score %s with flags %j gives %s', (score, severities, expected) => {
    expect(recommend(score, severities.map(flag))).toBe(expected);
  });
});
