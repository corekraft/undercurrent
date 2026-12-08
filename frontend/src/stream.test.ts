import { test } from 'vitest';
import assert from 'node:assert/strict';
import type { Tile } from './board-state';
import { openStream, type Platform } from './stream';
import { fakeEventSource, type FakeMessage } from './fake-event-source';

interface OpenOptions {
  lastId?: number | null;
  onTile?: (tile: Tile, seq: number) => void;
  onReset?: () => Promise<number | null>;
  onPlatform?: (platform: Platform) => void;
  onLost?: (lostEvents: number) => void;
}

const TILE = { x: 1, y: 2, color: 'red' };

function tileMessage(id: string): FakeMessage {
  return { data: JSON.stringify(TILE), id };
}

function resetMessage(): FakeMessage {
  return { data: '{"seq": 20}' };
}

function platformMessage(): FakeMessage {
  return { data: '{"kind": "platform"}' };
}

function openWith({
  lastId = 5,
  onTile = () => {},
  onReset = () => Promise.resolve(20),
  onPlatform = () => {},
  onLost = () => {},
}: OpenOptions = {}) {
  const { EventSourceFn, sources } = fakeEventSource();
  const stream = openStream({ EventSourceFn, onTile, onReset, lastId, onPlatform, onLost });
  const source = sources[0];
  assert.ok(source, 'the stream opened no source');
  return { stream, source, sources };
}

function heldLoads(options: OpenOptions = {}) {
  const loads: ((seq: number | null) => void)[] = [];
  const onReset = () =>
    new Promise<number | null>((resolve) => {
      loads.push(resolve);
    });
  return { ...openWith({ ...options, onReset }), loads };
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
  const drawn: Tile[] = [];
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

test('a platform event hands its pod and its digest to the platform callback', async () => {
  const platforms: Platform[] = [];
  const { source } = openWith({ onPlatform: (platform) => { platforms.push(platform); } });
  await source.dispatch('platform', {
    data: '{"pod": "undercurrent-7f9c", "digest": "sha256:abc", "seq": 4}',
  });
  assert.deepEqual(platforms, [{ pod: 'undercurrent-7f9c', digest: 'sha256:abc' }]);
});

test('a tile event that skips ids hands the new lost-event count to the lost callback', async () => {
  const counts: number[] = [];
  const { source } = openWith({ lastId: 5, onLost: (count) => { counts.push(count); } });
  await source.dispatch('tile', tileMessage('8'));
  assert.deepEqual(counts, [2]);
});

test('a tile event with the next id hands no count to the lost callback', async () => {
  const counts: number[] = [];
  const { source } = openWith({ lastId: 5, onLost: (count) => { counts.push(count); } });
  await source.dispatch('tile', tileMessage('6'));
  assert.deepEqual(counts, []);
});

test('a reset event adds nothing to the lost-event counter', async () => {
  const { stream, source } = openWith({ lastId: 5 });
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lostEvents, 0);
});

test('a reset event calls the snapshot load once', async () => {
  let loads = 0;
  const { source } = openWith({
    onReset: () => {
      loads += 1;
      return Promise.resolve(20);
    },
  });
  await source.dispatch('reset', resetMessage());
  assert.equal(loads, 1);
});

test('after a reset, the last id is the seq of the snapshot that the load returns', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(20) });
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lastId, 20);
});

test('after a reset, the next event counts its gap from the snapshot seq', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(20) });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('23'));
  assert.equal(stream.lostEvents, 2);
});

test('a tile event that arrives while the reset load runs adds nothing to the lost-event counter', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const reset = source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('12'));
  assert.equal(stream.lostEvents, 0);
  loads[0](12);
  await reset;
  assert.equal(stream.lostEvents, 0);
  assert.equal(stream.lastId, 12);
});

test('a reset whose snapshot load fails leaves the last id unknown, so the next event adds nothing to the counter', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(null) });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('9'));
  assert.equal(stream.lostEvents, 0);
  assert.equal(stream.lastId, 9);
});

test('a platform event with no id after a reset carries the id from before the reset, which does not set the last id back, so the next tile adds nothing to the counter', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(20) });
  await source.dispatch('tile', tileMessage('6'));
  await source.dispatch('reset', resetMessage());
  await source.dispatch('platform', platformMessage());
  assert.equal(stream.lastId, 20);
  await source.dispatch('tile', tileMessage('21'));
  assert.equal(stream.lostEvents, 0);
});

test('a platform event with no id after a reset whose load failed carries the id from before the reset, which does not set the last id back', async () => {
  const { stream, source } = openWith({ lastId: 4, onReset: () => Promise.resolve(null) });
  await source.dispatch('tile', tileMessage('5'));
  await source.dispatch('reset', resetMessage());
  await source.dispatch('platform', platformMessage());
  await source.dispatch('tile', tileMessage('9'));
  assert.equal(stream.lostEvents, 0);
  assert.equal(stream.lastId, 9);
});

test('tiles with newer ids that arrive while the reset load runs keep the last id when the snapshot seq is older, so the next tile adds nothing', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const reset = source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('11'));
  await source.dispatch('tile', tileMessage('12'));
  loads[0](10);
  await reset;
  assert.equal(stream.lastId, 12);
  await source.dispatch('tile', tileMessage('13'));
  assert.equal(stream.lastId, 13);
  assert.equal(stream.lostEvents, 0);
});

test('events the snapshot already covers that arrive after the load do not set the last id back', async () => {
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(20) });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('19'));
  assert.equal(stream.lastId, 20);
  await source.dispatch('tile', tileMessage('20'));
  await source.dispatch('tile', tileMessage('21'));
  assert.equal(stream.lastId, 21);
  assert.equal(stream.lostEvents, 0);
});

test('a gap between two tiles that arrive while the reset load runs adds to the counter', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const reset = source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('11'));
  await source.dispatch('tile', tileMessage('13'));
  loads[0](10);
  await reset;
  assert.equal(stream.lastId, 13);
  assert.equal(stream.lostEvents, 1);
});

test('a failed reset load keeps the last id of the tiles that arrived while it ran, so the next gap counts from them', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const reset = source.dispatch('reset', resetMessage());
  await source.dispatch('tile', tileMessage('11'));
  await source.dispatch('tile', tileMessage('12'));
  loads[0](null);
  await reset;
  assert.equal(stream.lastId, 12);
  await source.dispatch('tile', tileMessage('15'));
  assert.equal(stream.lostEvents, 2);
});

test('a second reset after the first one loaded sets the last id to the second snapshot seq', async () => {
  const seqs: (number | null)[] = [20, 30];
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(seqs.shift() ?? null) });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lastId, 30);
  await source.dispatch('tile', tileMessage('31'));
  assert.equal(stream.lostEvents, 0);
});

test('a reset that loads after a failed one sets the last id to its snapshot seq', async () => {
  const seqs: (number | null)[] = [null, 30];
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(seqs.shift() ?? null) });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lastId, 30);
  await source.dispatch('tile', tileMessage('32'));
  assert.equal(stream.lostEvents, 1);
});

test('a reset that fails after a good one leaves the last id unknown, so the next tile adds nothing', async () => {
  const seqs: (number | null)[] = [20, null];
  const { stream, source } = openWith({ lastId: 5, onReset: () => Promise.resolve(seqs.shift() ?? null) });
  await source.dispatch('reset', resetMessage());
  await source.dispatch('reset', resetMessage());
  assert.equal(stream.lastId, null);
  await source.dispatch('tile', tileMessage('40'));
  assert.equal(stream.lostEvents, 0);
});

test('the load of an earlier reset does not set the last id while the load of a later reset runs', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const first = source.dispatch('reset', resetMessage());
  const second = source.dispatch('reset', resetMessage());
  loads[0](20);
  await first;
  await source.dispatch('tile', tileMessage('31'));
  loads[1](30);
  await second;
  assert.equal(stream.lastId, 31);
  assert.equal(stream.lostEvents, 0);
});

test('the load of an earlier reset that returns last does not replace the seq of a later one', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const first = source.dispatch('reset', resetMessage());
  const second = source.dispatch('reset', resetMessage());
  loads[1](30);
  await second;
  loads[0](20);
  await first;
  assert.equal(stream.lastId, 30);
  await source.dispatch('tile', tileMessage('31'));
  assert.equal(stream.lostEvents, 0);
});

test('an earlier reset load that fails last does not clear the seq of a later one', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const first = source.dispatch('reset', resetMessage());
  const second = source.dispatch('reset', resetMessage());
  loads[1](30);
  await second;
  loads[0](null);
  await first;
  assert.equal(stream.lastId, 30);
  await source.dispatch('tile', tileMessage('32'));
  assert.equal(stream.lostEvents, 1);
});

test('an earlier reset load that succeeds after a later one failed does not set the last id', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  const first = source.dispatch('reset', resetMessage());
  const second = source.dispatch('reset', resetMessage());
  loads[1](null);
  await second;
  loads[0](20);
  await first;
  assert.equal(stream.lastId, null);
  await source.dispatch('tile', tileMessage('31'));
  assert.equal(stream.lostEvents, 0);
});

test('a platform event with no id while the reset load runs leaves the last id unknown and the counter as it is', async () => {
  const { stream, source, loads } = heldLoads({ lastId: 5 });
  await source.dispatch('tile', tileMessage('6'));
  const reset = source.dispatch('reset', resetMessage());
  await source.dispatch('platform', platformMessage());
  assert.equal(stream.lastId, null);
  assert.equal(stream.lostEvents, 0);
  loads[0](20);
  await reset;
  assert.equal(stream.lastId, 20);
});

test('each tile is handed on with the id of its event', async () => {
  const handed: [Tile, number][] = [];
  const { source } = openWith({ lastId: 5, onTile: (tile, seq) => handed.push([tile, seq]) });
  await source.dispatch('tile', tileMessage('6'));
  assert.deepEqual(handed, [[TILE, 6]]);
});
