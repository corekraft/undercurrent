import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStream } from './stream.js';
import { fakeEventSource } from './fake-event-source.js';

const TILE = { x: 1, y: 2, color: 'red' };

function tileMessage(id) {
  return { data: JSON.stringify(TILE), id };
}

function resetMessage() {
  return { data: '{"seq": 20}' };
}

function platformMessage() {
  return { data: '{"kind": "platform"}' };
}

function openWith({ lastId = 5, onTile = () => {}, onReset = async () => 20 } = {}) {
  const { EventSourceFn, sources } = fakeEventSource();
  const stream = openStream({ EventSourceFn, onTile, onReset, lastId });
  return { stream, source: sources[0], sources };
}

test('the stream opens one EventSource on /api/events and closes it only when it is closed', () => {
  const { stream, source, sources } = openWith();
  assert.equal(sources.length, 1);
  assert.equal(source.url, '/api/events');
  assert.equal(source.closed, false);
  stream.close();
  assert.equal(source.closed, true);
});

test('a tile event draws its tile and moves the last id to the id of the event', async () => {
  const drawn = [];
  const { stream, source } = openWith({ lastId: 5, onTile: (tile) => drawn.push(tile) });
  await source.dispatch('tile', tileMessage('6'));
  assert.deepEqual(drawn, [TILE]);
  assert.equal(stream.lastId, 6);
});

test('an event with id 7 after id 5 adds 1 to the lost-event counter', async () => {
  const { stream, source } = openWith({ lastId: 5 });
  await source.dispatch('tile', tileMessage('7'));
  assert.equal(stream.lostEvents, 1);
});

test('an event with the next id after the last one adds nothing to the lost-event counter', async () => {
  const { stream, source } = openWith({ lastId: 5 });
  await source.dispatch('tile', tileMessage('6'));
  assert.equal(stream.lostEvents, 0);
});

test('a platform event with no id leaves the lost-event counter and the last id as they are', async () => {
  const { stream, source } = openWith({ lastId: 5 });
  await source.dispatch('tile', tileMessage('7'));
  await source.dispatch('platform', platformMessage());
  assert.equal(stream.lostEvents, 1);
  assert.equal(stream.lastId, 7);
});

test('a reset event adds nothing to the lost-event counter', async () => {
  const { stream, source } = openWith({ lastId: 5 });
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lostEvents, 0);
});

test('a reset event calls the snapshot load once', async () => {
  let loads = 0;
  const { source } = openWith({
    onReset: async () => {
      loads += 1;
      return 20;
    },
  });
  await source.dispatch('reset', resetMessage());
  assert.equal(loads, 1);
});

test('after a reset, the last id is the seq of the snapshot that the load returns', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: async () => 20 });
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lastId, 20);
});

test('after a reset, the next event counts its gap from the snapshot seq', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: async () => 20 });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('23'));
  assert.equal(stream.lostEvents, 2);
});

test('a tile event that arrives while the reset load runs adds nothing to the lost-event counter', async () => {
  let finishLoad;
  const pending = new Promise((resolve) => {
    finishLoad = resolve;
  });
  const { stream, source } = openWith({ lastId: 5, onReset: () => pending });
  const reset = source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('12'));
  assert.equal(stream.lostEvents, 0);
  finishLoad(12);
  await reset;
  assert.equal(stream.lostEvents, 0);
  assert.equal(stream.lastId, 12);
});

test('a reset whose snapshot load fails leaves the last id unknown, so the next event adds nothing to the counter', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: async () => null });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('9'));
  assert.equal(stream.lostEvents, 0);
  assert.equal(stream.lastId, 9);
});

test('a platform event with no id after a reset carries the id from before the reset, which does not set the last id back, so the next tile adds nothing to the counter', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: async () => 20 });
  await source.dispatch('tile', tileMessage('6'));
  await source.dispatch('reset', resetMessage());
  await source.dispatch('platform', platformMessage());
  assert.equal(stream.lastId, 20);
  await source.dispatch('tile', tileMessage('21'));
  assert.equal(stream.lostEvents, 0);
});

test('a platform event with no id after a reset whose load failed carries the id from before the reset, which does not set the last id back', async () => {
  const { stream, source } = openWith({ lastId: 4, onReset: async () => null });
  await source.dispatch('tile', tileMessage('5'));
  await source.dispatch('reset', resetMessage());
  await source.dispatch('platform', platformMessage());
  await source.dispatch('tile', tileMessage('9'));
  assert.equal(stream.lostEvents, 0);
  assert.equal(stream.lastId, 9);
});
