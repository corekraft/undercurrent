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
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) throw new Error('The flags answer is not a JSON object');
  return Object.entries(answer)
    .filter(([, state]) => state === true)
    .map(([name]) => name);
}

export async function readOnFlags(fetchFn: FetchFn): Promise<string[]> {
  const response = await expectOk(
    await fetchFn(FLAGS_PATH, { headers: { accept: 'application/json' }, credentials: 'same-origin' }),
  );
  return onNamesOf(await response.json());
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

export async function readCockpitSnapshot(fetchFn: FetchFn): Promise<CockpitReading> {
  const live = await fetchFn(COCKPIT_SNAPSHOT_PATH, { headers: { accept: 'application/json' }, credentials: 'same-origin' });
  const fromFile = live.status === 404;
  const response = await expectOk(fromFile ? await fetchFn(COCKPIT_FILE_PATH) : live);
  return readingOf(await response.text(), fromFile ? 'file' : 'live');
}

export const COCKPIT_AVAILABILITY_PATH = '/api/cockpit/availability';

export type AvailabilityState = 'up' | 'down' | 'cannot-tell';

export interface AvailabilityPart {
  name: string;
  availableReplicas: number;
  specReplicas: number | null;
}

export interface Availability {
  state: AvailabilityState;
  parts: AvailabilityPart[];
  checkedAt: string;
}

export type AvailabilityReading = { kind: 'silent' } | { kind: 'sign-in' } | { kind: 'answer'; availability: Availability };

const AVAILABILITY_STATES: readonly string[] = ['up', 'down', 'cannot-tell'];

function isAvailability(answer: unknown): answer is Availability {
  if (typeof answer !== 'object' || answer === null) return false;
  const { state, checkedAt, parts } = answer as Partial<Record<'state' | 'checkedAt' | 'parts', unknown>>;
  return (
    typeof state === 'string' && AVAILABILITY_STATES.includes(state) && typeof checkedAt === 'string' && Array.isArray(parts)
  );
}

export const AVAILABILITY_TIMEOUT_MS = 5_000;

async function answerOfAvailability(fetchFn: FetchFn, signal: AbortSignal): Promise<AvailabilityReading> {
  try {
    const response = await fetchFn(COCKPIT_AVAILABILITY_PATH, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      redirect: 'manual',
      signal,
    });
    if (response.type === 'opaqueredirect' || response.status === 401) return { kind: 'sign-in' };
    if (!response.ok) return { kind: 'silent' };
    const answer: unknown = await response.json();
    return isAvailability(answer) ? { kind: 'answer', availability: answer } : { kind: 'silent' };
  } catch {
    return { kind: 'silent' };
  }
}

export async function readAvailability(fetchFn: FetchFn): Promise<AvailabilityReading> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<AvailabilityReading>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ kind: 'silent' });
    }, AVAILABILITY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([answerOfAvailability(fetchFn, controller.signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}

export const COCKPIT_ACTIVATION_PATH = '/api/cockpit/activation';

export interface StageProof {
  stage: number;
  source: string;
  reference: string;
  digest: string;
}

export interface ActivationStage {
  flag: string;
  stage: number;
  proofs: StageProof[];
}

export async function readActivation(fetchFn: FetchFn): Promise<ActivationStage[]> {
  const response = await expectOk(
    await fetchFn(COCKPIT_ACTIVATION_PATH, { headers: { accept: 'application/json' }, credentials: 'same-origin' }),
  );
  const answer: unknown = await response.json();
  if (!Array.isArray(answer)) throw new Error('The activation answer is not a list');
  return answer as ActivationStage[];
}

export const HEARTBEAT_TIMEOUT_MS = 5_000;

function hasSeq(body: unknown): boolean {
  return typeof body === 'object' && body !== null && typeof (body as { seq?: unknown }).seq === 'number';
}

async function answered(fetchFn: FetchFn, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetchFn(TILES_PATH, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      signal,
    });
    return response.status === 200 && hasSeq(await response.json());
  } catch {
    return false;
  }
}

export async function checkApplication(fetchFn: FetchFn): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, HEARTBEAT_TIMEOUT_MS);
  });
  try {
    return await Promise.race([answered(fetchFn, controller.signal), expired]);
  } finally {
    clearTimeout(timer);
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
