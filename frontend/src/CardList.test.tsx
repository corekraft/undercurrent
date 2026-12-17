import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Service, Snapshot } from './verdict';
import { CardList } from './CardList';
import { ALL_WELL, ANSWER_PLAN_UNDERCURRENT, PROD_DOWN } from './fixture-snapshots';
import type { AvailabilityShown } from './SummaryBar';

const NOW = new Date('2026-12-16T09:00:00Z');

afterEach(() => {
  cleanup();
});

function first(services: Snapshot['services']): Service {
  const service = services.at(0);
  if (service === undefined) throw new Error('the fixture has no service');
  return service;
}

function renderList(snapshot: Snapshot, now: Date = NOW): HTMLElement {
  const { container } = render(<CardList snapshot={snapshot} source="file" now={now} />);
  return container;
}

function minutesAfter(observedAt: string, minutes: number): Date {
  return new Date(Date.parse(observedAt) + minutes * 60_000);
}

test('the list greys the cockpit when the snapshot is more than 30 minutes old', () => {
  const snapshot = { ...ALL_WELL, observedAt: '2026-12-16T08:55:00Z' };
  const section = renderList(snapshot, minutesAfter(snapshot.observedAt, 31)).querySelector('section.cockpit');
  expect(section?.getAttribute('data-stale')).toBe('true');
});

test('the list keeps its colour when the snapshot is 30 minutes old or less', () => {
  const snapshot = { ...ALL_WELL, observedAt: '2026-12-16T08:55:00Z' };
  const section = renderList(snapshot, minutesAfter(snapshot.observedAt, 30)).querySelector('section.cockpit');
  expect(section?.getAttribute('data-stale')).toBe('false');
});

test('the list renders one card for each service, in the order of the rank function', () => {
  const allWell: Service = { ...first(ALL_WELL.services), name: 'billing' };
  const container = renderList({
    ...ALL_WELL,
    generatedAt: PROD_DOWN.generatedAt,
    services: [allWell, first(PROD_DOWN.services)],
  });
  const names = [...container.querySelectorAll('article.cockpit-card')].map((card) => card.getAttribute('data-service'));
  expect(names).toStrictEqual(['undercurrent', 'billing']);
});

test('the list gives each card only the plan that names its service', () => {
  const billing: Service = { ...first(ALL_WELL.services), name: 'billing' };
  const container = renderList({
    ...ALL_WELL,
    services: [billing, first(ALL_WELL.services)],
    plans: ALL_WELL.plans,
  });
  const slotted = (service: string) =>
    container.querySelector(`article[data-service="${service}"] [data-slot="plan"]`)?.childElementCount;
  expect(slotted('undercurrent')).toBeGreaterThan(0);
  expect(slotted('billing')).toBe(0);
});

test('the list shows the page age once, from generatedAt, in the page header, with the exact time kept for hover', () => {
  const container = renderList(ALL_WELL);
  const stamps = [...container.querySelectorAll('header.cockpit-header time')];
  expect(stamps.map((stamp) => stamp.getAttribute('datetime'))).toStrictEqual(['2026-12-16T09:00:00Z']);
  expect(stamps[0]?.firstChild?.textContent).toBe('just now');
  expect(stamps[0]?.querySelector('.exact')?.textContent).toBe('2026-12-16T09:00:00Z');
});

test('the list marks its section as the cockpit screen, so the page styles it and nothing else', () => {
  expect(renderList(ALL_WELL).querySelector('section.cockpit')?.classList.contains('cockpit-screen')).toBe(true);
});

test('an old snapshot turns the page grey, and each card says so', () => {
  const container = renderList({ ...ALL_WELL, observedAt: '2026-12-16T08:29:00Z' });
  const cards = [...container.querySelectorAll<HTMLElement>('article.cockpit-card')];
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) expect(card.dataset.grey).toBe('true');
});

test('a snapshot observed within thirty minutes leaves each card in colour', () => {
  const container = renderList({ ...ALL_WELL, observedAt: '2026-12-16T08:30:00Z' });
  const cards = [...container.querySelectorAll<HTMLElement>('article.cockpit-card')];
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) expect(card.dataset.grey).toBe('false');
});

test('the list says stale in its header only when it is grey', () => {
  const snapshot = { ...ALL_WELL, observedAt: '2026-12-16T08:55:00Z' };
  expect(renderList(snapshot, minutesAfter(snapshot.observedAt, 31)).querySelector('.cockpit-stale')?.textContent).toBe('stale');
  cleanup();
  expect(renderList(snapshot, minutesAfter(snapshot.observedAt, 30)).querySelector('.cockpit-stale')).toBeNull();
});

test('the list puts the cards in one grid, and gives each card the state kind of its service', () => {
  const container = renderList(PROD_DOWN);
  const grid = container.querySelector('.cockpit-grid');
  expect(grid?.querySelectorAll('article.cockpit-card')).toHaveLength(1);
  expect(grid?.querySelector('article.cockpit-card')?.getAttribute('data-kind')).toBe('outage');
});

test('the list shows the summary bar above the first card', () => {
  const container = renderList(ALL_WELL);
  const bar = container.querySelector('section.summary-bar');
  const firstCard = container.querySelector('article.cockpit-card');
  if (bar === null || firstCard === null) throw new Error('the list has no summary bar or no card');
  expect(bar.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('each look-first link points to the card of the service that it names', () => {
  const crowded: Snapshot = {
    ...PROD_DOWN,
    services: [
      first(PROD_DOWN.services),
      { ...first(ALL_WELL.services), name: 'billing', ideas: [{ ...first(ALL_WELL.services).ideas[0], blocked: { cause: 'approval', sinceHours: 2 } }] },
    ],
    plans: ALL_WELL.plans,
  };
  const container = renderList(crowded);
  const links = [...container.querySelectorAll<HTMLAnchorElement>('.summary-look-first a')];
  const named = links.map((link) => link.textContent.split(':')[0]);
  const targeted = links.map((link) => {
    const anchored = container.querySelector(link.getAttribute('href') ?? '');
    return anchored?.querySelector('article.cockpit-card')?.getAttribute('data-service');
  });
  expect(new Set(named).size).toBe(2);
  expect(targeted).toStrictEqual(named);
});

const STALE_SNAPSHOT = {
  ...ALL_WELL,
  observedAt: '2026-12-16T07:00:00Z',
  services: ALL_WELL.services.map((service) => ({ ...service, ideas: [], features: [], uptime: {} })),
};

function badgeOf(container: HTMLElement): string | undefined {
  return container.querySelector('.card-state')?.textContent;
}

function renderWithAvailability(availability: AvailabilityShown | null): HTMLElement {
  const { container } = render(<CardList snapshot={STALE_SNAPSHOT} source="file" now={NOW} availability={availability} />);
  return container;
}

function answer(state: 'up' | 'down' | 'cannot-tell'): AvailabilityShown {
  return { kind: 'answer', availability: { state, parts: [], checkedAt: '2026-12-16T09:00:00Z' } };
}

test('the badge on the card says the same availability word as the big box', () => {
  expect(badgeOf(renderWithAvailability(answer('up')))).toBe('Up');
  cleanup();
  expect(badgeOf(renderWithAvailability(answer('down')))).toBe('Down');
  cleanup();
  expect(badgeOf(renderWithAvailability(answer('cannot-tell')))).toBe('Cannot tell');
  cleanup();
  expect(badgeOf(renderWithAvailability({ kind: 'silent' }))).toBe('Not answering');
  cleanup();
  expect(badgeOf(renderWithAvailability({ kind: 'sign-in' }))).toBe('Cannot tell');
  cleanup();
  expect(badgeOf(renderWithAvailability({ kind: 'pending' }))).toBe('Checking');
});

test('the badge keeps its own word while the availability flag is off', () => {
  expect(badgeOf(renderWithAvailability(null))).toBe('no data');
});

test('the badge of a card for another service keeps its own word', () => {
  const other = { ...STALE_SNAPSHOT, services: STALE_SNAPSHOT.services.map((service) => ({ ...service, name: 'billing' })) };
  const { container } = render(<CardList snapshot={other} source="file" now={NOW} availability={answer('up')} />);
  expect(badgeOf(container)).not.toBe('Up');
});

test('the list renders the undercurrent card and its current step from the real answer of a post that holds a plan and no idea', () => {
  const now = minutesAfter(ANSWER_PLAN_UNDERCURRENT.observedAt, 5);
  const container = renderList(ANSWER_PLAN_UNDERCURRENT, now);
  const card = container.querySelector('article.cockpit-card[data-service="undercurrent"]');
  expect(card).not.toBeNull();
  expect(card?.querySelector('[aria-current="step"]')?.textContent).toContain('Research and decisions');
  expect(container.querySelector('.summary-now-text')?.textContent).toBe('Now: Research and decisions');
});
