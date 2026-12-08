import { onlineManager } from '@tanstack/react-query';
import { expect, onTestFinished, test, vi } from 'vitest';
import type { BoardState } from './board-state';
import {
  answerHeld,
  cellAt,
  chooseColor,
  clickCell,
  emptySnapshot,
  fakeFetch,
  heldReply,
  markupWithNoProps,
  paintedCells,
  reply,
  showBoard,
  showBoardWithNoFetchFn,
  statusText,
  type Call,
} from './board-test-support';
import { BOARD_KEY } from './use-board';

function acceptWrites(call: Call): Response {
  return call.method === 'POST' ? reply(201, { seq: 1 }) : emptySnapshot();
}

function snapshotOf(seq: number, color: string): Response {
  return reply(200, { seq, tiles: [{ x: 1, y: 1, color }] });
}

test('the snapshot draws each of its two tiles at its own cell and in its own color', async () => {
  const { fetchFn } = fakeFetch(() =>
    reply(200, {
      seq: 2,
      tiles: [
        { x: 1, y: 2, color: 'red' },
        { x: 3, y: 0, color: '#00ff00' },
      ],
    }),
  );
  await showBoard(fetchFn);
  expect(cellAt(1, 2).style.backgroundColor).toBe('red');
  expect(cellAt(3, 0).style.backgroundColor).toBe('rgb(0, 255, 0)');
  expect(paintedCells()).toHaveLength(2);
});

test('a click on a cell sends one POST to /api/tiles with its x, y and the chosen color', async () => {
  const { fetchFn, calls } = fakeFetch(acceptWrites);
  await showBoard(fetchFn);
  chooseColor('#ff0000');
  await clickCell(4, 5);
  const posts = calls.filter((call) => call.method === 'POST');
  expect(posts, 'the click did not send exactly one POST').toHaveLength(1);
  expect(posts[0]?.url).toBe('/api/tiles');
  expect(posts[0]?.body).toStrictEqual({ x: 4, y: 5, color: '#ff0000' });
});

test('a write the server answers with 500 draws no tile and shows a short message', async () => {
  const { fetchFn } = fakeFetch((call) =>
    call.method === 'POST' ? reply(500, {}) : emptySnapshot(),
  );
  await showBoard(fetchFn);
  await clickCell(4, 5);
  expect(cellAt(4, 5).style.backgroundColor, 'the failed write drew a tile').toBe('');
  expect(paintedCells()).toHaveLength(0);
  expect(statusText()).toBe('Could not place the tile. Try again.');
});

test('a write that never reaches the server draws no tile and shows the same short message', async () => {
  const { fetchFn } = fakeFetch((call) => {
    if (call.method === 'POST') throw new TypeError('network down');
    return emptySnapshot();
  });
  await showBoard(fetchFn);
  await clickCell(4, 5);
  expect(paintedCells()).toHaveLength(0);
  expect(statusText()).toBe('Could not place the tile. Try again.');
});

function leavingAddresses() {
  const assign = vi.fn<(address: string) => void>();
  vi.stubGlobal('location', { assign });
  return assign;
}

function refusingWrites(status: number) {
  return fakeFetch((call) => (call.method === 'POST' ? reply(status, {}) : emptySnapshot()));
}

test('a write the server answers with 401 sends the visitor to the sign-in page and draws no tile', async () => {
  const assign = leavingAddresses();
  await showBoard(refusingWrites(401).fetchFn);
  await clickCell(4, 5);
  expect(assign.mock.calls).toStrictEqual([['/oauth2/authorization/golden-path']]);
  expect(paintedCells()).toHaveLength(0);
});

test.each([403, 500])(
  'a write the server answers with %i keeps the visitor on the page',
  async (status) => {
    const assign = leavingAddresses();
    await showBoard(refusingWrites(status).fetchFn);
    await clickCell(4, 5);
    expect(assign).not.toHaveBeenCalled();
    expect(statusText()).toBe('Could not place the tile. Try again.');
  },
);

test('the page keeps the seq of the snapshot for the stream that follows', async () => {
  const { fetchFn } = fakeFetch(() => reply(200, { seq: 7, tiles: [] }));
  const { client } = await showBoard(fetchFn);
  expect(client.getQueryData<BoardState>(BOARD_KEY)?.seq).toBe(7);
});

test('every call the page makes goes to a path under /api', async () => {
  const { fetchFn, calls } = fakeFetch(acceptWrites);
  await showBoard(fetchFn);
  await clickCell(0, 0);
  expect(
    calls.length,
    'the page made fewer calls than the load and the click',
  ).toBeGreaterThanOrEqual(2);
  for (const call of calls) {
    expect(call.url.startsWith('/api/'), `a call goes outside /api: ${call.url}`).toBe(true);
  }
});

test('a tile outside the board is not drawn and does not stop the tiles inside it from drawing', async () => {
  const { fetchFn } = fakeFetch(() =>
    reply(200, {
      seq: 2,
      tiles: [
        { x: 6, y: 0, color: 'red' },
        { x: 0, y: 1, color: 'blue' },
      ],
    }),
  );
  await showBoard(fetchFn);
  expect(cellAt(0, 1).style.backgroundColor).toBe('blue');
  expect(paintedCells()).toHaveLength(1);
});

test('a snapshot the server refuses draws no tile and shows a short message', async () => {
  const { fetchFn } = fakeFetch(() => reply(500, {}));
  await showBoard(fetchFn);
  expect(paintedCells()).toHaveLength(0);
  expect(statusText()).toBe('Could not load the board. Reload the page.');
});

test('a write the server accepts draws its tile and clears the message of the failed write before it', async () => {
  let status = 500;
  const { fetchFn } = fakeFetch((call) =>
    call.method === 'POST' ? reply(status, { seq: 1 }) : emptySnapshot(),
  );
  await showBoard(fetchFn);
  await clickCell(4, 5);
  status = 201;
  chooseColor('#ff0000');
  await clickCell(2, 3);
  expect(cellAt(2, 3).style.backgroundColor).toBe('rgb(255, 0, 0)');
  expect(paintedCells()).toHaveLength(1);
  expect(statusText()).toBe('');
});

test('the snapshot of an earlier load that returns last does not paint over the later one', async () => {
  const earlier = heldReply();
  const { client, showAgain } = await showBoard(fakeFetch(() => earlier.response).fetchFn);
  await showAgain(fakeFetch(() => snapshotOf(30, 'green')).fetchFn);
  await answerHeld(earlier, snapshotOf(20, 'blue'));
  expect(cellAt(1, 1).style.backgroundColor).toBe('green');
  expect(client.getQueryData<BoardState>(BOARD_KEY)?.seq).toBe(30);
});

test('an earlier load that fails after a later one succeeded shows no failure message', async () => {
  const earlier = heldReply();
  const { showAgain } = await showBoard(fakeFetch(() => earlier.response).fetchFn);
  await showAgain(fakeFetch(() => snapshotOf(30, 'green')).fetchFn);
  await answerHeld(earlier, reply(500, {}));
  expect(statusText()).toBe('');
});

test('a load that succeeds clears the message of the load that failed before it', async () => {
  const { showAgain } = await showBoard(fakeFetch(() => reply(500, {})).fetchFn);
  await showAgain(fakeFetch(emptySnapshot).fetchFn);
  expect(statusText()).toBe('');
});

test('a browser that says it is offline still loads the board and places a tile', async () => {
  onlineManager.setOnline(false);
  onTestFinished(() => {
    onlineManager.setOnline(true);
  });
  const { fetchFn, calls } = fakeFetch(acceptWrites);
  await showBoard(fetchFn);
  await clickCell(0, 0);
  expect(calls.map((call) => call.method)).toStrictEqual(['GET', 'POST']);
});

test('the board keeps the ids, classes, role and first color of the JavaScript page', async () => {
  await showBoard(fakeFetch(emptySnapshot).fetchFn);
  const board = document.querySelector<HTMLElement>('#board');
  expect(board?.className).toBe('board');
  expect(board?.style.gridTemplateColumns).toBe('repeat(6, 1.5rem)');
  expect(board?.querySelectorAll('button.cell[type="button"]')).toHaveLength(36);
  expect(document.querySelector('#status')?.getAttribute('role')).toBe('status');
  expect(document.querySelector<HTMLInputElement>('input#color[type="color"]')?.value).toBe(
    '#1f6feb',
  );
});

test('a board with no size has 16 columns and 16 by 16 cells', () => {
  const markup = markupWithNoProps();
  expect(markup).toContain('grid-template-columns:repeat(16, 1.5rem)');
  expect(markup.match(/class="cell"/g)).toHaveLength(256);
});

test('a board with no fetchFn loads through the global fetch', async () => {
  const { fetchFn, calls } = fakeFetch(emptySnapshot);
  await showBoardWithNoFetchFn(fetchFn);
  expect(calls.map((call) => call.url)).toStrictEqual(['/api/tiles']);
});
