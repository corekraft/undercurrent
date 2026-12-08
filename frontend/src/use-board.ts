import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { postTile, snapshotLoader, type FetchFn } from './api';
import {
  EMPTY_BOARD,
  withPlacedTile,
  withSnapshot,
  type BoardState,
  type Tile,
} from './board-state';

export const BOARD_KEY = ['board'] as const;

const LOAD_FAILED = 'Could not load the board. Reload the page.';
const WRITE_FAILED = 'Could not place the tile. Try again.';

export function useBoard(fetchFn: FetchFn) {
  const client = useQueryClient();
  const [message, setMessage] = useState('');
  const loads = useRef(0);
  const { data = EMPTY_BOARD } = useQuery<BoardState>({
    queryKey: BOARD_KEY,
    queryFn: skipToken,
    gcTime: Infinity,
  });

  const write = useCallback(
    (change: (board: BoardState) => BoardState) => {
      client.setQueryData<BoardState>(BOARD_KEY, (board = EMPTY_BOARD) => change(board));
    },
    [client],
  );

  const load = useCallback(async (): Promise<number | null> => {
    loads.current += 1;
    const mine = loads.current;
    try {
      const snapshot = await client.query({
        queryKey: ['tiles', mine],
        queryFn: snapshotLoader(fetchFn),
        gcTime: 0,
      });
      if (mine !== loads.current) return null;
      write((board) => withSnapshot(board, snapshot));
      setMessage('');
      return snapshot.seq;
    } catch {
      if (mine === loads.current) setMessage(LOAD_FAILED);
      return null;
    }
  }, [client, fetchFn, write]);

  useEffect(() => {
    async function start() {
      await load();
    }
    void start();
  }, [load]);

  const { mutate: place } = useMutation({
    mutationFn: (tile: Tile) => postTile(fetchFn, tile),
    onSuccess: (_, tile) => {
      write((board) => withPlacedTile(board, tile));
      setMessage('');
    },
    onError: () => {
      setMessage(WRITE_FAILED);
    },
  });

  return { board: data, message, place };
}
