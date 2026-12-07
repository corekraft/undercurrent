import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SIZE, start } from './board.js';
import { fakeEventSource } from './fake-event-source.js';

function fakeElement() {
  const element = {
    style: {},
    children: [],
    listeners: {},
    textContent: '',
    value: '',
    appendChild(child) {
      element.children.push(child);
      return child;
    },
    addEventListener(type, listener) {
      element.listeners[type] = listener;
    },
    click() {
      return element.listeners.click();
    },
  };
  return element;
}

function fakeDocument() {
  const byId = {
    board: fakeElement(),
    status: fakeElement(),
    color: fakeElement(),
  };
  byId.color.value = '#1f6feb';
  return {
    byId,
    getElementById: (id) => byId[id],
    createElement: () => fakeElement(),
  };
}

function cellAt(doc, x, y) {
  return doc.byId.board.children[y * BOARD_SIZE + x];
}

function paintedCells(doc) {
  return doc.byId.board.children.filter((cell) => cell.style.backgroundColor !== undefined);
}

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function fakeFetch(respond) {
  const calls = [];
  async function fetchFn(url, options = {}) {
    const call = {
      url,
      method: options.method ?? 'GET',
      body: options.body === undefined ? undefined : JSON.parse(options.body),
    };
    calls.push(call);
    return respond(call);
  }
  return { fetchFn, calls };
}

const emptySnapshot = () => reply(200, { seq: 0, tiles: [] });

test('the snapshot draws each of its two tiles at its own cell and in its own color', async () => {
  const doc = fakeDocument();
  const { fetchFn } = fakeFetch(() =>
    reply(200, {
      seq: 2,
      tiles: [
        { x: 1, y: 2, color: 'red' },
        { x: 3, y: 0, color: '#00ff00' },
      ],
    }),
  );
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  assert.equal(cellAt(doc, 1, 2).style.backgroundColor, 'red');
  assert.equal(cellAt(doc, 3, 0).style.backgroundColor, '#00ff00');
  assert.equal(paintedCells(doc).length, 2);
});

test('a click on a cell sends one POST to /api/tiles with its x, y and the chosen color', async () => {
  const doc = fakeDocument();
  const { fetchFn, calls } = fakeFetch((call) =>
    call.method === 'POST' ? reply(201, { seq: 1 }) : emptySnapshot(),
  );
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  doc.byId.color.value = '#ff0000';
  await cellAt(doc, 4, 5).click();
  const posts = calls.filter((call) => call.method === 'POST');
  assert.equal(posts.length, 1, 'the click did not send exactly one POST');
  assert.equal(posts[0].url, '/api/tiles');
  assert.deepEqual(posts[0].body, { x: 4, y: 5, color: '#ff0000' });
});

test('a write the server answers with 500 draws no tile and shows a short message', async () => {
  const doc = fakeDocument();
  const { fetchFn } = fakeFetch((call) => (call.method === 'POST' ? reply(500, {}) : emptySnapshot()));
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  await cellAt(doc, 4, 5).click();
  assert.equal(cellAt(doc, 4, 5).style.backgroundColor, undefined, 'the failed write drew a tile');
  assert.equal(paintedCells(doc).length, 0);
  assert.equal(doc.byId.status.textContent, 'Could not place the tile. Try again.');
});

test('a write that never reaches the server draws no tile and shows the same short message', async () => {
  const doc = fakeDocument();
  const { fetchFn } = fakeFetch((call) => {
    if (call.method === 'POST') throw new TypeError('network down');
    return emptySnapshot();
  });
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  await cellAt(doc, 4, 5).click();
  assert.equal(paintedCells(doc).length, 0);
  assert.equal(doc.byId.status.textContent, 'Could not place the tile. Try again.');
});

test('the page keeps the seq of the snapshot for the stream that follows', async () => {
  const doc = fakeDocument();
  const { fetchFn } = fakeFetch(() => reply(200, { seq: 7, tiles: [] }));
  const board = await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  assert.equal(board.state.seq, 7);
});

test('every call the page makes goes to a path under /api', async () => {
  const doc = fakeDocument();
  const { fetchFn, calls } = fakeFetch((call) =>
    call.method === 'POST' ? reply(201, { seq: 1 }) : emptySnapshot(),
  );
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  await cellAt(doc, 0, 0).click();
  assert.ok(calls.length >= 2, 'the page made fewer calls than the load and the click');
  for (const call of calls) {
    assert.ok(call.url.startsWith('/api/'), `a call goes outside /api: ${call.url}`);
  }
});

test('a tile outside the board is not drawn and does not stop the tiles inside it from drawing', async () => {
  const doc = fakeDocument();
  const { fetchFn } = fakeFetch(() =>
    reply(200, {
      seq: 2,
      tiles: [
        { x: BOARD_SIZE, y: 0, color: 'red' },
        { x: 0, y: 1, color: 'blue' },
      ],
    }),
  );
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  assert.equal(cellAt(doc, 0, 1).style.backgroundColor, 'blue');
  assert.equal(paintedCells(doc).length, 1);
});

test('a snapshot the server refuses draws no tile and shows a short message', async () => {
  const doc = fakeDocument();
  const { fetchFn } = fakeFetch(() => reply(500, {}));
  await start(doc, fetchFn, fakeEventSource().EventSourceFn);
  assert.equal(paintedCells(doc).length, 0);
  assert.equal(doc.byId.status.textContent, 'Could not load the board. Reload the page.');
});

test('the page opens one stream on /api/events, and its first id is the seq of the snapshot', async () => {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  const { fetchFn } = fakeFetch(() => reply(200, { seq: 7, tiles: [] }));
  const board = await start(doc, fetchFn, streams.EventSourceFn);
  assert.equal(streams.sources.length, 1);
  assert.equal(streams.sources[0].url, '/api/events');
  await streams.sources[0].dispatch('tile', { data: '{"x":0,"y":0,"color":"red"}', id: '9' });
  assert.equal(board.stream.lostEvents, 1, 'id 8 was lost between the snapshot seq 7 and id 9');
});

test('a tile event from the stream draws its tile at its own cell and in its own color', async () => {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  const { fetchFn } = fakeFetch(() => reply(200, { seq: 7, tiles: [] }));
  await start(doc, fetchFn, streams.EventSourceFn);
  await streams.sources[0].dispatch('tile', { data: '{"x":2,"y":3,"color":"blue"}', id: '8' });
  assert.equal(cellAt(doc, 2, 3).style.backgroundColor, 'blue');
  assert.equal(paintedCells(doc).length, 1);
});

test('a reset event from the stream loads /api/tiles again and draws the snapshot it returns', async () => {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  let snapshot = { seq: 7, tiles: [] };
  const { fetchFn, calls } = fakeFetch(() => reply(200, snapshot));
  const board = await start(doc, fetchFn, streams.EventSourceFn);
  snapshot = { seq: 9, tiles: [{ x: 5, y: 5, color: 'green' }] };
  await streams.sources[0].dispatch('reset', { data: '{"seq": 9}' });
  const loads = calls.filter((call) => call.method === 'GET' && call.url === '/api/tiles');
  assert.equal(loads.length, 2, 'the reset did not load the snapshot once more');
  assert.equal(cellAt(doc, 5, 5).style.backgroundColor, 'green');
  assert.equal(board.state.seq, 9);
});

test('a reset whose snapshot the server refuses shows the reload message', async () => {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  let answer = reply(200, { seq: 7, tiles: [] });
  const { fetchFn } = fakeFetch(() => answer);
  await start(doc, fetchFn, streams.EventSourceFn);
  answer = reply(500, {});
  await streams.sources[0].dispatch('reset', { data: '{"seq": 9}' });
  assert.equal(doc.byId.status.textContent, 'Could not load the board. Reload the page.');
});

async function boardWithHeldReloads() {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  const reloads = [];
  const { fetchFn, calls } = fakeFetch(() => {
    if (calls.length === 1) return reply(200, { seq: 5, tiles: [] });
    return new Promise((resolve) => {
      reloads.push(resolve);
    });
  });
  const board = await start(doc, fetchFn, streams.EventSourceFn);
  const source = streams.sources[0];
  const reset = () => source.dispatch('reset', { data: '{"seq": 9}' });
  const tile = (id, color) =>
    source.dispatch('tile', { data: JSON.stringify({ x: 1, y: 1, color }), id });
  return { doc, board, reloads, reset, tile };
}

function snapshotOf(seq, color) {
  return reply(200, { seq, tiles: [{ x: 1, y: 1, color }] });
}

test('a newer tile that arrives while the reset load runs stays drawn over the older snapshot', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('11', 'blue');
  await tile('12', 'red');
  reloads[0](snapshotOf(10, 'green'));
  await loading;
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'red');
});

test('a tile the snapshot already covers does not paint over the snapshot', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('10', 'blue');
  reloads[0](snapshotOf(10, 'green'));
  await loading;
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'green');
});

test('a tile that arrives while a failing reset load runs stays drawn', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('11', 'blue');
  reloads[0](reply(500, {}));
  await loading;
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'blue');
  assert.equal(doc.byId.status.textContent, 'Could not load the board. Reload the page.');
});

test('the snapshot of an earlier reset that returns last does not paint over the later one', async () => {
  const { doc, board, reloads, reset } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[1](snapshotOf(30, 'green'));
  await second;
  reloads[0](snapshotOf(20, 'blue'));
  await first;
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'green');
  assert.equal(board.state.seq, 30);
  assert.equal(board.stream.lastId, 30);
});

test('an earlier reset load that fails after a later one succeeded shows no failure message', async () => {
  const { doc, reloads, reset } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[1](snapshotOf(30, 'green'));
  await second;
  reloads[0](reply(500, {}));
  await first;
  assert.equal(doc.byId.status.textContent, '');
});

test('an earlier reset load that succeeds after a later one failed draws nothing and keeps the failure message', async () => {
  const { doc, board, reloads, reset } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[1](reply(500, {}));
  await second;
  reloads[0](snapshotOf(20, 'blue'));
  await first;
  assert.equal(paintedCells(doc).length, 0);
  assert.equal(board.state.seq, 5);
  assert.equal(doc.byId.status.textContent, 'Could not load the board. Reload the page.');
});

test('a first snapshot load that fails still opens the stream, and its first tile draws and counts nothing', async () => {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  const { fetchFn } = fakeFetch(() => reply(500, {}));
  const board = await start(doc, fetchFn, streams.EventSourceFn);
  assert.equal(streams.sources.length, 1);
  await streams.sources[0].dispatch('tile', { data: '{"x":1,"y":1,"color":"red"}', id: '9' });
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'red');
  assert.equal(board.stream.lastId, 9);
  assert.equal(board.stream.lostEvents, 0);
});

test('an earlier reset load that fails first shows no message while the later one runs, and the later one sets the board', async () => {
  const { doc, board, reloads, reset } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[0](reply(500, {}));
  await first;
  assert.equal(doc.byId.status.textContent, '');
  assert.equal(board.stream.lastId, null);
  reloads[1](snapshotOf(30, 'green'));
  await second;
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'green');
  assert.equal(board.stream.lastId, 30);
});

test('an earlier reset load that succeeds first draws nothing, and a later one that fails shows the message', async () => {
  const { doc, board, reloads, reset } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[0](snapshotOf(20, 'blue'));
  await first;
  assert.equal(paintedCells(doc).length, 0);
  assert.equal(board.stream.lastId, null);
  reloads[1](reply(500, {}));
  await second;
  assert.equal(paintedCells(doc).length, 0);
  assert.equal(board.stream.lastId, null);
  assert.equal(doc.byId.status.textContent, 'Could not load the board. Reload the page.');
});

test('a tile the drawn snapshot covers that arrives after the load does not paint over it', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  reloads[0](snapshotOf(20, 'blue'));
  await loading;
  await tile('19', 'red');
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'blue');
});

test('a tile with no id, from a stream that has seen no id, is drawn over a loaded snapshot', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  reloads[0](snapshotOf(20, 'blue'));
  await loading;
  await tile(undefined, 'red');
  assert.equal(cellAt(doc, 1, 1).style.backgroundColor, 'red');
});

async function boardAfterReload(snapshot) {
  const held = await boardWithHeldReloads();
  const loading = held.reset();
  held.reloads[0](snapshot);
  await loading;
  return held;
}

const cellColor = (doc) => cellAt(doc, 1, 1).style.backgroundColor;

test('after a load, a tile whose id is the snapshot seq is not drawn and one with the next id is', async () => {
  const { doc, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  await tile('20', 'red');
  assert.equal(cellColor(doc), 'blue');
  await tile('21', 'green');
  assert.equal(cellColor(doc), 'green');
});

test('a covered tile that arrives late does not displace the newer tile kept for the next load', async () => {
  const { doc, reloads, reset, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  await tile('21', 'green');
  await tile('19', 'red');
  const loading = reset();
  reloads[1](snapshotOf(20, 'blue'));
  await loading;
  assert.equal(cellColor(doc), 'green');
});

test('a tile that arrived before a load is drawn over a snapshot older than it and under one that covers it', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  const older = reset();
  reloads[0](snapshotOf(10, 'green'));
  await older;
  assert.equal(cellColor(doc), 'red');
  const covering = reset();
  reloads[1](snapshotOf(11, 'blue'));
  await covering;
  assert.equal(cellColor(doc), 'blue');
});

test('a tile that arrived before a load that fails stays drawn', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  const loading = reset();
  reloads[0](reply(500, {}));
  await loading;
  assert.equal(cellColor(doc), 'red');
});

test('while a later load runs, a tile that the drawn snapshot covers does not paint over it', async () => {
  const { doc, reloads, reset, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  const loading = reset();
  await tile('19', 'red');
  assert.equal(cellColor(doc), 'blue');
  reloads[1](snapshotOf(30, 'green'));
  await loading;
  assert.equal(cellColor(doc), 'green');
});

test('after a failed load, a tile that the last good snapshot covers is not drawn and a newer one is', async () => {
  const { doc, reloads, reset, tile } = await boardAfterReload(snapshotOf(20, 'blue'));
  const loading = reset();
  reloads[1](reply(500, {}));
  await loading;
  await tile('19', 'red');
  assert.equal(cellColor(doc), 'blue');
  await tile('21', 'green');
  assert.equal(cellColor(doc), 'green');
});

test('after the later of two overlapping loads, a tile that its snapshot covers is not drawn while the earlier one runs or after it returns', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[1](snapshotOf(30, 'green'));
  await second;
  await tile('25', 'red');
  assert.equal(cellColor(doc), 'green');
  reloads[0](snapshotOf(20, 'blue'));
  await first;
  await tile('26', 'red');
  assert.equal(cellColor(doc), 'green');
});

test('a replaced load that returns does not make its tiles covered, and the later snapshot then paints over them', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const first = reset();
  const second = reset();
  reloads[0](snapshotOf(20, 'blue'));
  await first;
  await tile('19', 'red');
  assert.equal(cellColor(doc), 'red');
  reloads[1](snapshotOf(30, 'green'));
  await second;
  assert.equal(cellColor(doc), 'green');
});

test('a tile with no id that arrives before or during a load is drawn at once, and the snapshot paints over it', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  await tile(undefined, 'red');
  assert.equal(cellColor(doc), 'red');
  const loading = reset();
  await tile(undefined, 'blue');
  assert.equal(cellColor(doc), 'blue');
  reloads[0](snapshotOf(20, 'green'));
  await loading;
  assert.equal(cellColor(doc), 'green');
});

test('a tile with no id stays drawn after a load that fails, and one that arrives after the failure is drawn', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile(undefined, 'red');
  reloads[0](reply(500, {}));
  await loading;
  assert.equal(cellColor(doc), 'red');
  await tile(undefined, 'blue');
  assert.equal(cellColor(doc), 'blue');
});

test('a tile with no id carries the id seen last, so it is not drawn over a snapshot that covers that id', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  await tile('11', 'red');
  const loading = reset();
  reloads[0](snapshotOf(20, 'blue'));
  await loading;
  await tile(undefined, 'red');
  assert.equal(cellColor(doc), 'blue');
});

test('a tile with no id that follows an id newer than the snapshot is drawn over it', async () => {
  const { doc, reloads, reset, tile } = await boardWithHeldReloads();
  const loading = reset();
  await tile('21', 'red');
  await tile(undefined, 'green');
  reloads[0](snapshotOf(20, 'blue'));
  await loading;
  assert.equal(cellColor(doc), 'green');
});
