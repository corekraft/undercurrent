import { act, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { App } from './App';
import { actedEventSource, fakeFetch, heldReply, reply, settle } from './board-test-support';
import { COCKPIT_FILE_PATH, COCKPIT_SNAPSHOT_PATH, FLAGS_PATH, TILES_PATH } from './api';
import { COCKPIT_SCREEN_FLAG } from './flags';

const TILES_ANSWER = { seq: 1, tiles: [{ x: 0, y: 0, color: 'red' }] };
const COCKPIT_FILE_TEXT = readFileSync(
  join(import.meta.dirname, '..', '..', 'schema', 'fixtures', 'plan-undercurrent.json'),
  'utf8',
);
const REFUSED_COCKPIT_TEXT = COCKPIT_FILE_TEXT.replace('Build the cockpit', 'Build ghp_ the cockpit');

function fakePlatform(
  flagsReply: () => Response | Promise<Response> = () => reply(200, {}),
  cockpitFile: string | null = COCKPIT_FILE_TEXT,
) {
  const { fetchFn, calls } = fakeFetch((call) => {
    if (call.url === FLAGS_PATH) return flagsReply();
    if (call.url === COCKPIT_SNAPSHOT_PATH) return reply(404, {});
    if (call.url === COCKPIT_FILE_PATH) {
      return cockpitFile === null ? reply(404, {}) : new Response(cockpitFile, { status: 200 });
    }
    return reply(200, TILES_ANSWER);
  });
  const { EventSourceFn, sources } = actedEventSource();
  vi.stubGlobal('fetch', fetchFn);
  vi.stubGlobal('EventSource', EventSourceFn);
  return { calls, sources };
}

function cellColors(within: string): string[] {
  const cells = document.querySelectorAll<HTMLElement>(`${within} .cell`);
  return [...cells].map((cell) => cell.style.backgroundColor);
}

test('App draws a board of 256 cells from the tiles that /api/tiles answers', async () => {
  const { calls } = fakePlatform();
  render(<App />);
  await settle();
  expect(cellColors('#board')).toHaveLength(256);
  expect(cellColors('#board')[0]).toBe('red');
  expect(calls.map((call) => call.url).sort((left, right) => left.localeCompare(right))).toStrictEqual([FLAGS_PATH, TILES_PATH]);
});

test('App shows no cockpit card while the cockpit flag is off', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: false }));
  render(<App />);
  await settle();
  expect(document.querySelector('section.cockpit')).toBeNull();
  expect(document.querySelectorAll('article.cockpit-card')).toHaveLength(0);
});

test('App holds the cockpit alone, with no Ribbon and no BoardView, while the cockpit flag is on and a snapshot is on screen', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }));
  render(<App />);
  await settle();
  expect(document.querySelectorAll('article.cockpit-card')).toHaveLength(1);
  expect(document.querySelector('.ribbon')).toBeNull();
  expect(document.getElementById('board')).toBeNull();
});

test('App holds the Ribbon and the BoardView, and no cockpit, while the cockpit flag is off', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: false }));
  render(<App />);
  await settle();
  expect(document.querySelector('.ribbon')).not.toBeNull();
  expect(document.querySelector('section.cockpit')).toBeNull();
  expect(cellColors('#board')).toHaveLength(256);
});

test('App holds the Ribbon and the BoardView, and no cockpit, while the flags are still loading', async () => {
  fakePlatform(() => heldReply().response);
  render(<App />);
  await settle();
  expect(document.querySelector('.ribbon')).not.toBeNull();
  expect(document.querySelector('section.cockpit')).toBeNull();
  expect(cellColors('#board')).toHaveLength(256);
});

test('App holds the Ribbon and the BoardView, and no cockpit, while the cockpit flag is on and no snapshot is readable', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }), null);
  render(<App />);
  await settle();
  expect(document.querySelector('.ribbon')).not.toBeNull();
  expect(document.querySelector('section.cockpit')).toBeNull();
  expect(cellColors('#board')).toHaveLength(256);
});

test('App shows the current plan step as the big text of the summary while the cockpit flag is on', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }));
  render(<App />);
  await settle();
  expect(document.querySelector('.summary-now-text')?.textContent).toBe('Now: Research and decisions');
});

test('App shows no current plan step in the summary while the cockpit flag is off', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: false }));
  render(<App />);
  await settle();
  expect(document.querySelector('.summary-now')).toBeNull();
});

test('App says file on the card of a snapshot read from the snapshot file', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }));
  render(<App />);
  await settle();
  expect(document.querySelector('article.cockpit-card .source')?.textContent).toBe('file');
});

test('App refuses a snapshot file that fails the redaction check, and shows no card', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }), REFUSED_COCKPIT_TEXT);
  render(<App />);
  await settle();
  expect(document.querySelectorAll('article.cockpit-card')).toHaveLength(0);
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('holds a token or a private path');
});

test('App holds the Ribbon and the BoardView, beside the refusal alert, while the cockpit flag is on and the snapshot file is refused', async () => {
  fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true }), REFUSED_COCKPIT_TEXT);
  render(<App />);
  await settle();
  expect(document.querySelector('[role="alert"]')).not.toBeNull();
  expect(document.querySelector('.ribbon')).not.toBeNull();
  expect(cellColors('#board')).toHaveLength(256);
});

test('App keeps the board and shows no cockpit card when the flags endpoint is missing', async () => {
  fakePlatform(() => reply(404, {}));
  render(<App />);
  await settle();
  expect(document.querySelector('section.cockpit')).toBeNull();
  expect(cellColors('#board')).toHaveLength(256);
});

test('App opens one event stream, and keeps it when App renders again and the board changes', async () => {
  const { sources } = fakePlatform();
  const view = render(<App />);
  await settle();
  view.rerender(<App />);
  await settle();
  await sources[0]?.dispatch('tile', { data: '{"x":1,"y":0,"color":"blue"}', id: '2' });
  view.rerender(<App />);
  await settle();
  expect(cellColors('#board').slice(0, 2)).toStrictEqual(['red', 'blue']);
  expect(sources.map(({ url, closed }) => ({ url, closed }))).toStrictEqual([
    { url: '/api/events', closed: false },
  ]);
});

const AVAILABILITY_FLAG = 'undercurrent.cockpit-availability';
const AVAILABILITY_ROUTE = '/api/cockpit/availability';

function asksFor(calls: { readonly url: string }[], url: string): number {
  return calls.filter((call) => call.url === url).length;
}

async function passTime(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

test('App never asks the availability route while the availability flag is off', async () => {
  const { calls } = fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true, [AVAILABILITY_FLAG]: false }));
  render(<App />);
  await settle();
  expect(asksFor(calls, AVAILABILITY_ROUTE)).toBe(0);
});

test('App asks the availability route at once and again every 30 seconds, while the availability flag is on', async () => {
  vi.useFakeTimers();
  try {
    const { calls } = fakePlatform(() => reply(200, { [COCKPIT_SCREEN_FLAG]: true, [AVAILABILITY_FLAG]: true }));
    render(<App />);
    await passTime(0);
    await passTime(0);
    expect(asksFor(calls, AVAILABILITY_ROUTE)).toBe(1);
    await passTime(30_000);
    expect(asksFor(calls, AVAILABILITY_ROUTE)).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

test('App places the ribbon above the board', () => {
  const markup = renderToStaticMarkup(<App />);
  expect(markup.indexOf('class="ribbon"')).toBeGreaterThanOrEqual(0);
  expect(markup.indexOf('class="ribbon"')).toBeLessThan(markup.indexOf('id="board"'));
});

test('App places the deploys counter inside the ribbon, above the board', () => {
  const markup = renderToStaticMarkup(<App />);
  expect(markup.indexOf('id="deploys"')).toBeGreaterThan(markup.indexOf('class="ribbon"'));
  expect(markup.indexOf('id="deploys"')).toBeLessThan(markup.indexOf('id="board"'));
});

test('main refuses a page that has no element with the id root', async () => {
  document.body.innerHTML = '';
  await expect(import('./main')).rejects.toThrow('the page has no element with the id root');
});

test('main renders App into the element with the id root', async () => {
  vi.resetModules();
  fakePlatform();
  document.body.innerHTML = '<div id="root"></div>';
  await act(() => import('./main'));
  await settle();
  expect(cellColors('#root #board')).toHaveLength(256);
});

test('main renders no board and sends the visitor to sign-in after a redirect answer from whoami', async () => {
  vi.resetModules();
  sessionStorage.clear();
  const assign = vi.fn<(url: string) => void>();
  vi.stubGlobal('location', { pathname: '/', assign });
  vi.stubGlobal('fetch', () => Promise.resolve({ type: 'opaqueredirect' } as Response));
  document.body.innerHTML = '<div id="root"></div>';
  try {
    await act(() => import('./main'));
    await settle();
    expect(assign).toHaveBeenCalledWith('/oauth2/authorization/golden-path');
    expect(document.getElementById('board')).toBeNull();
    expect(document.getElementById('root')?.innerHTML).toBe('');
  } finally {
    vi.unstubAllGlobals();
  }
});
