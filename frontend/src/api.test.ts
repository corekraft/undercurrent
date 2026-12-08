import { expect, test, vi } from 'vitest';
import { fetchSnapshot, postTile, snapshotLoader, type FetchFn } from './api';

const tile = { x: 1, y: 2, color: 'red' };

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
