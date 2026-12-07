export const EVENTS_PATH = '/api/events';

export function openStream({
  EventSourceFn,
  onTile,
  onReset,
  lastId = null,
  url = EVENTS_PATH,
}) {
  const state = { lastId, highest: lastId ?? 0, lostEvents: 0 };
  const source = new EventSourceFn(url);
  let resets = 0;

  function noteId(raw) {
    if (!raw) return;
    const seq = Number(raw);
    if (seq <= state.highest) return;
    if (state.lastId !== null && seq > state.lastId + 1) {
      state.lostEvents += seq - state.lastId - 1;
    }
    state.lastId = seq;
    state.highest = seq;
  }

  source.addEventListener('tile', (event) => {
    noteId(event.lastEventId);
    onTile(JSON.parse(event.data), Number(event.lastEventId));
  });

  source.addEventListener('platform', (event) => {
    noteId(event.lastEventId);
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
