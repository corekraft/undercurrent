import { expect, test } from 'vitest';
import type { BoardState, Snapshot } from './board-state';
import {
  answerHeld,
  cellAt,
  clickCell,
  emptySnapshot,
  fakeFetch,
  heldReply,
  paintedCells,
  reply,
  showBoard,
  showBoardWithNoFetchFn,
  statusText,
} from './board-test-support';
import { BOARD_KEY } from './use-board';

const RELOAD_MESSAGE = 'Could not load the board. Reload the page.';

async function boardWithStream(respond: Parameters<typeof fakeFetch>[0]) {
  const { fetchFn, calls } = fakeFetch(respond);
  const board = await showBoard(fetchFn);
  const source = board.sources.at(0);
  const stream = board.streams.at(0);
  if (source === undefined || stream === undefined) throw new Error('the board opened no stream');
  function seq(): number | undefined {
    return board.client.getQueryData<BoardState>(BOARD_KEY)?.seq;
  }
  return { ...board, calls, source, stream, seq };
}

async function boardWithHeldReloads() {
  const reloads: ReturnType<typeof heldReply>[] = [];
  let loads = 0;
  const board = await boardWithStream(() => {
    loads += 1;
    if (loads === 1) return reply(200, { seq: 5, tiles: [] });
    const held = heldReply();
    reloads.push(held);
    return held.response;
  });
  const { source } = board;
  function reset() {
    return source.dispatch('reset', { data: '{"seq": 9}' });
  }
  function tile(id: string | undefined, color: string) {
    return source.dispatch('tile', { data: JSON.stringify({ x: 1, y: 1, color }), id });
  }
  function answerReload(index: number, response: Response): void {
    const held = reloads.at(index);
    if (held === undefined) throw new Error(`the board made no reload ${String(index)}`);
    held.answer(response);
  }
  return { ...board, answerReload, reset, tile };
}

function snapshotOf(seq: number, color: string): Response {
  return reply(200, { seq, tiles: [{ x: 1, y: 1, color }] });
}

function cellColor(): string {
  return cellAt(1, 1).style.backgroundColor;
}

test('the page opens one stream on /api/events, and its first id is the seq of the snapshot', async () => {
  const { sources, source, stream } = await boardWithStream(() =>
    reply(200, { seq: 7, tiles: [] }),
  );
  expect(sources).toHaveLength(1);
  expect(source.url).toBe('/api/events');
  await source.dispatch('tile', { data: '{"x":0,"y":0,"color":"red"}', id: '9' });
  expect(stream.lostEvents, 'id 8 was lost between the snapshot seq 7 and id 9').toBe(1);
});

test('a tile event from the stream draws its tile at its own cell and in its own color', async () => {
  const { source } = await boardWithStream(() => reply(200, { seq: 7, tiles: [] }));
  await source.dispatch('tile', { data: '{"x":2,"y":3,"color":"blue"}', id: '8' });
  expect(cellAt(2, 3).style.backgroundColor).toBe('blue');
  expect(paintedCells()).toHaveLength(1);
});

test('a reset event from the stream loads /api/tiles again and draws the snapshot it returns', async () => {
  let snapshot: Snapshot = { seq: 7, tiles: [] };
  const { source, calls, seq } = await boardWithStream(() => reply(200, snapshot));
  snapshot = { seq: 9, tiles: [{ x: 5, y: 5, color: 'green' }] };
  await source.dispatch('reset', { data: '{"seq": 9}' });
  const loads = calls.filter((call) => call.method === 'GET' && call.url === '/api/tiles');
  expect(loads, 'the reset did not load the snapshot once more').toHaveLength(2);
  expect(cellAt(5, 5).style.backgroundColor).toBe('green');
  expect(seq()).toBe(9);
});

test('a reset whose snapshot the server refuses shows the reload message', async () => {
  let status = 200;
  const { source } = await boardWithStream(() => reply(status, { seq: 7, tiles: [] }));
  status = 500;
  await source.dispatch('reset', { data: '{"seq": 9}' });
  expect(statusText()).toBe(RELOAD_MESSAGE);
});

test('a newer tile that arrives while the reset load runs stays drawn over the older snapshot', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('11', 'blue');
  await tile('12', 'red');
  answerReload(0, snapshotOf(10, 'green'));
  await loading;
  expect(cellColor()).toBe('red');
});

test('a tile the snapshot already covers does not paint over the snapshot', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('10', 'blue');
  answerReload(0, snapshotOf(10, 'green'));
  await loading;
  expect(cellColor()).toBe('green');
});

test('a tile that arrives while a failing reset load runs stays drawn', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('11', 'blue');
  answerReload(0, reply(500, {}));
  await loading;
  expect(cellColor()).toBe('blue');
  expect(statusText()).toBe(RELOAD_MESSAGE);
});

test('the snapshot of an earlier reset that returns last does not paint over the later one', async () => {
  const { answerReload, reset, seq, stream } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(1, snapshotOf(30, 'green'));
  await second;
  answerReload(0, snapshotOf(20, 'blue'));
  await first;
  expect(cellColor()).toBe('green');
  expect(seq()).toBe(30);
  expect(stream.lastId).toBe(30);
});

test('an earlier reset load that fails after a later one succeeded shows no failure message', async () => {
  const { answerReload, reset } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(1, snapshotOf(30, 'green'));
  await second;
  answerReload(0, reply(500, {}));
  await first;
  expect(statusText()).toBe('');
});

test('an earlier reset load that succeeds after a later one failed draws nothing and keeps the failure message', async () => {
  const { answerReload, reset, seq } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(1, reply(500, {}));
  await second;
  answerReload(0, snapshotOf(20, 'blue'));
  await first;
  expect(paintedCells()).toHaveLength(0);
  expect(seq()).toBe(5);
  expect(statusText()).toBe(RELOAD_MESSAGE);
});

test('a first snapshot load that fails still opens the stream, and its first tile draws and counts nothing', async () => {
  const { sources, source, stream } = await boardWithStream(() => reply(500, {}));
  expect(sources).toHaveLength(1);
  await source.dispatch('tile', { data: '{"x":1,"y":1,"color":"red"}', id: '9' });
  expect(cellColor()).toBe('red');
  expect(stream.lastId).toBe(9);
  expect(stream.lostEvents).toBe(0);
});

test('an earlier reset load that fails first shows no message while the later one runs, and the later one sets the board', async () => {
  const { answerReload, reset, stream } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(0, reply(500, {}));
  await first;
  expect(statusText()).toBe('');
  expect(stream.lastId).toBeNull();
  answerReload(1, snapshotOf(30, 'green'));
  await second;
  expect(cellColor()).toBe('green');
  expect(stream.lastId).toBe(30);
});

test('an earlier reset load that succeeds first draws nothing, and a later one that fails shows the message', async () => {
  const { answerReload, reset, stream } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(0, snapshotOf(20, 'blue'));
  await first;
  expect(paintedCells()).toHaveLength(0);
  expect(stream.lastId).toBeNull();
  answerReload(1, reply(500, {}));
  await second;
  expect(paintedCells()).toHaveLength(0);
  expect(stream.lastId).toBeNull();
  expect(statusText()).toBe(RELOAD_MESSAGE);
});

test('a tile the drawn snapshot covers that arrives after the load does not paint over it', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  answerReload(0, snapshotOf(20, 'blue'));
  await loading;
  await tile('19', 'red');
  expect(cellColor()).toBe('blue');
});

test('a tile with no id, from a stream that has seen no id, is drawn over a loaded snapshot', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  answerReload(0, snapshotOf(20, 'blue'));
  await loading;
  await tile(undefined, 'red');
  expect(cellColor()).toBe('red');
});

async function boardAfterReload(snapshot: Response) {
  const held = await boardWithHeldReloads();
  const loading = held.reset();
  held.answerReload(0, snapshot);
  await loading;
  return held;
}

test('after a load, a tile whose id is the snapshot seq is not drawn and one with the next id is', async () => {
  const { tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  await tile('20', 'red');
  expect(cellColor()).toBe('blue');
  await tile('21', 'green');
  expect(cellColor()).toBe('green');
});

test('a covered tile that arrives late does not displace the newer tile kept for the next load', async () => {
  const { answerReload, reset, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  await tile('21', 'green');
  await tile('19', 'red');
  const loading = reset();
  answerReload(1, snapshotOf(20, 'blue'));
  await loading;
  expect(cellColor()).toBe('green');
});

test('a tile that arrived before a load is drawn over a snapshot older than it and under one that covers it', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  const older = reset();
  answerReload(0, snapshotOf(10, 'green'));
  await older;
  expect(cellColor()).toBe('red');
  const covering = reset();
  answerReload(1, snapshotOf(11, 'blue'));
  await covering;
  expect(cellColor()).toBe('blue');
});

test('a tile that arrived before a load that fails stays drawn', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  const loading = reset();
  answerReload(0, reply(500, {}));
  await loading;
  expect(cellColor()).toBe('red');
});

test('while a later load runs, a tile that the drawn snapshot covers does not paint over it', async () => {
  const { answerReload, reset, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  const loading = reset();
  await tile('19', 'red');
  expect(cellColor()).toBe('blue');
  answerReload(1, snapshotOf(30, 'green'));
  await loading;
  expect(cellColor()).toBe('green');
});

test('after a failed load, a tile that the last good snapshot covers is not drawn and a newer one is', async () => {
  const { answerReload, reset, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  const loading = reset();
  answerReload(1, reply(500, {}));
  await loading;
  await tile('19', 'red');
  expect(cellColor()).toBe('blue');
  await tile('21', 'green');
  expect(cellColor()).toBe('green');
});

test('after the later of two overlapping loads, a tile that its snapshot covers is not drawn while the earlier one runs or after it returns', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(1, snapshotOf(30, 'green'));
  await second;
  await tile('25', 'red');
  expect(cellColor()).toBe('green');
  answerReload(0, snapshotOf(20, 'blue'));
  await first;
  await tile('26', 'red');
  expect(cellColor()).toBe('green');
});

test('a replaced load that returns does not make its tiles covered, and the later snapshot then paints over them', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  answerReload(0, snapshotOf(20, 'blue'));
  await first;
  await tile('19', 'red');
  expect(cellColor()).toBe('red');
  answerReload(1, snapshotOf(30, 'green'));
  await second;
  expect(cellColor()).toBe('green');
});

test('a tile with no id that arrives before or during a load is drawn at once, and the snapshot paints over it', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  await tile(undefined, 'red');
  expect(cellColor()).toBe('red');
  const loading = reset();
  await tile(undefined, 'blue');
  expect(cellColor()).toBe('blue');
  answerReload(0, snapshotOf(20, 'green'));
  await loading;
  expect(cellColor()).toBe('green');
});

test('a tile with no id stays drawn after a load that fails, and one that arrives after the failure is drawn', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile(undefined, 'red');
  answerReload(0, reply(500, {}));
  await loading;
  expect(cellColor()).toBe('red');
  await tile(undefined, 'blue');
  expect(cellColor()).toBe('blue');
});

test('a tile with no id carries the id seen last, so it is not drawn over a snapshot that covers that id', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  const loading = reset();
  answerReload(0, snapshotOf(20, 'blue'));
  await loading;
  await tile(undefined, 'red');
  expect(cellColor()).toBe('blue');
});

test('a tile with no id that follows an id newer than the snapshot is drawn over it', async () => {
  const { answerReload, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('21', 'red');
  await tile(undefined, 'green');
  answerReload(0, snapshotOf(20, 'blue'));
  await loading;
  expect(cellColor()).toBe('green');
});

test('a streamed tile goes into the query cache with its seq', async () => {
  const { client, source } = await boardWithStream(() => reply(200, { seq: 7, tiles: [] }));
  await source.dispatch('tile', { data: '{"x":2,"y":3,"color":"blue"}', id: '8' });
  expect(client.getQueryData<BoardState>(BOARD_KEY)).toStrictEqual({
    seq: 7,
    cells: { '2,3': 'blue' },
    streamed: { '2,3': { tile: { x: 2, y: 3, color: 'blue' }, seq: 8 } },
  });
});

test('a board that draws again keeps its one open stream', async () => {
  const { sources, source, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  await clickCell(0, 0);
  expect(sources).toHaveLength(1);
  expect(source.closed).toBe(false);
});

test('a board that React removes closes its stream', async () => {
  const { sources, source, remove } = await boardWithStream(emptySnapshot);
  expect(source.closed).toBe(false);
  remove();
  expect(source.closed).toBe(true);
  expect(sources).toHaveLength(1);
});

test('a board that React removes before its first load ends opens no stream', async () => {
  const first = heldReply();
  const { sources, remove } = await showBoard(fakeFetch(() => first.response).fetchFn);
  remove();
  await answerHeld(first, emptySnapshot());
  expect(sources).toHaveLength(0);
});

test('a board given a new fetchFn closes its stream and opens one at the seq of the new load', async () => {
  const { sources, streams, showAgain } = await boardWithStream(emptySnapshot);
  await showAgain(fakeFetch(() => reply(200, { seq: 30, tiles: [] })).fetchFn);
  expect(sources.map((source) => source.closed)).toStrictEqual([true, false]);
  expect(streams.map((stream) => stream.lastId)).toStrictEqual([0, 30]);
});

test('a board with no EventSourceFn opens its stream through the global EventSource', async () => {
  const sources = await showBoardWithNoFetchFn(fakeFetch(emptySnapshot).fetchFn);
  expect(sources.map((source) => source.url)).toStrictEqual(['/api/events']);
});

const POSTED = 'rgb(31, 111, 235)';

test('a late POST answer does not paint over a newer streamed tile in its cell', async () => {
  const post = heldReply();
  const { source } = await boardWithStream((call) =>
    call.method === 'POST' ? post.response : reply(200, { seq: 7, tiles: [] }),
  );
  await clickCell(1, 1);
  await source.dispatch('tile', { data: '{"x":1,"y":1,"color":"red"}', id: '9' });
  await answerHeld(post, reply(201, { seq: 8 }));
  expect(cellColor()).toBe('red');
});

test.each([6, 7])(
  'a POST answer with seq %i, at or below the snapshot seq 7, does not paint the cell',
  async (answeredSeq) => {
    const post = heldReply();
    await boardWithStream((call) =>
      call.method === 'POST' ? post.response : reply(200, { seq: 7, tiles: [] }),
    );
    await clickCell(1, 1);
    await answerHeld(post, reply(201, { seq: answeredSeq }));
    expect(paintedCells()).toHaveLength(0);
    expect(statusText()).toBe('');
  },
);

test('a POST answer that paints stays over an older snapshot that loads after it, and moves neither the stream id nor its lost events', async () => {
  let snapshot: Snapshot = { seq: 7, tiles: [] };
  const post = heldReply();
  const { source, stream } = await boardWithStream((call) =>
    call.method === 'POST' ? post.response : reply(200, snapshot),
  );
  await clickCell(1, 1);
  await answerHeld(post, reply(201, { seq: 8 }));
  expect(cellColor()).toBe(POSTED);
  expect(stream.lastId).toBe(7);
  expect(stream.lostEvents).toBe(0);
  snapshot = { seq: 7, tiles: [{ x: 1, y: 1, color: 'red' }] };
  await source.dispatch('reset', { data: '{"seq": 7}' });
  expect(cellColor()).toBe(POSTED);
});

test('a newer streamed tile in another cell does not stop a POST answer from painting its own cell', async () => {
  const post = heldReply();
  const { source } = await boardWithStream((call) =>
    call.method === 'POST' ? post.response : reply(200, { seq: 7, tiles: [] }),
  );
  await clickCell(1, 1);
  await source.dispatch('tile', { data: '{"x":4,"y":4,"color":"red"}', id: '9' });
  await answerHeld(post, reply(201, { seq: 8 }));
  expect(cellColor()).toBe(POSTED);
  expect(cellAt(4, 4).style.backgroundColor).toBe('red');
});

test('an older stream tile in the cell of a POST answer that painted does not paint over it', async () => {
  const post = heldReply();
  const { source } = await boardWithStream((call) =>
    call.method === 'POST' ? post.response : reply(200, { seq: 7, tiles: [] }),
  );
  await clickCell(1, 1);
  await answerHeld(post, reply(201, { seq: 9 }));
  expect(cellColor()).toBe(POSTED);
  await source.dispatch('tile', { data: '{"x":1,"y":1,"color":"red"}', id: '8' });
  expect(cellColor()).toBe(POSTED);
});
