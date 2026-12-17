import { afterEach, expect, test, vi } from 'vitest';
import { TILES_PATH, checkApplication, type FetchFn } from './api';
import { NO_HEARTBEAT, afterCheck, viewOf, withHeartbeat, type Heartbeat } from './heartbeat';
import type { AvailabilityShown } from './SummaryBar';

const GOOD_AT = '2026-12-16T09:00:00.000Z';

afterEach(() => {
  vi.useRealTimers();
});

function answering(status: number, body: string): FetchFn {
  return () => Promise.resolve(new Response(body, { status }));
}

function pods(state: 'up' | 'down', ready: number): AvailabilityShown {
  return { kind: 'answer', availability: { state, parts: [{ name: 'undercurrent-bff', availableReplicas: ready, specReplicas: 1 }], checkedAt: GOOD_AT } };
}

function afterChecks(...goods: boolean[]): Heartbeat {
  return goods.reduce((state, good, index) => afterCheck(state, good, new Date(Date.parse(GOOD_AT) + index * 30_000)), NO_HEARTBEAT);
}

function stateOf(reading: AvailabilityShown): string {
  return reading.kind === 'answer' ? reading.availability.state : reading.kind;
}

test('a 200 answer with a numeric seq is a good check', async () => {
  expect(await checkApplication(answering(200, '{"seq":7,"tiles":[]}'))).toBe(true);
});

test.each([
  ['a JSON body without seq', answering(200, '{"tiles":[]}')],
  ['the HTML page of the frontend', answering(200, '<!doctype html><title>Undercurrent</title>')],
  ['a seq that is a string', answering(200, '{"seq":"7"}')],
  ['an answer that is not 200', answering(502, '{"seq":7}')],
  ['a refused connection', () => Promise.reject(new TypeError('Failed to fetch'))],
])('%s is a failed check', async (_name, fetchFn) => {
  expect(await checkApplication(fetchFn)).toBe(false);
});

test('a check asks the public tiles route, and fails after 5 seconds with no answer', async () => {
  vi.useFakeTimers();
  const asked: unknown[] = [];
  const result = checkApplication((input) => {
    asked.push(input);
    return new Promise<Response>(() => undefined);
  });
  await vi.advanceTimersByTimeAsync(4_999);
  expect(asked).toStrictEqual([TILES_PATH]);
  await vi.advanceTimersByTimeAsync(1);
  expect(await result).toBe(false);
});

test.each([
  ['no check yet shows none', [], true, 'none'],
  ['a good check shows good', [true], true, 'good'],
  ['one failed check shows failing', [true, false], true, 'failing'],
  ['two failed checks in a row show down', [true, false, false], true, 'down'],
  ['a good check after two failures shows good again', [true, false, false, true], true, 'good'],
  ['a good check between two failures resets the count', [false, true, false], true, 'failing'],
  ['an offline browser shows offline, not down', [true, false, false], false, 'offline'],
])('%s', (_name, goods, online, kind) => {
  expect(viewOf(afterChecks(...goods), online).kind).toBe(kind);
});

test('a failed check keeps the time of the last good check', () => {
  expect(viewOf(afterChecks(true, false), true).lastGoodAt).toBe(GOOD_AT);
});

test.each([
  ['pods up with a good check stay Up', pods('up', 1), [true], true, 'up'],
  ['pods up with one failed check stay Up, since only the small line changes', pods('up', 1), [true, false], true, 'up'],
  ['pods up with two failed checks show Down', pods('up', 1), [true, false, false], true, 'down'],
  ['pods up with no check yet show Cannot tell, never Up', pods('up', 1), [], true, 'cannot-tell'],
  ['pods up with a first check failed and no good check ever show Cannot tell', pods('up', 1), [false], true, 'cannot-tell'],
  ['pods up in an offline browser show Cannot tell, not Down', pods('up', 1), [true, false, false], false, 'cannot-tell'],
  ['pods that are down stay Down with a good check', pods('down', 0), [true], true, 'down'],
  ['pods that are down show Down with no check yet, since a known bad state outranks a missing one', pods('down', 0), [], true, 'down'],
  ['pods that are down show Down with a first check that failed', pods('down', 0), [false], true, 'down'],
  ['pods that are down in an offline browser show Cannot tell, not Down', pods('down', 0), [], false, 'cannot-tell'],
  ['pods that cannot be read never become Up with a good check', { kind: 'sign-in' }, [true], true, 'sign-in'],
] as const)('%s', (_name, reading, goods, online, state) => {
  expect(stateOf(withHeartbeat(reading, viewOf(afterChecks(...goods), online)))).toBe(state);
});
