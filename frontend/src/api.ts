import type { Snapshot, Tile } from './board-state';
import { checkSnapshot } from './snapshot-check';
import type { Snapshot as CockpitSnapshot, SnapshotSource } from './verdict';

export const TILES_PATH = '/api/tiles';
export const FLAGS_PATH = '/api/flags';
export const COCKPIT_SNAPSHOT_PATH = '/api/cockpit/snapshot';
export const COCKPIT_FILE_PATH = '/cockpit-snapshot.json';
export const WHOAMI_PATH = '/api/whoami';
export const SIGN_IN_ADDRESS = '/oauth2/authorization/golden-path';
export const SIGN_IN_TRIED_KEY = 'undercurrent.sign-in-tried';

const WRITE_HEADERS = { 'Content-Type': 'application/json', 'X-Undercurrent-Write': '1' };

export class SignInRequired extends Error {}

export type FetchFn = typeof fetch;

async function expectOk(response: Response): Promise<Response> {
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return Promise.resolve(response);
}

function onNamesOf(answer: unknown): string[] {
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return [];
  return Object.entries(answer)
    .filter(([, state]) => state === true)
    .map(([name]) => name);
}

export async function readOnFlags(fetchFn: FetchFn): Promise<string[]> {
  try {
    const response = await fetchFn(FLAGS_PATH, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
    });
    if (!response.ok) return [];
    return onNamesOf(await response.json());
  } catch {
    return [];
  }
}

export async function fetchSnapshot(fetchFn: FetchFn): Promise<Snapshot> {
  const response = await expectOk(await fetchFn(TILES_PATH));
  return (await response.json()) as Snapshot;
}

export function snapshotLoader(fetchFn: FetchFn): () => Promise<Snapshot> {
  return () => fetchSnapshot(fetchFn);
}

export type CockpitReading =
  | { kind: 'shown'; snapshot: CockpitSnapshot; source: SnapshotSource }
  | { kind: 'refused'; message: string };

function readingOf(text: string, source: SnapshotSource): CockpitReading {
  const refusals = checkSnapshot(text);
  if (refusals.length > 0) return { kind: 'refused', message: refusals[0].message };
  return { kind: 'shown', snapshot: JSON.parse(text) as CockpitSnapshot, source };
}

export async function readCockpitSnapshot(fetchFn: FetchFn): Promise<CockpitReading | null> {
  try {
    const live = await fetchFn(COCKPIT_SNAPSHOT_PATH, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
    });
    const fromFile = live.status === 404;
    const response = fromFile ? await fetchFn(COCKPIT_FILE_PATH) : live;
    if (!response.ok) return null;
    return readingOf(await response.text(), fromFile ? 'file' : 'live');
  } catch {
    return null;
  }
}

export interface WriteAnswer {
  seq: number;
}

export async function postTile(fetchFn: FetchFn, tile: Tile): Promise<WriteAnswer> {
  const answer = await fetchFn(TILES_PATH, {
    method: 'POST',
    headers: WRITE_HEADERS,
    body: JSON.stringify(tile),
  });
  if (answer.status === 401) throw new SignInRequired('HTTP 401');
  const response = await expectOk(answer);
  return (await response.json()) as WriteAnswer;
}

async function askedForSignIn(fetchFn: FetchFn): Promise<Response | null> {
  try {
    return await fetchFn(WHOAMI_PATH, {
      redirect: 'manual',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
}

export async function needsSignIn(fetchFn: FetchFn, pathname: string): Promise<boolean> {
  if (pathname === '/login') return false;
  const answer = await askedForSignIn(fetchFn);
  if (answer === null) return false;
  if (answer.type !== 'opaqueredirect') {
    sessionStorage.removeItem(SIGN_IN_TRIED_KEY);
    return false;
  }
  if (sessionStorage.getItem(SIGN_IN_TRIED_KEY) !== null) return false;
  sessionStorage.setItem(SIGN_IN_TRIED_KEY, '1');
  return true;
}
