export const BOARD_SIZE = 16;

export interface Tile {
  x: number;
  y: number;
  color: string;
}

export interface Snapshot {
  seq: number;
  tiles: readonly Tile[];
}

export interface BoardState {
  seq: number;
  cells: Readonly<Record<string, string>>;
  streamed: Readonly<Record<string, { tile: Tile; seq: number }>>;
}

export const EMPTY_BOARD: BoardState = { seq: 0, cells: {}, streamed: {} };

export function cellKey(x: number, y: number): string {
  return `${String(x)},${String(y)}`;
}

export function withPlacedTile(board: BoardState, tile: Tile): BoardState {
  return { ...board, cells: { ...board.cells, [cellKey(tile.x, tile.y)]: tile.color } };
}

export function withStreamedTile(board: BoardState, tile: Tile, seq: number): BoardState {
  const key = cellKey(tile.x, tile.y);
  const held = board.streamed[key] as BoardState['streamed'][string] | undefined;
  const heldSeq = held?.seq ?? 0;
  if (seq > 0 && (seq <= board.seq || seq < heldSeq)) return board;
  const streamed = { ...board.streamed, [key]: { tile, seq } };
  return withPlacedTile({ ...board, streamed }, tile);
}

export function withSnapshot(board: BoardState, snapshot: Snapshot): BoardState {
  const newer = Object.values(board.streamed)
    .filter((entry) => entry.seq > snapshot.seq)
    .map((entry) => entry.tile);
  return [...snapshot.tiles, ...newer].reduce(withPlacedTile, { ...board, seq: snapshot.seq });
}
