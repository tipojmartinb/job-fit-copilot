import { checkMatchExpectations } from './fixture-checks.js';
import type { Flag } from './flags.js';

const flag = (code: Flag['code'], severity: Flag['severity']): Flag => ({
  code,
  severity,
  message: 'm',
  source: 's',
});

const result = (
  flags: Flag[],
  recommendation: 'apply' | 'apply_with_caveats' | 'skip' = 'apply',
) => ({ flags, summary: { recommendation } });

describe('checkMatchExpectations', () => {
  describe('us-* fixtures', () => {
    it.each(['us_only', 'work_authorization'] as const)(
      'pass with a %s blocker and a skip recommendation',
      (code) => {
        expect(
          checkMatchExpectations(
            'us-only-node-fintech',
            result([flag(code, 'blocker')], 'skip'),
          ),
        ).toEqual([]);
      },
    );

    it('report a missing blocker', () => {
      expect(
        checkMatchExpectations(
          'us-employees-node-typescript',
          result([], 'skip'),
        ),
      ).toEqual([
        expect.stringMatching(/us_only or work_authorization blocker/),
      ]);
    });

    it('report a recommendation other than skip', () => {
      expect(
        checkMatchExpectations(
          'us-only-node-fintech',
          result([flag('us_only', 'blocker')], 'apply'),
        ),
      ).toEqual([expect.stringMatching(/recommendation.*skip.*apply/)]);
    });

    it('ignore blockers of other kinds', () => {
      expect(
        checkMatchExpectations(
          'us-only-node-fintech',
          result([flag('timezone_overlap', 'warning')], 'skip'),
        ),
      ).toHaveLength(1);
    });
  });

  describe('latam-* fixtures', () => {
    it('pass without blockers, whatever the other flags', () => {
      expect(
        checkMatchExpectations(
          'latam-fullstack-react-go',
          result([flag('timezone_overlap', 'warning')]),
        ),
      ).toEqual([]);
    });

    it('report every blocker', () => {
      expect(
        checkMatchExpectations(
          'latam-ai-agents-builder',
          result([flag('us_only', 'blocker')], 'skip'),
        ),
      ).toEqual([expect.stringMatching(/no blocker.*us_only/)]);
    });
  });

  describe('backend-node-est-hours', () => {
    it.each(['info', 'warning'] as const)(
      'passes with a timezone_overlap %s flag and no blocker',
      (severity) => {
        expect(
          checkMatchExpectations(
            'backend-node-est-hours',
            result([flag('timezone_overlap', severity)]),
          ),
        ).toEqual([]);
      },
    );

    it('reports a missing timezone flag and any blocker', () => {
      expect(
        checkMatchExpectations('backend-node-est-hours', result([])),
      ).toEqual([expect.stringMatching(/timezone_overlap/)]);
      expect(
        checkMatchExpectations(
          'backend-node-est-hours',
          result(
            [flag('timezone_overlap', 'info'), flag('us_only', 'blocker')],
            'skip',
          ),
        ),
      ).toEqual([expect.stringMatching(/no blocker/)]);
    });
  });

  it('has no expectations for an unknown fixture name', () => {
    expect(checkMatchExpectations('something-else', result([]))).toEqual([]);
  });
});
