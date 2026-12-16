import { expect, test } from 'vitest';
import { readOnFlags, FLAGS_PATH } from './api';
import { fakeFetch, reply } from './board-test-support';
import { COCKPIT_SCREEN_FLAG } from './flags';

test('readOnFlags asks the flags endpoint on the same host', async () => {
  const { fetchFn, calls } = fakeFetch(() => reply(200, {}));
  await readOnFlags(fetchFn);
  expect(calls).toStrictEqual([{ url: FLAGS_PATH, method: 'GET', body: undefined }]);
});

test('a flag the answer sets to true is on', async () => {
  const { fetchFn } = fakeFetch(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }));
  expect(await readOnFlags(fetchFn)).toStrictEqual([COCKPIT_SCREEN_FLAG]);
});

test('a flag the answer sets to anything but JSON true, or leaves out, is off', async () => {
  const { fetchFn } = fakeFetch(() =>
    reply(200, { [COCKPIT_SCREEN_FLAG]: 'true', 'undercurrent-other': 1, 'undercurrent-third': false }),
  );
  expect(await readOnFlags(fetchFn)).toStrictEqual([]);
});

test('an unreachable flags endpoint reads every flag as off', async () => {
  const fetchFn = () => Promise.reject(new TypeError('network down'));
  expect(await readOnFlags(fetchFn)).toStrictEqual([]);
});

test('a status outside 2xx reads every flag as off, even when the body says true', async () => {
  const { fetchFn } = fakeFetch(() => reply(404, { [COCKPIT_SCREEN_FLAG]: true }));
  expect(await readOnFlags(fetchFn)).toStrictEqual([]);
});

test('an answer that is not a JSON object reads every flag as off', async () => {
  const { fetchFn } = fakeFetch(() => reply(200, [COCKPIT_SCREEN_FLAG]));
  expect(await readOnFlags(fetchFn)).toStrictEqual([]);
});
