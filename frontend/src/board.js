import { openStream } from './stream.js';

export const BOARD_SIZE = 16;
export const TILES_PATH = '/api/tiles';

const LOAD_FAILED = 'Could not load the board. Reload the page.';
const WRITE_FAILED = 'Could not place the tile. Try again.';

export async function start(
  doc,
  fetchFn = globalThis.fetch,
  EventSourceFn = globalThis.EventSource,
) {
  const board = createBoard(doc, fetchFn);
  const seq = await board.load();
  const stream = openStream({
    EventSourceFn,
    onTile: board.draw,
    onReset: board.load,
    lastId: seq,
  });
  return { ...board, stream };
}

function createBoard(doc, fetchFn) {
  const root = doc.getElementById('board');
  const status = doc.getElementById('status');
  const color = doc.getElementById('color');
  const cells = [];
  const state = { seq: 0 };

  root.style.gridTemplateColumns = `repeat(${BOARD_SIZE}, 1.5rem)`;
  for (let y = 0; y < BOARD_SIZE; y += 1) {
    for (let x = 0; x < BOARD_SIZE; x += 1) {
      const cell = doc.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.addEventListener('click', () => place(x, y));
      root.appendChild(cell);
      cells.push(cell);
    }
  }

  function say(message) {
    status.textContent = message;
  }

  function draw(tile) {
    const inside =
      tile.x >= 0 && tile.y >= 0 && tile.x < BOARD_SIZE && tile.y < BOARD_SIZE;
    if (!inside) return;
    cells[tile.y * BOARD_SIZE + tile.x].style.backgroundColor = tile.color;
  }

  async function load() {
    try {
      const response = await fetchFn(TILES_PATH);
      if (!response.ok) {
        say(LOAD_FAILED);
        return null;
      }
      const snapshot = await response.json();
      state.seq = snapshot.seq;
      snapshot.tiles.forEach((tile) => draw(tile));
      say('');
      return snapshot.seq;
    } catch {
      say(LOAD_FAILED);
      return null;
    }
  }

  async function place(x, y) {
    const tile = { x, y, color: color.value };
    try {
      const response = await fetchFn(TILES_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tile),
      });
      if (!response.ok) {
        say(WRITE_FAILED);
        return;
      }
      draw(tile);
      say('');
    } catch {
      say(WRITE_FAILED);
    }
  }

  return { state, load, place, draw };
}
