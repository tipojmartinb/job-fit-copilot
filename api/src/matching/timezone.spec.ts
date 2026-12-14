import { offsetDistanceMinutes, parseTimezone } from './timezone.js';

const window = (min: number, max = min) => ({
  minOffsetMinutes: min,
  maxOffsetMinutes: max,
});

describe('parseTimezone', () => {
  it.each<[string, number, number]>([
    // US abbreviations (standard time unless the text says daylight)
    ['EST business hours', -300, -300],
    ['EDT', -240, -240],
    ['ET', -300, -300],
    ['CST', -360, -360],
    ['CDT', -300, -300],
    ['CT', -360, -360],
    ['MST', -420, -420],
    ['MDT', -360, -360],
    ['MT', -420, -420],
    ['PST', -480, -480],
    ['PDT', -420, -420],
    ['PT', -480, -480],
    // Spelled out
    ['Eastern Time', -300, -300],
    ['US Eastern hours', -300, -300],
    ['Eastern Standard Time', -300, -300],
    ['Eastern Daylight Time', -240, -240],
    ['Central Time', -360, -360],
    ['Mountain Time', -420, -420],
    ['Pacific Time', -480, -480],
    ['Pacific Daylight Time', -420, -420],
    // Cities and Europe
    ['Mexico City', -360, -360],
    ['Mexico City time (CST)', -360, -360],
    ['Buenos Aires', -180, -180],
    ['ART', -180, -180],
    ['CET', 60, 60],
    ['CEST', 120, 120],
    ['EET', 120, 120],
    ['Central European Time', 60, 60],
    ['Europe CET hours', 60, 60],
    // UTC / GMT with offsets
    ['UTC', 0, 0],
    ['GMT', 0, 0],
    ['UTC-3', -180, -180],
    ['UTC+2', 120, 120],
    ['UTC +2', 120, 120],
    ['GMT-5', -300, -300],
    ['GMT-05:00', -300, -300],
    ['UTC+5:30', 330, 330],
    ['UTC+0530', 330, 330],
    ['utc-3', -180, -180],
    ['UTC\u22123', -180, -180],
    ['UTC\u20133', -180, -180],
    ['UTC-12', -720, -720],
    ['UTC+14', 840, 840],
    // Several zones form a window
    ['EST to PST', -480, -300],
    ['PST or EST', -480, -300],
    ['UTC-5 to UTC-3', -300, -180],
    ['overlap with EST and CST hours', -360, -300],
    ['EST/EDT', -300, -240],
  ])('parses %j', (text, min, max) => {
    expect(parseTimezone(text)).toEqual(window(min, max));
  });

  it.each([
    ['flexible hours'],
    ['overlap with the team'],
    ['IST'],
    ['BST'],
    ['best effort, forest hours'],
    ['PTO and CTO'],
    ['UTC+99'],
    ['UTC+15'],
    ['UTC-3:75'],
    ['est'],
    ['no estimate'],
    ['\u{1F680}\u{1F680}'],
    [''],
    ['   '],
  ])('returns null for %j', (text) => {
    expect(parseTimezone(text)).toBeNull();
  });

  it('ignores an invalid UTC offset instead of reading it as plain UTC', () => {
    expect(parseTimezone('UTC+99')).toBeNull();
    expect(parseTimezone('UTC+99 or EST')).toEqual(window(-300));
  });

  it('does not throw on very long or odd input', () => {
    expect(() => parseTimezone('x'.repeat(100_000))).not.toThrow();
    expect(() => parseTimezone('UTC+'.repeat(5_000))).not.toThrow();
    expect(() => parseTimezone('\0\n\t\\ (((')).not.toThrow();
    expect(parseTimezone('x'.repeat(100_000))).toBeNull();
  });
});

describe('offsetDistanceMinutes', () => {
  it('is the absolute difference to a single offset', () => {
    expect(offsetDistanceMinutes(window(-300), -180)).toBe(120);
    expect(offsetDistanceMinutes(window(-180), -300)).toBe(120);
    expect(offsetDistanceMinutes(window(-180), -180)).toBe(0);
  });

  it('is 0 inside a window and the distance to the nearest edge outside it', () => {
    const eastToPacific = window(-480, -300);
    expect(offsetDistanceMinutes(eastToPacific, -360)).toBe(0);
    expect(offsetDistanceMinutes(eastToPacific, -300)).toBe(0);
    expect(offsetDistanceMinutes(eastToPacific, -180)).toBe(120);
    expect(offsetDistanceMinutes(eastToPacific, -600)).toBe(120);
  });
});
