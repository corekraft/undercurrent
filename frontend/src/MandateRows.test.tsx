import { cleanup, render, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import mandatesSection from './fixtures/mandates-section.json';
import { CardList } from './CardList';
import { ALL_WELL } from './fixture-snapshots';
import { MandateRows } from './MandateRows';
import type { Mandate, Snapshot } from './verdict';

const SECTION = mandatesSection as Mandate[];
const NOW = new Date('2026-12-16T09:00:00Z');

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
