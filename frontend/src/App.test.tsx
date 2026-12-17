import { focusManager } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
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

const HEARTBEAT_FLAG = 'undercurrent.cockpit-heartbeat';
const BOARD_LOADS_BEFORE_FLAGS = 1;
const PODS_UP = { state: 'up', parts: [{ name: 'undercurrent-bff', availableReplicas: 1, specReplicas: 1 }], checkedAt: '2026-12-16T09:00:00Z' };

function beating(flags: Record<string, boolean>, tilesReply: () => Response, unreachable: () => boolean = () => false, fileText: () => string = () => COCKPIT_FILE_TEXT) {
  const { fetchFn, calls } = fakeFetch((call) => {
    if (unreachable()) return Promise.reject(new TypeError('network down'));
    if (call.url === FLAGS_PATH) return reply(200, flags);
    if (call.url === COCKPIT_SNAPSHOT_PATH) return reply(404, {});
    if (call.url === COCKPIT_FILE_PATH) return new Response(fileText(), { status: 200 });
    if (call.url === AVAILABILITY_ROUTE) return reply(200, PODS_UP);
    return tilesReply();
  });
  vi.stubGlobal('fetch', fetchFn);
  vi.stubGlobal('EventSource', actedEventSource().EventSourceFn);
  return calls;
}

const ALL_FLAGS = { [COCKPIT_SCREEN_FLAG]: true, [AVAILABILITY_FLAG]: true, [HEARTBEAT_FLAG]: true };

function bigWord(): string | null | undefined {
  return document.querySelector('.summary-availability')?.textContent;
}

async function openCockpit(): Promise<void> {
  vi.useFakeTimers();
  render(<App />);
  await passTime(0);
  await passTime(0);
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('App never makes a heartbeat check and shows the box as before while the heartbeat flag is off', async () => {
  const calls = beating({ ...ALL_FLAGS, [HEARTBEAT_FLAG]: false }, () => reply(200, TILES_ANSWER));
  await openCockpit();
  await passTime(60_000);
  expect(asksFor(calls, TILES_PATH)).toBe(BOARD_LOADS_BEFORE_FLAGS);
  expect(bigWord()).toBe('Up');
  expect(document.querySelector('.summary-beat')).toBeNull();
});

test('App checks the tiles route at once and every 30 seconds, and shows Up after a good check', async () => {
  const calls = beating(ALL_FLAGS, () => reply(200, TILES_ANSWER));
  await openCockpit();
  expect(asksFor(calls, TILES_PATH)).toBe(BOARD_LOADS_BEFORE_FLAGS + 1);
  await passTime(30_000);
  expect(asksFor(calls, TILES_PATH)).toBe(BOARD_LOADS_BEFORE_FLAGS + 2);
  expect(bigWord()).toBe('Up');
});

test('App shows Down after two failed checks in a row and Up again after a good one', async () => {
  let good = true;
  beating(ALL_FLAGS, () => (good ? reply(200, TILES_ANSWER) : reply(502, {})));
  await openCockpit();
  good = false;
  await passTime(30_000);
  expect(bigWord()).toBe('Up');
  await passTime(30_000);
  expect(bigWord()).toBe('Down');
  good = true;
  await passTime(30_000);
  expect(bigWord()).toBe('Up');
});

test('App shows Cannot tell, not Down, and makes no check while the browser is offline', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const calls = beating(ALL_FLAGS, () => reply(502, {}));
  await openCockpit();
  await passTime(90_000);
  expect(asksFor(calls, TILES_PATH)).toBe(BOARD_LOADS_BEFORE_FLAGS);
  expect(bigWord()).toBe('Cannot tell');
});

test('App keeps the cockpit and shows Down when the app stops, the tab gets focus back and two checks fail', async () => {
  let stopped = false;
  beating(ALL_FLAGS, () => reply(200, TILES_ANSWER), () => stopped);
  await openCockpit();
  expect(bigWord()).toBe('Up');
  stopped = true;
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
  });
  await passTime(30_000);
  await passTime(30_000);
  expect(document.querySelector('section.cockpit')).not.toBeNull();
  expect(document.getElementById('board')).toBeNull();
  expect(bigWord()).toBe('Down');
});

test('App keeps the cockpit when a later snapshot is refused, since only a good answer changes it', async () => {
  let text = COCKPIT_FILE_TEXT;
  beating(ALL_FLAGS, () => reply(200, TILES_ANSWER), () => false, () => text);
  await openCockpit();
  text = REFUSED_COCKPIT_TEXT;
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(document.querySelector('section.cockpit')).not.toBeNull();
  expect(document.querySelector('[role=alert]')).toBeNull();
});

const SNAPSHOT_EVERY_MS = 60_000;

function refreshing(flags: Record<string, boolean>, snapshotFile: () => Response = () => new Response(COCKPIT_FILE_TEXT, { status: 200 })) {
  const { fetchFn, calls } = fakeFetch((call) => {
    if (call.url === FLAGS_PATH) return reply(200, flags);
    if (call.url === COCKPIT_SNAPSHOT_PATH) return reply(404, {});
    if (call.url === COCKPIT_FILE_PATH) return snapshotFile();
    return reply(200, TILES_ANSWER);
  });
  vi.stubGlobal('fetch', fetchFn);
  vi.stubGlobal('EventSource', actedEventSource().EventSourceFn);
  return calls;
}

test('App reads the cockpit snapshot a second time after 60 seconds, while the cockpit flag is on', async () => {
  const calls = refreshing({ [COCKPIT_SCREEN_FLAG]: true });
  await openCockpit();
  expect(asksFor(calls, COCKPIT_SNAPSHOT_PATH)).toBe(1);
  await passTime(SNAPSHOT_EVERY_MS);
  expect(asksFor(calls, COCKPIT_SNAPSHOT_PATH)).toBe(2);
});

test('App reads the cockpit snapshot no second time before 60 seconds have passed', async () => {
  const calls = refreshing({ [COCKPIT_SCREEN_FLAG]: true });
  await openCockpit();
  await passTime(SNAPSHOT_EVERY_MS - 1);
  expect(asksFor(calls, COCKPIT_SNAPSHOT_PATH)).toBe(1);
});

test('App never reads the cockpit snapshot, at once or later, while the cockpit flag is off', async () => {
  const calls = refreshing({ [COCKPIT_SCREEN_FLAG]: false });
  await openCockpit();
  await passTime(SNAPSHOT_EVERY_MS * 3);
  expect(asksFor(calls, COCKPIT_SNAPSHOT_PATH)).toBe(0);
});

test('App keeps the last good snapshot on screen when the second read fails', async () => {
  let failing = false;
  const calls = refreshing({ [COCKPIT_SCREEN_FLAG]: true }, () => (failing ? reply(500, {}) : new Response(COCKPIT_FILE_TEXT, { status: 200 })));
  await openCockpit();
  const shownBefore = document.querySelector('section.cockpit')?.innerHTML;
  expect(shownBefore).toBeDefined();
  failing = true;
  await passTime(SNAPSHOT_EVERY_MS);
  expect(asksFor(calls, COCKPIT_SNAPSHOT_PATH)).toBe(2);
  expect(document.querySelector('section.cockpit')?.innerHTML).toBe(shownBefore);
  expect(document.querySelector('[role=alert]')).toBeNull();
  expect(document.getElementById('board')).toBeNull();
});
