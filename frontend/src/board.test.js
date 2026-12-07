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
  await streams.sources[0].dispatch('tile', { data: '{"x":0,"y":0,"color":"red"}', lastEventId: '9' });
  assert.equal(board.stream.lostEvents, 1, 'id 8 was lost between the snapshot seq 7 and id 9');
});

test('a tile event from the stream draws its tile at its own cell and in its own color', async () => {
  const doc = fakeDocument();
  const streams = fakeEventSource();
  const { fetchFn } = fakeFetch(() => reply(200, { seq: 7, tiles: [] }));
  await start(doc, fetchFn, streams.EventSourceFn);
  await streams.sources[0].dispatch('tile', { data: '{"x":2,"y":3,"color":"blue"}', lastEventId: '8' });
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
  await streams.sources[0].dispatch('reset', { data: '{"seq": 9}', lastEventId: '' });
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
  await streams.sources[0].dispatch('reset', { data: '{"seq": 9}', lastEventId: '' });
  assert.equal(doc.byId.status.textContent, 'Could not load the board. Reload the page.');
});
