import type { Tile } from './board-state';

export const EVENTS_PATH = '/api/events';

export interface EventSourceLike {
  addEventListener(type: string, listener: (event: MessageEvent<string>) => unknown): void;
  close(): void;
}

export type EventSourceCtor = new (url: string) => EventSourceLike;

export interface Platform {
  pod: string;
  digest: string;
}

export interface StreamOptions {
  EventSourceFn: EventSourceCtor;
  onTile: (tile: Tile, seq: number) => void;
  onReset: () => Promise<number | null>;
  onPlatform?: (platform: Platform) => void;
  onLost?: (lostEvents: number) => void;
  lastId?: number | null;
  url?: string;
}

export interface Stream {
  readonly lastId: number | null;
  readonly lostEvents: number;
  close(): void;
}

export function openStream({
  EventSourceFn,
  onTile,
  onReset,
  onPlatform,
  onLost,
  lastId = null,
  url = EVENTS_PATH,
}: StreamOptions): Stream {
  const state = { lastId, highest: lastId ?? 0, lostEvents: 0 };
  const source = new EventSourceFn(url);
  let resets = 0;

  function noteId(raw: string): void {
    if (!raw) return;
    const seq = Number(raw);
    if (seq <= state.highest) return;
    if (state.lastId !== null && seq > state.lastId + 1) {
      state.lostEvents += seq - state.lastId - 1;
      onLost?.(state.lostEvents);
    }
    state.lastId = seq;
    state.highest = seq;
  }

  source.addEventListener('tile', (event) => {
    noteId(event.lastEventId);
    onTile(JSON.parse(event.data) as Tile, Number(event.lastEventId));
  });

  source.addEventListener('platform', (event) => {
    noteId(event.lastEventId);
    const { pod, digest } = JSON.parse(event.data) as Platform;
    onPlatform?.({ pod, digest });
  });

  source.addEventListener('reset', async () => {
    resets += 1;
    const reset = resets;
    state.lastId = null;
    const seq = await onReset();
    if (reset !== resets || seq === null) return;
    state.highest = Math.max(seq, state.highest);
    state.lastId = state.highest;
  });

  return {
    get lastId() {
      return state.lastId;
    },
    get lostEvents() {
      return state.lostEvents;
    },
    close() {
      source.close();
    },
  };
}
