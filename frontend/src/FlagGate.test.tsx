import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FlagGate } from './FlagGate';
import { createQueryClient } from './query-client';

const COCKPIT = 'undercurrent.cockpit-screen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function answerWithFlag(on: boolean): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ flags: [{ name: COCKPIT, on }] }), { status: 200 }),
      ),
    ),
  );
}

function gated() {
  return (
    <QueryClientProvider client={createQueryClient()}>
      <FlagGate flag={COCKPIT}>
        <p>Cockpit screen</p>
      </FlagGate>
    </QueryClientProvider>
  );
}

test('shows the cockpit screen only when undercurrent.cockpit-screen reads on', async () => {
  answerWithFlag(false);
  const { unmount } = render(gated());
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  expect(screen.queryByText('Cockpit screen')).toBeNull();
  unmount();

  answerWithFlag(true);
  render(gated());
  expect(await screen.findByText('Cockpit screen')).toBeTruthy();
});
