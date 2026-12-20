import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import mandatesSection from './fixtures/mandates-section.json';
import { CardList } from './CardList';
import { ALL_WELL } from './fixture-snapshots';
import { MandateRows } from './MandateRows';
import type { Mandate, Snapshot } from './verdict';

const SECTION = mandatesSection as Mandate[];
const NOW = new Date('2026-12-16T09:00:00Z');
const CSS = readFileSync(join(import.meta.dirname, 'cockpit.css'), 'utf8');

afterEach(() => {
  cleanup();
});

function withSection(mandates: Mandate[] | undefined): Snapshot {
  return { ...ALL_WELL, mandates };
}

test('the screen shows one row for each mandate of the section', () => {
  const { container } = render(<MandateRows mandates={SECTION} />);
  expect(container.querySelectorAll('li.mandate-row')).toHaveLength(7);
});

test('a row shows its six facts as words, with the release against the main head', () => {
  const { getByRole } = render(<MandateRows mandates={SECTION} />);
  const row = getByRole('listitem', { name: 'Undercurrent' });
  expect(within(row).getByText('tier:now-1')).toBeTruthy();
  expect(within(row).getByText('12 of 20')).toBeTruthy();
  expect(within(row).getByText('2')).toBeTruthy();
  expect(within(row).getByText('30 h')).toBeTruthy();
  expect(within(row).getByText('2026-12-16T08:10:00Z')).toBeTruthy();
  expect(within(row).getByText('1111111 nonprod, 2222222 main, behind main')).toBeTruthy();
});

test('a behind row carries the amber mark, and a row that is not behind does not', () => {
  const { getByRole } = render(<MandateRows mandates={SECTION} />);
  expect(getByRole('listitem', { name: 'Undercurrent' }).getAttribute('data-behind')).toBe('true');
  expect(getByRole('listitem', { name: 'names' }).getAttribute('data-behind')).toBe('false');
});

test('an unknown value on the screen shows the word unknown', () => {
  const { getByRole } = render(<MandateRows mandates={SECTION} />);
  const row = getByRole('listitem', { name: 'attachments' });
  expect(within(row).getAllByText('unknown').length).toBeGreaterThanOrEqual(4);
});

test('the card list shows the mandate rows when the served snapshot carries the section', () => {
  const { container } = render(<CardList snapshot={withSection(SECTION)} source="file" now={NOW} />);
  expect(container.querySelectorAll('li.mandate-row')).toHaveLength(7);
});

test('the card list shows no mandate rows when the snapshot has no mandates section', () => {
  const { container } = render(<CardList snapshot={withSection(undefined)} source="file" now={NOW} />);
  expect(container.querySelector('.mandate-list')).toBeNull();
});

test('the card list drops the mandate rows when a later snapshot holds no section, so a cleared section shows none', () => {
  const { container, rerender } = render(<CardList snapshot={withSection(SECTION)} source="file" now={NOW} />);
  expect(container.querySelectorAll('li.mandate-row')).toHaveLength(7);
  rerender(<CardList snapshot={ALL_WELL} source="file" now={NOW} />);
  expect(container.querySelector('.mandate-list')).toBeNull();
});

const ATTACHMENTS_FIELDS = [
  ['Label', 'unknown'],
  ['Tickets', 'unknown of unknown'],
  ['Open pulls', 'unknown'],
  ['Oldest pull', 'unknown'],
  ['Last merge', 'unknown'],
];

function isHidden(element: HTMLElement): boolean {
  return element.closest('[hidden], [aria-hidden="true"]') !== null || element.style.display === 'none' || element.style.visibility === 'hidden';
}

test('at 1440 pixels wide the attachments row shows its five fields with their text, and none is hidden', () => {
  window.innerWidth = 1440;
  const { container, getByRole } = render(<CardList snapshot={withSection(SECTION)} source="file" now={NOW} />);
  expect(container.querySelector('section.cockpit-screen')).not.toBeNull();
  const row = getByRole('listitem', { name: 'attachments' });
  const facts = [...row.querySelectorAll<HTMLElement>('.mandate-fact')];
  expect(
    facts.map((fact) => [fact.querySelector('.mandate-fact-name')?.textContent, fact.querySelector('.mandate-fact-value')?.textContent]),
  ).toEqual(ATTACHMENTS_FIELDS);
  expect([row, ...row.querySelectorAll<HTMLElement>('*')].filter(isHidden)).toEqual([]);
});

interface Declaration {
  readonly selector: string;
  readonly name: string;
  readonly value: string;
}

function declarationsOf(css: string): Declaration[] {
  return css.split('}').flatMap((chunk) => {
    const open = chunk.lastIndexOf('{');
    if (open < 0) return [];
    const selectors = (chunk.slice(0, open).split('{').pop() ?? '').split(',').map((selector) => selector.trim());
    const body = chunk.slice(open + 1).split(';');
    return selectors.flatMap((selector) =>
      body.flatMap((declaration) => {
        const colon = declaration.indexOf(':');
        return colon < 0 ? [] : [{ selector, name: declaration.slice(0, colon).trim(), value: declaration.slice(colon + 1).trim() }];
      }),
    );
  });
}

const CUTS_AT_ANY_VALUE = ['text-overflow', 'clip-path', 'width', 'max-width', 'height', 'max-height'];
const CUTS_AT_VALUE = new Map<string, RegExp>([
  ['overflow', /hidden|clip/],
  ['overflow-x', /hidden|clip/],
  ['overflow-y', /hidden|clip/],
  ['display', /^none$/],
  ['visibility', /^hidden$/],
  ['white-space', /^nowrap$/],
]);

function cutsOff({ name, value }: Declaration): boolean {
  return CUTS_AT_ANY_VALUE.includes(name) || (CUTS_AT_VALUE.get(name)?.test(value) ?? false);
}

test('no rule of cockpit.css hides, clips or fixes the size of the mandate rows or their fields', () => {
  const mandateRules = declarationsOf(CSS).filter((declaration) => declaration.selector.includes('.mandate-'));
  expect(mandateRules.map((declaration) => declaration.selector)).toContain('.cockpit-screen .mandate-row');
  expect(mandateRules.filter(cutsOff)).toEqual([]);
});
