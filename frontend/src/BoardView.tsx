import { memo, useCallback, useRef } from 'react';
import type { FetchFn } from './api';
import { BOARD_SIZE, cellKey } from './board-state';
import type { EventSourceCtor, Stream } from './stream';
import { useBoard } from './use-board';

interface BoardViewProps {
  fetchFn?: FetchFn;
  size?: number;
  EventSourceFn?: EventSourceCtor;
  onStream?: (stream: Stream) => void;
}

const FIRST_COLOR = '#1f6feb';

interface CellProps {
  x: number;
  y: number;
  color: string | undefined;
  onPick: (x: number, y: number) => void;
}

const Cell = memo(function Cell({ x, y, color, onPick }: Readonly<CellProps>) {
  return (
    <button
      type="button"
      className="cell"
      style={{ backgroundColor: color }}
      onClick={() => {
        onPick(x, y);
      }}
    />
  );
});

export function BoardView({
  fetchFn = globalThis.fetch,
  size = BOARD_SIZE,
  EventSourceFn = globalThis.EventSource,
  onStream,
}: Readonly<BoardViewProps>) {
  const { board, message, place } = useBoard(fetchFn, EventSourceFn, onStream);
  const chosen = useRef<HTMLInputElement>(null);
  const pick = useCallback(
    (x: number, y: number) => {
      place({ x, y, color: chosen.current?.value ?? FIRST_COLOR });
    },
    [place],
  );
  const spots = Array.from({ length: size * size }, (_, index) => ({
    x: index % size,
    y: Math.floor(index / size),
  }));
  return (
    <>
      <p>
        <label>
          Color <input id="color" type="color" defaultValue={FIRST_COLOR} ref={chosen} />
        </label>{' '}
        <span id="status" role="status">
          {message}
        </span>
      </p>
      <div
        id="board"
        className="board"
        style={{ gridTemplateColumns: `repeat(${String(size)}, 1.5rem)` }}
      >
        {spots.map(({ x, y }) => (
          <Cell key={cellKey(x, y)} x={x} y={y} color={board.cells[cellKey(x, y)]} onPick={pick} />
        ))}
      </div>
    </>
  );
}
