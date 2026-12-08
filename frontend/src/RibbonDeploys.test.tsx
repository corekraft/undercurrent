import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test } from 'vitest';
import type { FetchFn } from './api';
import { BoardView } from './BoardView';
import { fakeEventSource, type FakeEventSource, type FakeMessage } from './fake-event-source';
import { createQueryClient } from './query-client';
import { Ribbon } from './Ribbon';

const DIGEST_A = 'sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const DIGEST_B = 'sha256:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

function deploysText(): string | null | undefined {
  return document.getElementById('deploys')?.textContent;
}

function platformMessage(pod: string, digest: string): FakeMessage {
  return { data: JSON.stringify({ pod, digest, seq: 1 }) };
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

async function pageWithStream(): Promise<FakeEventSource> {
  const { EventSourceFn, sources } = fakeEventSource();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <BoardView fetchFn={fetchOfEmptyBoard()} size={1} EventSourceFn={EventSourceFn} />
      <Ribbon />
    </QueryClientProvider>,
  );
  await pause();
  const source = sources.at(0);
  if (source === undefined) throw new Error('the page opened no stream');
  return source;
}

async function send(source: FakeEventSource, message: FakeMessage): Promise<void> {
  await act(async () => {
    await source.dispatch('platform', message);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

afterEach(() => {
  cleanup();
});

test('the first digest counts as zero deploys, so the page shows 0 deploys seen', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  expect(deploysText()).toBe('0');
});

test('a second digest that differs from the first shows 1 deploy seen', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  await send(source, platformMessage('undercurrent-2b7d', DIGEST_B));
  expect(deploysText()).toBe('1');
});

test('the digests A, B, A show 2 deploys seen, because each change counts and a return to A is a change', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  await send(source, platformMessage('undercurrent-2b7d', DIGEST_B));
  await send(source, platformMessage('undercurrent-9a1e', DIGEST_A));
  expect(deploysText()).toBe('2');
});

test('the digests A, A show 0 deploys seen, because a repeated digest is no change', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  await send(source, platformMessage('undercurrent-2b7d', DIGEST_A));
  expect(deploysText()).toBe('0');
});

test('a reconnect to a pod with the same digest keeps the count', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  await send(source, platformMessage('undercurrent-2b7d', DIGEST_B));
  await send(source, platformMessage('undercurrent-9a1e', DIGEST_B));
  expect(deploysText()).toBe('1');
});

test('an empty digest leaves the count as it is: A, an empty digest, A show 0 deploys seen', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  await send(source, platformMessage('undercurrent-2b7d', ''));
  await send(source, platformMessage('undercurrent-9a1e', DIGEST_A));
  expect(deploysText()).toBe('0');
});

test('an empty digest leaves the remembered digest as it is: A, an empty digest, B show 1 deploy seen', async () => {
  const source = await pageWithStream();
  await send(source, platformMessage('undercurrent-7f9c', DIGEST_A));
  await send(source, platformMessage('undercurrent-2b7d', ''));
  await send(source, platformMessage('undercurrent-9a1e', DIGEST_B));
  expect(deploysText()).toBe('1');
});

test('the deploys counter sits in the ribbon between the digest and the lost-event counter', () => {
  const markup = renderToStaticMarkup(
    <QueryClientProvider client={createQueryClient()}>
      <Ribbon />
    </QueryClientProvider>,
  );
  const digest = markup.indexOf('id="digest"');
  const deploys = markup.indexOf('<dt>Deploys seen</dt><dd id="deploys">0</dd>');
  const lost = markup.indexOf('id="lost"');
  expect(deploys).toBeGreaterThan(digest);
  expect(deploys).toBeLessThan(lost);
});
