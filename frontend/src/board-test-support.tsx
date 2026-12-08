import { notifyManager, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, vi } from 'vitest';
import type { FetchFn } from './api';
import { BoardView } from './BoardView';
import { fakeEventSource, type FakeMessage } from './fake-event-source';
import { createQueryClient } from './query-client';
import type { Stream } from './stream';

const SIZE = 6;

export interface Call {
  url: string;
  method: string;
  body: unknown;
}

export function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

export function emptySnapshot(): Response {
  return reply(200, { seq: 0, tiles: [] });
}

export function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchFn: FetchFn = async (input, init) => {
    const call: Call = {
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    calls.push(call);
    return respond(call);
  };
  return { fetchFn, calls };
}

export function heldReply() {
  let answer: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  return { response, answer };
}

export async function settle(): Promise<void> {
  await act(
    () =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      }),
  );
}

export function actedEventSource() {
  const recorded = fakeEventSource();

  class Acted extends recorded.EventSourceFn {
    override dispatch(type: string, message: FakeMessage): Promise<unknown> {
      let heard: Promise<unknown> = Promise.resolve();
      act(() => {
        heard = super.dispatch(type, message);
      });
      return heard.then(settle);
    }
  }

  return { EventSourceFn: Acted, sources: recorded.sources };
}

export async function showBoard(fetchFn: FetchFn) {
  const client = createQueryClient();
  const { EventSourceFn, sources } = actedEventSource();
  const streams: Stream[] = [];
  function onStream(stream: Stream): void {
    streams.push(stream);
  }
  function boardWith(currentFetchFn: FetchFn) {
    return (
      <QueryClientProvider client={client}>
        <BoardView
          fetchFn={currentFetchFn}
          size={SIZE}
          EventSourceFn={EventSourceFn}
          onStream={onStream}
        />
      </QueryClientProvider>
    );
  }
  const view = render(boardWith(fetchFn));
  await settle();
  async function showAgain(nextFetchFn: FetchFn): Promise<void> {
    view.rerender(boardWith(nextFetchFn));
    await settle();
  }
  return { client, showAgain, sources, streams, remove: view.unmount };
}

export async function showBoardWithNoFetchFn(globalFetch: FetchFn) {
  const { EventSourceFn, sources } = actedEventSource();
  vi.stubGlobal('fetch', globalFetch);
  vi.stubGlobal('EventSource', EventSourceFn);
  render(
    <QueryClientProvider client={createQueryClient()}>
      <BoardView size={SIZE} />
    </QueryClientProvider>,
  );
  await settle();
  return sources;
}

export function markupWithNoProps(): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={createQueryClient()}>
      <BoardView />
    </QueryClientProvider>,
  );
}

function elementById(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`the page has no element with the id ${id}`);
  return found;
}

function cells(): HTMLElement[] {
  return [...elementById('board').querySelectorAll<HTMLElement>('.cell')];
}

export function cellAt(x: number, y: number): HTMLElement {
  const cell = cells().at(y * SIZE + x);
  if (cell === undefined) throw new Error(`the board has no cell ${String(x)},${String(y)}`);
  return cell;
}

export function paintedCells(): HTMLElement[] {
  return cells().filter((cell) => cell.style.backgroundColor !== '');
}

export function statusText(): string | null {
  return elementById('status').textContent;
}

export function chooseColor(color: string): void {
  fireEvent.change(elementById('color'), { target: { value: color } });
}

export async function clickCell(x: number, y: number): Promise<void> {
  fireEvent.click(cellAt(x, y));
  await settle();
}

export async function answerHeld(
  held: ReturnType<typeof heldReply>,
  response: Response,
): Promise<void> {
  held.answer(response);
  await settle();
}

notifyManager.setScheduler(queueMicrotask);

beforeAll(async () => {
  const painted = { seq: 1, tiles: [{ x: 0, y: 0, color: '#000000' }] };
  await showBoard(fakeFetch(() => reply(200, painted)).fetchFn);
  chooseColor('#ffffff');
  await clickCell(1, 0);
  paintedCells();
  cleanup();
  markupWithNoProps();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
