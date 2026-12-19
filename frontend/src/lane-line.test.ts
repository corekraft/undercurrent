import { expect, test } from 'vitest';
import { laneLine, type LaneRecord } from './lane-line';

const NOW = new Date('2026-12-16T09:00:00Z');
const FRESH_LANE: LaneRecord = {
  working: 4,
  blocked: 1,
  spendTodayUsd: 12.4,
  asOf: '2026-12-16T08:55:00Z',
};

function laneWith(overrides: Partial<LaneRecord>): LaneRecord {
  return { ...FRESH_LANE, ...overrides };
}

test('a fresh lane gives its working, blocked and spend parts, none grey', () => {
  expect(laneLine(FRESH_LANE, NOW)).toStrictEqual([
    { text: '4 working', grey: false },
    { text: '1 blocked', grey: false },
    { text: '$12 today', grey: false },
  ]);
});

test('the parts of a fresh lane join with a middle dot into one line', () => {
  const joined = laneLine(FRESH_LANE, NOW)
    .map((part) => part.text)
    .join(' · ');
  expect(joined).toBe('4 working · 1 blocked · $12 today');
});

test('spend rounds to the nearest whole dollar, and zero spend still shows', () => {
  expect(laneLine(laneWith({ spendTodayUsd: 12.6 }), NOW)).toStrictEqual([
    { text: '4 working', grey: false },
    { text: '1 blocked', grey: false },
    { text: '$13 today', grey: false },
  ]);
  expect(laneLine(laneWith({ spendTodayUsd: 0 }), NOW).at(2)).toStrictEqual({
    text: '$0 today',
    grey: false,
  });
});

test('a missing lane gives one grey part that reads no lane data', () => {
  expect(laneLine(null, NOW)).toStrictEqual([{ text: 'no lane data', grey: true }]);
});

test('a reading of exactly sixty minutes is fresh, so its lane is not grey', () => {
  expect(laneLine(laneWith({ asOf: '2026-12-16T08:00:00Z' }), NOW)).toStrictEqual([
    { text: '4 working', grey: false },
    { text: '1 blocked', grey: false },
    { text: '$12 today', grey: false },
  ]);
});

test('a reading of sixty minutes and one second is stale, so all three parts are grey', () => {
  expect(laneLine(laneWith({ asOf: '2026-12-16T07:59:59Z' }), NOW)).toStrictEqual([
    { text: '4 working', grey: true },
    { text: '1 blocked', grey: true },
    { text: '$12 today', grey: true },
  ]);
});

test('a reading that is not a date greys all three parts', () => {
  expect(laneLine(laneWith({ asOf: 'not a date' }), NOW)).toStrictEqual([
    { text: '4 working', grey: true },
    { text: '1 blocked', grey: true },
    { text: '$12 today', grey: true },
  ]);
});

test('a fresh lane with no spend reading greys only the spend part, which says spend not measured', () => {
  expect(laneLine(laneWith({ spendTodayUsd: null }), NOW)).toStrictEqual([
    { text: '4 working', grey: false },
    { text: '1 blocked', grey: false },
    { text: 'spend not measured', grey: true },
  ]);
});

test('a stale lane with no spend reading greys all three parts, and the spend part says spend not measured', () => {
  expect(laneLine(laneWith({ spendTodayUsd: null, asOf: '2026-12-16T07:00:00Z' }), NOW)).toStrictEqual([
    { text: '4 working', grey: true },
    { text: '1 blocked', grey: true },
    { text: 'spend not measured', grey: true },
  ]);
});
