import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Plan, Service, SnapshotSource } from './verdict';
import { Card } from './Card';
import { ALL_WELL, PROD_DOWN } from './fixture-snapshots';

const MAX_TEXT_CHARACTERS = 80;

afterEach(() => {
  cleanup();
});

function must<T>(value: T | null | undefined, missing: string): T {
  if (value === null || value === undefined) throw new Error(`the card has no ${missing}`);
  return value;
}

const OBSERVED_AT = '2026-12-16T08:59:30Z';

function renderCard(service: Service, plan?: Plan, source: SnapshotSource = 'file'): HTMLElement {
  render(<Card service={service} plan={plan} source={source} asOf={OBSERVED_AT} />);
  return must(document.querySelector<HTMLElement>('article.cockpit-card'), 'article');
}

test('a card says file for a snapshot read from the snapshot file', () => {
  const card = renderCard(allWellService());
  expect(must(card.querySelector('.source'), 'source word').textContent).toBe('file');
});

test('a card says live for a snapshot read from the snapshot route', () => {
  const card = renderCard(allWellService(), undefined, 'live');
  expect(must(card.querySelector('.source'), 'source word').textContent).toBe('live');
});

test('a card shows the observedAt stamp of its snapshot', () => {
  const card = renderCard(allWellService());
  expect(must(card.querySelector('.snapshot-stamp'), 'snapshot stamp').textContent).toContain(`as of ${OBSERVED_AT}`);
});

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
  const card = renderCard(allWellService(), plan);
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
