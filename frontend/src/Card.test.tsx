import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Plan, Service, ServiceKind, SnapshotSource } from './verdict';
import type { ActivationStage } from './api';
import { Card } from './Card';
import { ALL_WELL, PROD_DOWN } from './fixture-snapshots';
import activationAnswer from './fixtures/activation-answer.json';

const MAX_TEXT_CHARACTERS = 80;
const OBSERVED_AT = '2026-12-16T08:58:30Z';
const NOW = new Date('2026-12-16T09:00:00Z');
const ABSENT_STAMP = null as unknown as string;
const ACTIVATION = activationAnswer as ActivationStage[];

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
  kind: ServiceKind = 'ok',
  pageGrey = false,
  activation?: ActivationStage[],
): HTMLElement {
  render(
    <Card
      service={service}
      plan={plan}
      source={source}
      asOf={OBSERVED_AT}
      now={NOW}
      kind={kind}
      pageGrey={pageGrey}
      activation={activation}
    />,
  );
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
  const card = renderCard(prodDownService(), undefined, 'file', 'outage');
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

test('a card gives its plan the greyness of the page', () => {
  const plan = must(ALL_WELL.plans[0], 'plan in the all-well fixture');
  expect(renderCard(allWellService(), plan).querySelector('section.plan')?.getAttribute('data-fresh')).toBe('true');
  cleanup();
  expect(renderCard(allWellService(), plan, 'file', 'ok', true).querySelector('section.plan')?.getAttribute('data-fresh')).toBe('false');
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

test('a strip day with null minutes is drawn as not measured, never as down, and the label counts it', () => {
  const source = prodDownService();
  const reading = must(source.uptime['kore-prod'], 'prod reading');
  const strip = [
    { date: '2026-12-14', upMinutes: 1440, downMinutes: 0 },
    { date: '2026-12-15', upMinutes: null, downMinutes: null },
    { date: '2026-12-16', upMinutes: null, downMinutes: null },
  ];
  const row = uptimeRow(renderCard({ ...source, uptime: { 'kore-prod': { ...reading, strip } } }), 'kore-prod');
  const days = [...row.querySelectorAll<HTMLElement>('.strip [data-day]')];
  expect(days.map((day) => day.dataset.day)).toStrictEqual(['up', 'none', 'none']);
  expect(days[1]?.getAttribute('title')).toBe('2026-12-15: not measured');
  expect(row.querySelector('.strip')?.getAttribute('aria-label')).toBe('Last 3 days: no downtime, 2 days not measured');
});

test('the strip of a service with no downtime says so', () => {
  const row = uptimeRow(renderCard(allWellService()), 'kore-nonprod');
  expect(row.querySelector('.strip')?.getAttribute('aria-label')).toBe('Last 14 days: no downtime');
});

test('an uptime reading shows its worst day and its deploys as chips, when it has them', () => {
  const row = uptimeRow(renderCard(allWellService()), 'kore-prod');
  expect([...row.querySelectorAll('.meta')].map((chip) => chip.textContent)).toStrictEqual(['worst 12-10: 3 min', '2 deploys']);
});

type StampedField = 'idea' | 'activation' | 'uptime';

const ROW_SELECTOR: Record<StampedField, string> = {
  idea: '.ideas li',
  activation: '.features li',
  uptime: '.uptime li',
};

function minutesBefore(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

function serviceWithStamp(field: StampedField, asOf: string): Service {
  const service = allWellService();
  if (field === 'idea') return { ...service, ideas: service.ideas.map((idea) => ({ ...idea, asOf })) };
  if (field === 'activation') return { ...service, features: service.features.map((feature) => ({ ...feature, asOf })) };
  return {
    ...service,
    uptime: Object.fromEntries(
      Object.entries(service.uptime).map(([environment, reading]) => [environment, reading === undefined ? undefined : { ...reading, asOf }]),
    ),
  };
}

function firstRowOf(card: HTMLElement, field: StampedField): HTMLElement {
  return must(card.querySelector<HTMLElement>(ROW_SELECTOR[field]), `${field} row`);
}

test.each<[StampedField, number]>([
  ['idea', 61],
  ['activation', 61],
  ['uptime', 13],
])('a stale %s field loses its colour and reads stale, in a word', (field, minutesOld) => {
  const row = firstRowOf(renderCard(serviceWithStamp(field, minutesBefore(minutesOld))), field);
  expect(row.dataset.fresh).toBe('false');
  expect(row.querySelector('.stale-word')?.textContent).toBe('stale');
});

test.each<StampedField>(['idea', 'activation', 'uptime'])('a fresh %s field keeps its colour and does not read stale', (field) => {
  const row = firstRowOf(renderCard(allWellService()), field);
  expect(row.dataset.fresh).toBe('true');
  expect(row.querySelector('.stale-word')).toBeNull();
});

test.each<StampedField>(['idea', 'activation', 'uptime'])('a missing %s field loses its colour and reads no data, with no age', (field) => {
  const row = firstRowOf(renderCard(serviceWithStamp(field, ABSENT_STAMP)), field);
  expect(row.dataset.fresh).toBe('false');
  expect(row.querySelector('.missing')?.textContent).toBe('no data');
  expect(row.querySelector('time')).toBeNull();
});

test('a card on a grey page turns grey, and every field of it loses its colour', () => {
  const card = renderCard(allWellService(), undefined, 'file', 'ok', true);
  expect(card.dataset.grey).toBe('true');
  const rows = [...card.querySelectorAll<HTMLElement>('.ideas li, .features li, .uptime li')];
  expect(rows).toHaveLength(6);
  expect(rows.every((row) => row.dataset.fresh === 'false')).toBe(true);
});

test('a card on a page in colour keeps its colour', () => {
  const card = renderCard(allWellService());
  expect(card.dataset.grey).toBe('false');
});

test('a service with nothing reported says no data, and a service with stale data says stale data', () => {
  expect(renderCard(emptyService(), undefined, 'file', 'stale').querySelector('.card-state')?.textContent).toBe('no data');
  cleanup();
  expect(renderCard(allWellService(), undefined, 'file', 'stale').querySelector('.card-state')?.textContent).toBe('stale data');
});

test('an idea whose stage and state are the same word shows that word once', () => {
  const source = allWellService();
  const idea = must(source.ideas[1], 'building idea');
  const card = renderCard({ ...source, ideas: [idea] });
  const chips = [...card.querySelectorAll('.ideas li .chip')].map((chip) => chip.textContent);
  expect(chips).toStrictEqual(['building']);
  expect(card.querySelector('.ideas li .chip')?.getAttribute('data-idea-state')).toBe('building');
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

function flagRows(card: HTMLElement): HTMLElement[] {
  return [...card.querySelectorAll<HTMLElement>('.activation li')];
}

test('a card shows the stage and the proof of each flag from the activation answer, in the order of the answer', () => {
  const card = renderCard(allWellService(), undefined, 'file', 'ok', false, ACTIVATION);
  const rows = flagRows(card);
  expect(rows).toHaveLength(ACTIVATION.length);
  const screen = must(rows[0], 'first flag row');
  expect(screen.querySelector('.flag-name')?.textContent).toBe('cockpit-screen');
  expect(screen.querySelector('.chip')?.getAttribute('data-stage')).toBe('1');
  expect(screen.querySelector('.chip')?.textContent).toBe('stage 1');
  expect(screen.querySelector('.proof')?.textContent).toBe('live-run run-0001 sha256:aaa');
  expect(must(card.querySelector('.activation h3'), 'flags heading').textContent).toBe('Flags');
});

test('a card says no proof for a flag whose stage holds no proof in the answer', () => {
  const answer: ActivationStage[] = [
    {
      flag: 'cockpit-screen',
      stage: 2,
      proofs: [{ stage: 1, source: 'live-run', reference: 'run-0001', digest: 'sha256:aaa' }],
    },
  ];
  const card = renderCard(allWellService(), undefined, 'file', 'ok', false, answer);
  expect(must(flagRows(card)[0], 'flag row').querySelector('.proof')?.textContent).toBe('no proof for stage 2');
});

test('a card with an empty activation answer shows no flags section, as it does with the activation source flag off', () => {
  expect(renderCard(allWellService(), undefined, 'file', 'ok', false, []).querySelector('.activation')).toBeNull();
  cleanup();
  expect(renderCard(allWellService()).querySelector('.activation')).toBeNull();
});
