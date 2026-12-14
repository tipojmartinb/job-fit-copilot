import { makeFlag, makeRequirement } from '@/test/fixtures';
import { sortFlags, sortRequirements } from './ordering';

describe('sortFlags', () => {
  it('orders blocker, then warning, then info, keeping the original order within a severity', () => {
    const flags = [
      makeFlag({ code: 'timezone_unparsed', severity: 'info', message: 'i1' }),
      makeFlag({ code: 'timezone_overlap', severity: 'warning', message: 'w1' }),
      makeFlag({ code: 'us_only', severity: 'blocker', message: 'b1' }),
      makeFlag({ code: 'timezone_overlap', severity: 'info', message: 'i2' }),
      makeFlag({ code: 'work_authorization', severity: 'blocker', message: 'b2' }),
      makeFlag({ code: 'work_authorization', severity: 'warning', message: 'w2' }),
    ];

    expect(sortFlags(flags).map((flag) => flag.message)).toEqual([
      'b1',
      'b2',
      'w1',
      'w2',
      'i1',
      'i2',
    ]);
  });

  it('does not mutate its input and handles an empty list', () => {
    const flags = [
      makeFlag({ severity: 'info', message: 'i' }),
      makeFlag({ severity: 'blocker', message: 'b' }),
    ];
    const copy = [...flags];

    sortFlags(flags);

    expect(flags).toEqual(copy);
    expect(sortFlags([])).toEqual([]);
  });
});

describe('sortRequirements', () => {
  it('lists required requirements first, then preferred, each in job order', () => {
    const requirements = [
      makeRequirement({ index: 0, name: 'a', importance: 'preferred' }),
      makeRequirement({ index: 1, name: 'b', importance: 'required' }),
      makeRequirement({ index: 2, name: 'c', importance: 'preferred' }),
      makeRequirement({ index: 3, name: 'd', importance: 'required' }),
    ];

    expect(sortRequirements(requirements).map((r) => r.name)).toEqual([
      'b',
      'd',
      'a',
      'c',
    ]);
  });

  it('sorts by index even when the input is shuffled and does not mutate it', () => {
    const requirements = [
      makeRequirement({ index: 2, name: 'c' }),
      makeRequirement({ index: 0, name: 'a' }),
      makeRequirement({ index: 1, name: 'b' }),
    ];
    const copy = [...requirements];

    expect(sortRequirements(requirements).map((r) => r.name)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(requirements).toEqual(copy);
  });
});
