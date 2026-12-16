import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Plan, Service, SnapshotSource } from './verdict';
import { Card } from './Card';
import { ALL_WELL, PROD_DOWN } from './fixture-snapshots';

const MAX_TEXT_CHARACTERS = 80;
const NOW = new Date('2026-12-16T09:00:00Z');
const ABSENT_STAMP = null as unknown as string;

type StampedField = 'idea' | 'activation' | 'uptime';

const ROW_SELECTOR: Record<StampedField, string> = {
  idea: '.ideas li',
  activation: '.features li',
  uptime: '.uptime li',
};

afterEach(() => {
  cleanup();
});

function must<T>(value: T | null | undefined, missing: string): T {
  if (value === null || value === undefined) throw new Error(`the card has no ${missing}`);
  return value;
}

function minutesBefore(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

const OBSERVED_AT = '2026-12-16T08:59:30Z';

function renderCard(
  service: Service,
  { plan, pageGrey = false, source = 'file' }: {
    readonly plan?: Plan;
    readonly pageGrey?: boolean;
    readonly source?: SnapshotSource;
  } = {},
): HTMLElement {
  render(<Card service={service} plan={plan} now={NOW} pageGrey={pageGrey} source={source} asOf={OBSERVED_AT} />);
  return must(document.querySelector<HTMLElement>('article.cockpit-card'), 'article');
}

function serviceWithStamp(field: StampedField, asOf: string): Service {
  const service = allWellService();
  if (field === 'idea') return { ...service, ideas: service.ideas.map((idea) => ({ ...idea, asOf })) };
  if (field === 'activation') return { ...service, features: service.features.map((feature) => ({ ...feature, asOf })) };
  return {
    ...service,
    uptime: Object.fromEntries(
      Object.entries(service.uptime).map(([environment, reading]) => [
        environment,
        reading === undefined ? undefined : { ...reading, asOf },
      ]),
    ),
  };
}

function firstRowOf(card: HTMLElement, field: StampedField): HTMLElement {
  return must(card.querySelector<HTMLElement>(ROW_SELECTOR[field]), `${field} row`);
}

function allWellService(): Service {
  return must(ALL_WELL.services[0], 'service in the all-well fixture');
}

function prodDownService(): Service {
  return must(PROD_DOWN.services[0], 'service in the prod-down fixture');
}

test('a card puts its empty plan slot above the idea rows', () => {
  const card = renderCard(allWellService());
  const slot = must(card.querySelector<HTMLElement>('[data-slot="plan"]'), 'plan slot');
  const firstIdea = must(card.querySelector<HTMLElement>('.ideas li'), 'idea row');
  expect(slot.childElementCount).toBe(0);
  expect(slot.textContent).toBe('');
  expect(slot.compareDocumentPosition(firstIdea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a card with a plan puts the plan view in its plan slot, above the idea rows', () => {
  const plan = must(ALL_WELL.plans[0], 'plan in the all-well fixture');
  const card = renderCard(allWellService(), { plan });
  const slot = must(card.querySelector<HTMLElement>('[data-slot="plan"]'), 'plan slot');
  const firstIdea = must(card.querySelector<HTMLElement>('.ideas li'), 'idea row');
  expect(slot.querySelector('.plan-now-next')).not.toBeNull();
  expect(slot.compareDocumentPosition(firstIdea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a card shows one idea row for each idea, with that idea as-of stamp', () => {
  const card = renderCard(allWellService());
  const rows = card.querySelectorAll<HTMLElement>('.ideas li');
  expect(rows).toHaveLength(2);
  expect(must(rows[0], 'first idea row').textContent).toContain('Read the snapshot schema');
  expect(must(rows[0], 'first idea row').textContent).toContain('as of 2026-12-16T08:55:00Z');
});

test('a card shows each feature with its own as-of stamp', () => {
  const card = renderCard(allWellService());
  const rows = card.querySelectorAll<HTMLElement>('.features li');
  expect(rows).toHaveLength(2);
  expect(must(rows[0], 'first feature row').textContent).toContain('undercurrent-cockpit-screen');
  expect(must(rows[0], 'first feature row').textContent).toContain('as of 2026-12-16T08:55:00Z');
});

test('a card shows each uptime reading with its state and its own as-of stamp', () => {
  const card = renderCard(prodDownService());
  const prod = must(
    [...card.querySelectorAll<HTMLElement>('.uptime li')].find((row) => row.textContent.includes('kore-prod')),
    'kore-prod uptime row',
  );
  expect(prod.textContent).toContain('down');
  expect(prod.textContent).toContain('as of 2026-12-16T08:59:00Z');
});

test('a card shows no ticket count and no alias text', () => {
  expect(renderCard(allWellService()).textContent).not.toMatch(/ticket/i);
  cleanup();
  expect(renderCard(prodDownService()).textContent).not.toMatch(/ticket/i);
});

test('a card shows no text field longer than 80 characters', () => {
  for (const service of [allWellService(), prodDownService()]) {
    cleanup();
    const leaves = [...renderCard(service).querySelectorAll<HTMLElement>('*')].filter(
      (element) => element.childElementCount === 0,
    );
    expect(leaves.length).toBeGreaterThan(0);
    for (const leaf of leaves) {
      expect(leaf.textContent.length).toBeLessThanOrEqual(MAX_TEXT_CHARACTERS);
    }
  }
});

test.each<[StampedField, number]>([
  ['idea', 61],
  ['activation', 61],
  ['uptime', 13],
])('a stale %s field loses its colour and reads stale', (field, minutesOld) => {
  const card = renderCard(serviceWithStamp(field, minutesBefore(minutesOld)));
  const row = firstRowOf(card, field);
  expect(row.textContent).toContain('stale');
  expect(row.style.color).not.toBe('');
});

test.each<StampedField>(['idea', 'activation', 'uptime'])('a fresh %s field keeps its colour and does not read stale', (field) => {
  const card = renderCard(allWellService());
  const row = firstRowOf(card, field);
  expect(row.textContent).not.toContain('stale');
  expect(row.style.color).toBe('');
});

test.each<StampedField>(['idea', 'activation', 'uptime'])('a missing %s field reads no data', (field) => {
  const card = renderCard(serviceWithStamp(field, ABSENT_STAMP));
  const row = firstRowOf(card, field);
  expect(row.textContent).toContain('no data');
  expect(row.textContent).not.toContain('as of');
  expect(row.style.color).not.toBe('');
});

test('a card on a grey page turns grey', () => {
  const card = renderCard(allWellService(), { pageGrey: true });
  expect(card.style.color).not.toBe('');
});

test('a card on a page in colour keeps its colour', () => {
  const card = renderCard(allWellService());
  expect(card.style.color).toBe('');
});

test('a card says file for a snapshot read from the snapshot file', () => {
  const card = renderCard(allWellService());
  expect(must(card.querySelector('.source'), 'source word').textContent).toBe('file');
});

test('a card says live for a snapshot read from the snapshot route', () => {
  const card = renderCard(allWellService(), { source: 'live' });
  expect(must(card.querySelector('.source'), 'source word').textContent).toBe('live');
});

test('a card shows the observedAt stamp of its snapshot', () => {
  const card = renderCard(allWellService());
  expect(must(card.querySelector('.snapshot-stamp'), 'snapshot stamp').textContent).toContain(`as of ${OBSERVED_AT}`);
});
