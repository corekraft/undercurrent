import { act, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { App } from './App';
import { actedEventSource, fakeFetch, reply, settle } from './board-test-support';

function fakePlatform() {
  const { fetchFn, calls } = fakeFetch(() =>
    reply(200, { seq: 1, tiles: [{ x: 0, y: 0, color: 'red' }] }),
  );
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
  expect(calls).toStrictEqual([{ url: '/api/tiles', method: 'GET', body: undefined }]);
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
