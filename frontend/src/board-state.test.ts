import { expect, test } from 'vitest';
import { EMPTY_BOARD, cellKey, withSnapshot, withStreamedTile } from './board-state';

const red = { x: 1, y: 2, color: 'red' };
const blue = { x: 1, y: 2, color: 'blue' };

test('a late snapshot does not replace a newer streamed tile', () => {
  const streamed = withStreamedTile(EMPTY_BOARD, red, 11);
  const board = withSnapshot(streamed, { seq: 10, tiles: [blue] });
  expect(board.cells[cellKey(1, 2)]).toBe('red');
});

test('a second snapshot does not replace a newer streamed tile either', () => {
  const streamed = withStreamedTile(EMPTY_BOARD, red, 11);
  const once = withSnapshot(streamed, { seq: 10, tiles: [blue] });
  const twice = withSnapshot(once, { seq: 10, tiles: [blue] });
  expect(twice.cells[cellKey(1, 2)]).toBe('red');
});

test.each([7, 10])(
  'a streamed tile with seq %i, which the snapshot covers, changes nothing',
  (seq) => {
    const snapshotted = withSnapshot(EMPTY_BOARD, { seq: 10, tiles: [] });
    const board = withStreamedTile(snapshotted, red, seq);
    expect(board).toEqual(snapshotted);
  },
);

test('a streamed tile with seq 0 is taken, and a later snapshot that names its cell replaces its color', () => {
  const streamed = withStreamedTile(EMPTY_BOARD, red, 0);
  expect(streamed.cells[cellKey(1, 2)]).toBe('red');
  const board = withSnapshot(streamed, { seq: 5, tiles: [blue] });
  expect(board.cells[cellKey(1, 2)]).toBe('blue');
});

test('a snapshot does not clear a cell that it does not name', () => {
  const placed = withSnapshot(EMPTY_BOARD, { seq: 3, tiles: [red] });
  const board = withSnapshot(placed, { seq: 4, tiles: [{ x: 5, y: 5, color: 'green' }] });
  expect(board.cells[cellKey(1, 2)]).toBe('red');
  expect(board.cells[cellKey(5, 5)]).toBe('green');
});
