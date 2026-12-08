import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { postTile, SIGN_IN_ADDRESS, SignInRequired, snapshotLoader, type FetchFn } from './api';
import {
  EMPTY_BOARD,
  withSnapshot,
  withStreamedTile,
  type BoardState,
  type Tile,
} from './board-state';
import { openStream, type EventSourceCtor, type Stream } from './stream';
import {
  EMPTY_RIBBON,
  RIBBON_KEY,
  withLostEvents,
  withPlatform,
  type RibbonState,
} from './ribbon-state';

export const BOARD_KEY = ['board'] as const;

const LOAD_FAILED = 'Could not load the board. Reload the page.';
const WRITE_FAILED = 'Could not place the tile. Try again.';

export function useBoard(
  fetchFn: FetchFn,
  EventSourceFn: EventSourceCtor,
  onStream?: (stream: Stream) => void,
) {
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

  const writeRibbon = useCallback(
    (change: (ribbon: RibbonState) => RibbonState) => {
      client.setQueryData<RibbonState>(RIBBON_KEY, (ribbon = EMPTY_RIBBON) => change(ribbon));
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
    const opened: Stream[] = [];
    let left = false;
    async function start() {
      const seq = await load();
      if (left) return;
      const stream = openStream({
        EventSourceFn,
        onTile: (tile, tileSeq) => {
          write((board) => withStreamedTile(board, tile, tileSeq));
        },
        onPlatform: (platform) => {
          writeRibbon((ribbon) => withPlatform(ribbon, platform));
        },
        onLost: (lostEvents) => {
          writeRibbon((ribbon) => withLostEvents(ribbon, lostEvents));
        },
        onReset: load,
        lastId: seq,
      });
      opened.push(stream);
      onStream?.(stream);
    }
    void start();
    return () => {
      left = true;
      for (const stream of opened) stream.close();
    };
  }, [load, write, writeRibbon, EventSourceFn, onStream]);

  const { mutate: place } = useMutation({
    mutationFn: (tile: Tile) => postTile(fetchFn, tile),
    onSuccess: (answer, tile) => {
      write((board) => withStreamedTile(board, tile, answer.seq));
      setMessage('');
    },
    onError: (error) => {
      if (error instanceof SignInRequired) {
        globalThis.location.assign(SIGN_IN_ADDRESS);
      } else {
        setMessage(WRITE_FAILED);
      }
    },
  });

  return { board: data, message, place };
}
