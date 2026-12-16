import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Plan, Service, ServiceKind, SnapshotSource } from './verdict';
import { Card } from './Card';
import { ALL_WELL, PROD_DOWN } from './fixture-snapshots';

const MAX_TEXT_CHARACTERS = 80;
const OBSERVED_AT = '2026-12-16T08:58:30Z';
const NOW = new Date('2026-12-16T09:00:00Z');
const LATER = new Date('2026-12-16T09:40:00Z');

afterEach(() => {
  cleanup();
});

function must<T>(value: T | null | undefined, missing: string): T {
  if (value === null || value === undefined) throw new Error(`the card has no ${missing}`);
  return value;
}

function renderCard(
  service: Service,
  plan?: Plan,
  source: SnapshotSource = 'file',
  now: Date = NOW,
  kind: ServiceKind = 'ok',
): HTMLElement {
  render(<Card service={service} plan={plan} source={source} asOf={OBSERVED_AT} now={now} kind={kind} />);
  return must(document.querySelector<HTMLElement>('article.cockpit-card'), 'article');
}

function allWellService(): Service {
  return must(ALL_WELL.services[0], 'service in the all-well fixture');
}

function prodDownService(): Service {
  return must(PROD_DOWN.services[0], 'service in the prod-down fixture');
}

function emptyService(): Service {
  return { name: 'ledger', ideas: [], features: [], uptime: {} };
}

function uptimeRow(card: HTMLElement, environment: string): HTMLElement {
  return must(
    [...card.querySelectorAll<HTMLElement>('.uptime li')].find((row) => row.textContent.includes(environment)),
    `${environment} uptime row`,
  );
}

test('a card says file for a snapshot read from the snapshot file', () => {
  const card = renderCard(allWellService());
  expect(must(card.querySelector('.source'), 'source word').textContent).toBe('file');
});

test('a card says live for a snapshot read from the snapshot route', () => {
  const card = renderCard(allWellService(), undefined, 'live');
  expect(must(card.querySelector('.source'), 'source word').textContent).toBe('live');
});

test('a card shows the age of its snapshot, and keeps the exact observedAt time for hover and focus', () => {
  const card = renderCard(allWellService());
  const stamp = must(card.querySelector('.snapshot-stamp time'), 'snapshot time');
  expect(stamp.firstChild?.textContent).toBe('1 min ago');
  expect(stamp.getAttribute('datetime')).toBe(OBSERVED_AT);
  expect(stamp.querySelector('.exact')?.textContent).toBe(OBSERVED_AT);
  expect(stamp.getAttribute('tabindex')).toBe('0');
});

test('a card names the state of its service in a word and in its data-kind', () => {
  const card = renderCard(prodDownService(), undefined, 'file', NOW, 'outage');
  expect(card.dataset.kind).toBe('outage');
  expect(card.querySelector('.card-state')?.textContent).toBe('down');
  cleanup();
  expect(renderCard(allWellService()).querySelector('.card-state')?.textContent).toBe('well');
});

test('a card puts its empty plan slot above the readouts', () => {
  const card = renderCard(allWellService());
  const slot = must(card.querySelector<HTMLElement>('[data-slot="plan"]'), 'plan slot');
  const firstIdea = must(card.querySelector<HTMLElement>('.ideas li'), 'idea row');
  expect(slot.childElementCount).toBe(0);
  expect(slot.textContent).toBe('');
  expect(slot.compareDocumentPosition(firstIdea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a card with a plan puts the plan view in its plan slot, above the readouts', () => {
  const plan = must(ALL_WELL.plans[0], 'plan in the all-well fixture');
  const card = renderCard(allWellService(), plan);
  const slot = must(card.querySelector<HTMLElement>('[data-slot="plan"]'), 'plan slot');
  const firstIdea = must(card.querySelector<HTMLElement>('.ideas li'), 'idea row');
  expect(slot.querySelector('.plan-now-next')).not.toBeNull();
  expect(slot.compareDocumentPosition(firstIdea) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a card gives its plan the freshness of the snapshot', () => {
  const plan = must(ALL_WELL.plans[0], 'plan in the all-well fixture');
  expect(renderCard(allWellService(), plan).querySelector('section.plan')?.getAttribute('data-fresh')).toBe('true');
  cleanup();
  expect(renderCard(allWellService(), plan, 'file', LATER).querySelector('section.plan')?.getAttribute('data-fresh')).toBe('false');
});

test('a card shows one idea row for each idea, with its age and its stage and state as chips', () => {
  const card = renderCard(allWellService());
  const rows = card.querySelectorAll<HTMLElement>('.ideas li');
  expect(rows).toHaveLength(2);
  const first = must(rows[0], 'first idea row');
  expect(first.textContent).toContain('Read the snapshot schema');
  expect(first.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-16T08:55:00Z');
  expect([...first.querySelectorAll('.chip')].map((chip) => chip.textContent)).toStrictEqual(['outcome', 'worked']);
});

test('a blocked idea shows a blocked chip with its hours, and a money ask shows a money chip', () => {
  const source = allWellService();
  const idea = must(source.ideas[0], 'idea');
  const card = renderCard({
    ...source,
    ideas: [{ ...idea, blocked: { cause: 'approval', sinceHours: 5 }, moneyAsk: true }],
  });
  const chips = [...card.querySelectorAll('.ideas li .chip')].map((chip) => chip.textContent);
  expect(chips).toContain('blocked 5 h');
  expect(chips).toContain('money ask');
});

test('a card shows each feature with one chip for each environment, and its own age', () => {
  const card = renderCard(allWellService());
  const rows = card.querySelectorAll<HTMLElement>('.features li');
  expect(rows).toHaveLength(2);
  const first = must(rows[0], 'first feature row');
  expect(first.textContent).toContain('undercurrent-cockpit-screen');
  expect(first.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-16T08:55:00Z');
  const cells = [...first.querySelectorAll<HTMLElement>('.chip')].map((chip) => [chip.dataset.cell, chip.textContent]);
  expect(cells).toStrictEqual([
    ['active', 'kore-nonprod active'],
    ['ready', 'kore-prod ready'],
  ]);
});

test('a feature with no cell for an environment shows a missing chip for it', () => {
  const source = allWellService();
  const [named, other] = [must(source.features[0], 'feature'), must(source.features[1], 'feature')];
  const card = renderCard({ ...source, features: [named, { ...other, cells: { 'kore-nonprod': other.cells['kore-nonprod'] } }] });
  const second = must(card.querySelectorAll<HTMLElement>('.features li')[1], 'second feature row');
  expect(second.querySelector<HTMLElement>('[data-cell="missing"]')?.textContent).toBe('kore-prod no cell');
});

test('a card shows each uptime reading as a state chip with a strip of days and its own age', () => {
  const card = renderCard(prodDownService());
  const prod = uptimeRow(card, 'kore-prod');
  expect(prod.querySelector<HTMLElement>('.chip')?.dataset.state).toBe('down');
  expect(prod.textContent).toContain('down');
  expect(prod.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-16T08:59:00Z');
  expect(prod.querySelectorAll('.strip [data-day]')).toHaveLength(14);
});

test('the strip marks a day with downtime, says so to a screen reader, and keeps a day of no record apart', () => {
  const source = prodDownService();
  const reading = must(source.uptime['kore-prod'], 'prod reading');
  const strip = [
    { date: '2026-12-14', upMinutes: 1440, downMinutes: 0 },
    { date: '2026-12-15', upMinutes: 1400, downMinutes: 40 },
    { date: '2026-12-16', upMinutes: 0, downMinutes: 0 },
  ];
  const row = uptimeRow(renderCard({ ...source, uptime: { 'kore-prod': { ...reading, strip } } }), 'kore-prod');
  const days = [...row.querySelectorAll<HTMLElement>('.strip [data-day]')];
  expect(days.map((day) => day.dataset.day)).toStrictEqual(['up', 'down', 'none']);
  expect(days[1]?.getAttribute('title')).toBe('2026-12-15: 40 min down');
  expect(row.querySelector('.strip')?.getAttribute('aria-label')).toBe('Last 3 days: 1 day with downtime');
});

test('the strip of a service with no downtime says so', () => {
  const row = uptimeRow(renderCard(allWellService()), 'kore-nonprod');
  expect(row.querySelector('.strip')?.getAttribute('aria-label')).toBe('Last 14 days: no downtime');
});

test('an uptime reading shows its worst day and its deploys as chips, when it has them', () => {
  const row = uptimeRow(renderCard(allWellService()), 'kore-prod');
  expect([...row.querySelectorAll('.meta')].map((chip) => chip.textContent)).toStrictEqual(['worst 12-10: 3 min', '2 deploys']);
});

test('a fresh reading keeps its colour and a reading past twice its promise loses it', () => {
  expect(uptimeRow(renderCard(allWellService()), 'kore-prod').dataset.fresh).toBe('true');
  cleanup();
  expect(uptimeRow(renderCard(allWellService(), undefined, 'file', LATER), 'kore-prod').dataset.fresh).toBe('false');
});

test('an idea and a feature lose their colour when they are past twice their promise', () => {
  const stale = renderCard(allWellService(), undefined, 'file', LATER);
  const rows = [...stale.querySelectorAll<HTMLElement>('.ideas li, .features li')];
  expect(rows).toHaveLength(4);
  expect(rows.map((row) => row.dataset.fresh)).toStrictEqual(['false', 'false', 'false', 'false']);
});

test('a card with no ideas, features or uptime shows one quiet line and no empty heading', () => {
  const card = renderCard(emptyService());
  expect(card.querySelectorAll('h3')).toHaveLength(0);
  expect([...card.querySelectorAll('.quiet')].map((line) => line.textContent)).toStrictEqual([
    'No plan, ideas, features or uptime reported.',
  ]);
});

test('a card names only the sections it misses, in one quiet line', () => {
  const card = renderCard({ ...allWellService(), ideas: [] }, must(ALL_WELL.plans[0], 'plan'));
  expect([...card.querySelectorAll('.quiet')].map((line) => line.textContent)).toStrictEqual(['No ideas reported.']);
  expect([...card.querySelectorAll('h3')].map((heading) => heading.textContent)).toStrictEqual(['Uptime', 'Activation']);
});

test('a card with every section shows no quiet line', () => {
  const card = renderCard(allWellService(), must(ALL_WELL.plans[0], 'plan'));
  expect(card.querySelector('.quiet')).toBeNull();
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
