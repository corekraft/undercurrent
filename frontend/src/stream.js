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
    onTile(JSON.parse(event.data));
  });

  source.addEventListener('platform', (event) => {
    noteId(event.lastEventId);
  });

  source.addEventListener('reset', async () => {
    state.lastId = null;
    state.lastId = await onReset();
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
