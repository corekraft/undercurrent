import type { Snapshot, Tile } from './board-state';

export const TILES_PATH = '/api/tiles';

export type FetchFn = typeof fetch;

async function expectOk(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return Promise.resolve(response);
}

export async function fetchSnapshot(fetchFn: FetchFn): Promise<Snapshot> {
  const response = await expectOk(await fetchFn(TILES_PATH));
  return (await response.json()) as Snapshot;
}

export function snapshotLoader(fetchFn: FetchFn): () => Promise<Snapshot> {
  return () => fetchSnapshot(fetchFn);
}

export async function postTile(fetchFn: FetchFn, tile: Tile): Promise<void> {
  await expectOk(
    await fetchFn(TILES_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tile),
    }),
  );
}
