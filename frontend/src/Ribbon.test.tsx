import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test } from 'vitest';
import type { FetchFn } from './api';
import { BoardView } from './BoardView';
import { fakeEventSource, type FakeEventSource, type FakeMessage } from './fake-event-source';
import { createQueryClient } from './query-client';
import { RIBBON_KEY, type RibbonState } from './ribbon-state';
import { Ribbon } from './Ribbon';

const DIGEST = 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const OTHER_DIGEST = 'sha256:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

function element(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function ribbonText(id: string): string | null | undefined {
  return element(id)?.textContent;
}

function platformMessage(pod: string, digest: string): FakeMessage {
  return { data: JSON.stringify({ pod, digest, seq: 1 }) };
}

function tileMessage(id: string): FakeMessage {
  return { data: '{"x":0,"y":0,"color":"red"}', id };
}

function fetchOfEmptyBoard(): FetchFn {
  return () => Promise.resolve(new Response(JSON.stringify({ seq: 0, tiles: [] }), { status: 200 }));
}

async function pause(): Promise<void> {
  await act(
    () =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      }),
  );
}

async function pageWithStream(): Promise<{ client: QueryClient; source: FakeEventSource }> {
  const client = createQueryClient();
  const { EventSourceFn, sources } = fakeEventSource();
  render(
    <QueryClientProvider client={client}>
      <BoardView fetchFn={fetchOfEmptyBoard()} size={1} EventSourceFn={EventSourceFn} />
      <Ribbon />
    </QueryClientProvider>,
  );
  await pause();
  const source = sources.at(0);
  if (source === undefined) throw new Error('the page opened no stream');
  return { client, source };
}

async function send(source: FakeEventSource, type: string, message: FakeMessage): Promise<void> {
  await act(async () => {
    await source.dispatch(type, message);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

afterEach(() => {
  cleanup();
});

function markupOf(ribbon: RibbonState): string {
  const client = createQueryClient();
  client.setQueryData<RibbonState>(RIBBON_KEY, ribbon);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Ribbon />
    </QueryClientProvider>,
  );
}

test('the ribbon draws the state the query cache holds, with the digest shortened', () => {
  const markup = markupOf({
    pod: 'undercurrent-9a1e',
    digest: DIGEST,
    lostEvents: 5,
    seenDigest: DIGEST,
    deploys: 0,
  });
  expect(markup).toContain('<dd id="pod">undercurrent-9a1e</dd>');
  expect(markup).toContain(`<dd id="digest" title="${DIGEST}">sha256:0123456789ab</dd>`);
  expect(markup).toContain('<dd id="lost">5</dd>');
});

test('before any event arrives, the ribbon shows no pod, the placeholder digest and a counter of 0', () => {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Ribbon />
    </QueryClientProvider>,
  );
  expect(ribbonText('pod')).toBe('');
  expect(ribbonText('digest')).toBe('no digest');
  expect(ribbonText('lost')).toBe('0');
});

test('a platform event shows its pod name and a shortened digest, with the full digest in the title', async () => {
  const { source } = await pageWithStream();
  await send(source, 'platform', platformMessage('undercurrent-7f9c', DIGEST));
  expect(ribbonText('pod')).toBe('undercurrent-7f9c');
  expect(ribbonText('digest')).toBe('sha256:0123456789ab');
  expect(element('digest')?.title).toBe(DIGEST);
});

test('a second platform event replaces the pod name and the digest', async () => {
  const { source } = await pageWithStream();
  await send(source, 'platform', platformMessage('undercurrent-7f9c', DIGEST));
  await send(source, 'platform', platformMessage('undercurrent-2b7d', OTHER_DIGEST));
  expect(ribbonText('pod')).toBe('undercurrent-2b7d');
  expect(ribbonText('digest')).toBe('sha256:fedcba987654');
  expect(element('digest')?.title).toBe(OTHER_DIGEST);
});

test('an empty digest shows the placeholder text no digest', async () => {
  const { source } = await pageWithStream();
  await send(source, 'platform', platformMessage('undercurrent-7f9c', ''));
  expect(ribbonText('digest')).toBe('no digest');
});

test('the lost-event counter shows the two ids that the stream skipped', async () => {
  const { source } = await pageWithStream();
  await send(source, 'tile', tileMessage('1'));
  await send(source, 'tile', tileMessage('4'));
  expect(ribbonText('lost')).toBe('2');
});
