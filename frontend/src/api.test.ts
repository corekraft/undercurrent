import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  COCKPIT_FILE_PATH,
  COCKPIT_SNAPSHOT_PATH,
  fetchSnapshot,
  needsSignIn,
  postTile,
  readCockpitSnapshot,
  SIGN_IN_TRIED_KEY,
  snapshotLoader,
  type FetchFn,
} from './api';

const COCKPIT_FILE_TEXT = readFileSync(
  join(import.meta.dirname, '..', '..', 'schema', 'fixtures', 'plan-undercurrent.json'),
  'utf8',
);
const REFUSED_COCKPIT_TEXT = COCKPIT_FILE_TEXT.replace('Build the cockpit', 'Build ghp_ the cockpit');

const tile = { x: 1, y: 2, color: 'red' };

beforeEach(() => {
  sessionStorage.clear();
});

function redirectAnswer(): Response {
  return { type: 'opaqueredirect' } as Response;
}

function signedInAnswer(): Response {
  return new Response(JSON.stringify({ signedIn: true }), { status: 200 });
}

function snapshotReply(): Response {
  return new Response(JSON.stringify({ seq: 3, tiles: [tile] }), { status: 200 });
}

function statusReply(status: number): Response {
  return new Response(null, { status });
}

function requestedPaths(fetchFn: ReturnType<typeof vi.fn<FetchFn>>): unknown[] {
  return fetchFn.mock.calls.map(([input]) => input);
}

test('fetching the snapshot returns the seq and the tiles that the reply carries', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(snapshotReply()));
  expect(await fetchSnapshot(fetchFn)).toEqual({ seq: 3, tiles: [tile] });
});

test('fetching the snapshot calls only /api/tiles', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(snapshotReply()));
  await fetchSnapshot(fetchFn);
  expect(requestedPaths(fetchFn)).toEqual(['/api/tiles']);
});

test('the snapshot loader calls only /api/tiles', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(snapshotReply()));
  await snapshotLoader(fetchFn)();
  expect(requestedPaths(fetchFn)).toEqual(['/api/tiles']);
});

function acceptedReply(seq: number): Response {
  return new Response(JSON.stringify({ seq }), { status: 201 });
}

test('posting a tile returns the seq that the answer of the write carries', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(acceptedReply(3)));
  expect(await postTile(fetchFn, tile)).toEqual({ seq: 3 });
});

test('posting a tile calls only /api/tiles', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(acceptedReply(1)));
  await postTile(fetchFn, tile);
  expect(requestedPaths(fetchFn)).toEqual(['/api/tiles']);
});

test('posting a tile sends it as a JSON POST', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(acceptedReply(1)));
  await postTile(fetchFn, tile);
  const init = fetchFn.mock.calls[0]?.[1];
  expect(init?.method).toBe('POST');
  expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  expect(init?.body).toBe(JSON.stringify(tile));
});

test('posting a tile sends the write header with the value 1', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(acceptedReply(1)));
  await postTile(fetchFn, tile);
  const init = fetchFn.mock.calls[0]?.[1];
  expect(new Headers(init?.headers).get('X-Undercurrent-Write')).toBe('1');
});

test('fetching the snapshot rejects a reply with status 500', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(statusReply(500)));
  await expect(fetchSnapshot(fetchFn)).rejects.toThrow('HTTP 500');
});

test('the snapshot loader rejects a reply with status 500', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(statusReply(500)));
  await expect(snapshotLoader(fetchFn)()).rejects.toThrow('HTTP 500');
});

test('posting a tile rejects a reply with status 500', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(statusReply(500)));
  await expect(postTile(fetchFn, tile)).rejects.toThrow('HTTP 500');
});

test('a redirect answer from the whoami request asks for a sign-in', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(redirectAnswer()));
  expect(await needsSignIn(fetchFn, '/')).toBe(true);
});

test('the whoami request is sent once, to /api/whoami, with redirect manual and Accept JSON', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(redirectAnswer()));
  await needsSignIn(fetchFn, '/');
  expect(requestedPaths(fetchFn)).toEqual(['/api/whoami']);
  const init = fetchFn.mock.calls[0]?.[1];
  expect(init?.redirect).toBe('manual');
  expect(new Headers(init?.headers).get('Accept')).toBe('application/json');
});

test('a second redirect answer in the same tab asks for no second sign-in', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(redirectAnswer()));
  expect(await needsSignIn(fetchFn, '/')).toBe(true);
  expect(await needsSignIn(fetchFn, '/')).toBe(false);
});

test('a signed-in answer clears the sign-in mark, so the next redirect answer asks for a sign-in again', async () => {
  const answers = [redirectAnswer(), signedInAnswer(), redirectAnswer()];
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(answers.shift() ?? redirectAnswer()));
  expect(await needsSignIn(fetchFn, '/')).toBe(true);
  expect(await needsSignIn(fetchFn, '/')).toBe(false);
  expect(await needsSignIn(fetchFn, '/')).toBe(true);
});

test('a redirect answer marks the tab in session storage under the sign-in tried key', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(redirectAnswer()));
  await needsSignIn(fetchFn, '/');
  expect(SIGN_IN_TRIED_KEY).toBe('undercurrent.sign-in-tried');
  expect(sessionStorage.getItem(SIGN_IN_TRIED_KEY)).toBe('1');
});

test('the page at /login asks for no sign-in and sends no request', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(redirectAnswer()));
  expect(await needsSignIn(fetchFn, '/login')).toBe(false);
  expect(fetchFn).not.toHaveBeenCalled();
});

test('a whoami request that throws asks for no sign-in', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.reject(new TypeError('network error')));
  expect(await needsSignIn(fetchFn, '/')).toBe(false);
});

test.each([404, 500])('a whoami reply with status %i asks for no sign-in', async (status) => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(statusReply(status)));
  expect(await needsSignIn(fetchFn, '/')).toBe(false);
});

function cockpitFile(text: string): Response {
  return new Response(text, { status: 200 });
}

test('a 404 from the cockpit snapshot route loads the snapshot file, and reads it as file', async () => {
  const fetchFn = vi.fn<FetchFn>()
    .mockResolvedValueOnce(statusReply(404))
    .mockResolvedValueOnce(cockpitFile(COCKPIT_FILE_TEXT));
  expect(await readCockpitSnapshot(fetchFn)).toMatchObject({ kind: 'shown', source: 'file' });
  expect(requestedPaths(fetchFn)).toEqual([COCKPIT_SNAPSHOT_PATH, COCKPIT_FILE_PATH]);
});

test('a 200 from the cockpit snapshot route reads the snapshot as live, and loads no file', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(cockpitFile(COCKPIT_FILE_TEXT)));
  expect(await readCockpitSnapshot(fetchFn)).toMatchObject({ kind: 'shown', source: 'live' });
  expect(requestedPaths(fetchFn)).toEqual([COCKPIT_SNAPSHOT_PATH]);
});

test('a snapshot file that holds a token is refused, and the refusal names the token', async () => {
  const fetchFn = vi.fn<FetchFn>()
    .mockResolvedValueOnce(statusReply(404))
    .mockResolvedValueOnce(cockpitFile(REFUSED_COCKPIT_TEXT));
  const reading = await readCockpitSnapshot(fetchFn);
  if (reading?.kind !== 'refused') throw new Error('the file was not refused');
  expect(reading.message).toContain('holds a token or a private path');
});

test('a status other than 404 from the cockpit snapshot route reads as no snapshot, and loads no file', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.resolve(statusReply(500)));
  expect(await readCockpitSnapshot(fetchFn)).toBeNull();
  expect(requestedPaths(fetchFn)).toEqual([COCKPIT_SNAPSHOT_PATH]);
});

test('an unreachable cockpit snapshot route reads as no snapshot', async () => {
  const fetchFn = vi.fn<FetchFn>(() => Promise.reject(new TypeError('network down')));
  expect(await readCockpitSnapshot(fetchFn)).toBeNull();
});
