import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Service, Snapshot } from './verdict';
import { CardList } from './CardList';
import { ALL_WELL, PROD_DOWN } from './fixture-snapshots';

const NOW = new Date('2026-12-16T09:00:00Z');

afterEach(() => {
  cleanup();
});

function first(services: Snapshot['services']): Service {
  const service = services.at(0);
  if (service === undefined) throw new Error('the fixture has no service');
  return service;
}

function renderList(snapshot: Snapshot): HTMLElement {
  const { container } = render(<CardList snapshot={snapshot} source="file" now={NOW} />);
  return container;
}

test('the list says file on each card of a snapshot read from the snapshot file', () => {
  const container = renderList(ALL_WELL);
  const sources = [...container.querySelectorAll('article.cockpit-card .source')].map((word) => word.textContent);
  expect(sources).toStrictEqual(['file']);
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

test('the list shows the page as-of stamp once, from generatedAt, in the page header', () => {
  const container = renderList(ALL_WELL);
  const stamps = [...container.querySelectorAll('header time')].map((stamp) => stamp.textContent);
  expect(stamps).toStrictEqual(['as of 2026-12-16T09:00:00Z']);
});

function observedMinutesBefore(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

test('an old snapshot turns the page grey', () => {
  const container = renderList({ ...ALL_WELL, observedAt: observedMinutesBefore(31) });
  const cards = [...container.querySelectorAll<HTMLElement>('article.cockpit-card')];
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) expect(card.style.color).not.toBe('');
});

test('a snapshot observed within thirty minutes leaves the page in colour', () => {
  const container = renderList({ ...ALL_WELL, observedAt: observedMinutesBefore(30) });
  const cards = [...container.querySelectorAll<HTMLElement>('article.cockpit-card')];
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) expect(card.style.color).toBe('');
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
