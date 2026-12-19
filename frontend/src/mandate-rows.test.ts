import { expect, test } from 'vitest';
import mandatesSection from './fixtures/mandates-section.json';
import { mandateRowsOf, type MandateRow } from './mandate-rows';
import type { Mandate } from './verdict';

const SECTION = mandatesSection as Mandate[];
const NONPROD = '1111111111111111111111111111111111111111';
const MAIN = '2222222222222222222222222222222222222222';

function mandateNamed(name: string): Mandate {
  const found = SECTION.find((mandate) => mandate.name === name);
  if (found === undefined) throw new Error(`the fixture has no mandate named ${name}`);
  return found;
}

function rowNamed(name: string): MandateRow {
  const row = mandateRowsOf(SECTION).find((candidate) => candidate.name === name);
  if (row === undefined) throw new Error(`the section has no row named ${name}`);
  return row;
}

function rowOf(mandate: Partial<Mandate>): MandateRow {
  const row = mandateRowsOf([{ ...mandateNamed('feature flags'), ...mandate }]).at(0);
  if (row === undefined) throw new Error('the section gave no row');
  return row;
}

test('a section of seven mandates gives seven rows, one for each mandate', () => {
  expect(mandateRowsOf(SECTION)).toHaveLength(7);
});

test('a row shows tickets closed of total, the open pull requests, the oldest pull age and the last merge', () => {
  expect(rowNamed('feature flags')).toMatchObject({
    name: 'feature flags',
    label: 'product-app-flags',
    tickets: '5 of 9',
    openPulls: '0',
    oldestPull: 'none',
    lastMerge: '2026-12-15T17:00:00Z',
    behind: false,
  });
});

test('the oldest pull age reads in hours', () => {
  expect(rowNamed('Undercurrent').oldestPull).toBe('30 h');
});

test('an unknown value shows the word unknown, in every fact of its row', () => {
  expect(rowNamed('attachments')).toMatchObject({
    label: 'unknown',
    tickets: 'unknown of unknown',
    openPulls: 'unknown',
    oldestPull: 'unknown',
    lastMerge: 'unknown',
  });
});

test('a count the publisher could not measure shows unknown beside the known count', () => {
  expect(rowNamed('data').tickets).toBe('unknown of 4');
});

test('the release row shows the nonprod commit against the main head, both short', () => {
  expect(rowNamed('Undercurrent').release).toStrictEqual({ nonprod: '1111111', main: '2222222', state: 'behind main' });
});

test('a row whose release is behind is flagged behind, so the screen paints it amber', () => {
  expect(rowNamed('Undercurrent').behind).toBe(true);
});

test('a release whose behind flag is unknown shows the word unknown and is not flagged behind', () => {
  const row = rowOf({ release: { nonprodCommit: NONPROD, mainHead: MAIN, behind: 'unknown' } });
  expect(row.release).toStrictEqual({ nonprod: '1111111', main: '2222222', state: 'unknown' });
  expect(row.behind).toBe(false);
});

test('a release with an unknown commit shows the word unknown for that commit', () => {
  const row = rowOf({ release: { nonprodCommit: 'unknown', mainHead: MAIN, behind: 'unknown' } });
  expect(row.release?.nonprod).toBe('unknown');
});

test('a mandate with no release leaves the release row empty', () => {
  expect(rowOf({ release: undefined }).release).toBeNull();
});

test('a snapshot with no mandates section gives no rows', () => {
  expect(mandateRowsOf(undefined)).toStrictEqual([]);
});
