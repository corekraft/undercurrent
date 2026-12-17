import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { CardList } from './CardList';
import { ALL_WELL } from './fixture-snapshots';
import type { HeartbeatView } from './heartbeat';
import type { AvailabilityShown } from './SummaryBar';

const NOW = new Date('2026-12-16T09:00:00Z');
const STALE_NOW = new Date('2026-12-16T10:00:00Z');
const GOOD_CHECK = '2026-12-16T08:59:45Z';
const CSS = readFileSync(join(import.meta.dirname, 'cockpit.css'), 'utf8');

afterEach(() => {
  cleanup();
});

function ruleFor(selector: string): string {
  const found = CSS.split('}').find((rule) => (rule.split('{')[0] ?? '').split(',').some((part) => part.trim() === selector));
  return found?.split('{')[1] ?? '';
}

function valueOf(block: string, name: string): string | undefined {
  return new RegExp(`(?:^|[\\s{;])${name}: ([^;]+);`).exec(block)?.[1];
}

function answer(state: 'up' | 'down' | 'cannot-tell'): AvailabilityShown {
  return { kind: 'answer', availability: { state, parts: [], checkedAt: NOW.toISOString() } };
}

function renderList(availability: AvailabilityShown | null, heartbeat: HeartbeatView | null = null, now: Date = NOW): HTMLElement {
  const { container } = render(<CardList snapshot={ALL_WELL} source="file" now={now} availability={availability} heartbeat={heartbeat} />);
  return container;
}

function withOtherCard(): HTMLElement {
  const other = { ...ALL_WELL, services: [...ALL_WELL.services, ...ALL_WELL.services.map((service) => ({ ...service, name: 'billing' }))] };
  const { container } = render(<CardList snapshot={other} source="file" now={NOW} availability={answer('down')} />);
  return container;
}

const CARD = ".cockpit-screen .cockpit-card[data-availability='";
const CHIP = ".cockpit-screen .summary-services a[data-availability='";

const STATES = [
  { name: 'Up', reading: answer('up'), key: 'up', colour: 'var(--live-ok)', shape: "'✓'" },
  { name: 'Down', reading: answer('down'), key: 'down', colour: 'var(--live-bad)', shape: "'✕'" },
  { name: 'Not answering', reading: { kind: 'silent' } as AvailabilityShown, key: 'silent', colour: 'var(--live-bad)', shape: "'✕'" },
  { name: 'Cannot tell', reading: answer('cannot-tell'), key: 'cannot-tell', colour: 'var(--muted)', shape: "'?'" },
  { name: 'Cannot tell after a sign-in answer', reading: { kind: 'sign-in' } as AvailabilityShown, key: 'cannot-tell', colour: 'var(--muted)', shape: "'?'" },
] as const;

test.each(STATES)('with $name the card and the chip of the application carry the state', ({ reading, key }) => {
  const container = renderList(reading);
  expect(container.querySelector('article[data-service="undercurrent"]')?.getAttribute('data-availability')).toBe(key);
  expect(container.querySelector('.summary-services a[href="#cockpit-card-undercurrent"]')?.getAttribute('data-availability')).toBe(key);
});

test.each(STATES)('with $name the left edge, the ring, the badge and the chip take the colour of the state', ({ key, colour }) => {
  expect(valueOf(ruleFor(`${CARD}${key}']`), '--c')).toBe(colour);
  expect(valueOf(ruleFor(`${CHIP}${key}']`), '--c')).toBe(colour);
  expect(valueOf(ruleFor('.cockpit-screen .cockpit-card::before'), 'background')).toBe('var(--c)');
  expect(valueOf(ruleFor('.cockpit-screen .card-state'), 'color')).toBe('var(--c)');
  expect(valueOf(ruleFor('.cockpit-screen .cockpit-card[data-availability] .led'), 'border')).toBe('2px solid var(--c)');
});

test.each(STATES)('with $name the ring, the badge and the chip each show the shape of the state', ({ key, shape }) => {
  expect(valueOf(ruleFor(`${CARD}${key}'] .led::before`), 'content')).toBe(shape);
  expect(valueOf(ruleFor(`${CARD}${key}'] .card-state::before`), 'content')).toBe(shape);
  expect(valueOf(ruleFor(`${CHIP}${key}']::before`), 'content')).toBe(shape);
});

test('Down and Not answering show a cross, Up a check and Cannot tell a question mark, and no two states share a shape and a colour', () => {
  const pairs = STATES.map(({ key, colour, shape }) => `${key}|${colour}|${shape}`);
  expect(new Set(pairs).size).toBe(4);
  expect(pairs.filter((pair) => pair.endsWith("'✕'"))).toHaveLength(2);
});

test('the colours of the state are the live tokens, which the stale rule leaves alone', () => {
  const rules = STATES.map(({ key }) => ruleFor(`${CARD}${key}']`) + ruleFor(`${CHIP}${key}']`)).join('');
  expect(rules).not.toMatch(/var\(--(ok|bad)\)/);
  expect(ruleFor(".cockpit-screen[data-stale='true']")).not.toContain('--live');
});

test('a stale page still shows the live availability colour and shape on the card', () => {
  const container = renderList(answer('down'), null, STALE_NOW);
  expect(container.querySelector('section.cockpit')?.getAttribute('data-stale')).toBe('true');
  expect(container.querySelector('article[data-service="undercurrent"]')?.getAttribute('data-availability')).toBe('down');
});

test('with the flag off no card and no chip carries an availability state', () => {
  const container = renderList(null);
  expect(container.querySelectorAll('[data-availability]')).toHaveLength(0);
});

test('while the answer is pending the card and the chip keep their look', () => {
  const container = renderList({ kind: 'pending' });
  expect(container.querySelector('article[data-service="undercurrent"]')?.hasAttribute('data-availability')).toBe(false);
  expect(container.querySelector('.summary-services a[href="#cockpit-card-undercurrent"]')?.hasAttribute('data-availability')).toBe(false);
});

test('a card and a chip of another service keep their look', () => {
  const container = withOtherCard();
  expect(container.querySelector('article[data-service="billing"]')?.hasAttribute('data-availability')).toBe(false);
  expect(container.querySelector('.summary-services a[href="#cockpit-card-billing"]')?.hasAttribute('data-availability')).toBe(false);
});

function lookFirst(container: HTMLElement): string[] {
  return [...container.querySelectorAll('.summary-look-first a')].map((link) => link.textContent);
}

const OFFLINE: HeartbeatView = { kind: 'offline', lastGoodAt: GOOD_CHECK };
const NO_CHECK: HeartbeatView = { kind: 'none', lastGoodAt: null };
const GOOD: HeartbeatView = { kind: 'good', lastGoodAt: GOOD_CHECK };

test('a sign-in answer names the cause as the first Look first item', () => {
  expect(lookFirst(renderList({ kind: 'sign-in' }))[0]).toBe('undercurrent: sign in again to check the application');
});

test('an offline browser names the cause as the first Look first item', () => {
  expect(lookFirst(renderList(answer('up'), OFFLINE))[0]).toBe('undercurrent: this browser is offline, so the application cannot be checked');
});

test('no check yet names the cause as the first Look first item', () => {
  expect(lookFirst(renderList(answer('up'), NO_CHECK))[0]).toBe('undercurrent: the application has not been checked yet');
});

test('a cannot-tell answer of the cluster names the cause as the first Look first item', () => {
  expect(lookFirst(renderList(answer('cannot-tell'), GOOD))[0]).toBe('undercurrent: the cluster gave no clear count of the running parts');
  cleanup();
  expect(lookFirst(renderList(answer('cannot-tell')))[0]).toBe('undercurrent: the cluster gave no clear count of the running parts');
});

test('the cause of Cannot tell is a link to the card of the application', () => {
  const link = renderList({ kind: 'sign-in' }).querySelector('.summary-look-first a');
  expect(link?.getAttribute('href')).toBe('#cockpit-card-undercurrent');
});

test('with Up, Down or Not answering Look first names no cause of Cannot tell', () => {
  for (const reading of [answer('up'), answer('down'), { kind: 'silent' } as AvailabilityShown, { kind: 'pending' } as AvailabilityShown]) {
    const texts = lookFirst(renderList(reading, GOOD)).join(' ');
    expect(texts).not.toMatch(/sign in again|offline|not been checked|no clear count/);
    cleanup();
  }
});

test('with the flag off Look first has no cause of Cannot tell', () => {
  const texts = lookFirst(renderList(null)).join(' ');
  expect(texts).not.toMatch(/sign in again|offline|not been checked|no clear count/);
});

const FIRST_CHECK_FAILED: HeartbeatView = { kind: 'failing', lastGoodAt: null };
const PENDING: AvailabilityShown = { kind: 'pending' };

function bigWord(container: HTMLElement): string | null | undefined {
  return container.querySelector('.summary-availability')?.textContent;
}

test('pods up, a first check that failed and no good check yet name the failed check as the cause, not the cluster', () => {
  const container = renderList(answer('up'), FIRST_CHECK_FAILED);
  expect(bigWord(container)).toBe('Cannot tell');
  expect(lookFirst(container)[0]).toBe('undercurrent: the application did not answer the first check');
  expect(lookFirst(container).join(' ')).not.toMatch(/no clear count/);
});

test('a cannot-tell answer of the cluster keeps the cluster as the cause after a first check that failed', () => {
  expect(lookFirst(renderList(answer('cannot-tell'), FIRST_CHECK_FAILED))[0]).toBe('undercurrent: the cluster gave no clear count of the running parts');
});

test('pending pods with no heartbeat check finished stay Checking, with no Look first item and no mark', () => {
  const container = renderList(PENDING, NO_CHECK);
  expect(bigWord(container)).toBe('Checking');
  expect(lookFirst(container).join(' ')).not.toMatch(/undercurrent:/);
  expect(container.querySelector('article[data-service="undercurrent"]')?.hasAttribute('data-availability')).toBe(false);
  expect(container.querySelector('.summary-services a[href="#cockpit-card-undercurrent"]')?.hasAttribute('data-availability')).toBe(false);
});

test('pending pods in an offline browser still show Cannot tell', () => {
  const container = renderList(PENDING, OFFLINE);
  expect(bigWord(container)).toBe('Cannot tell');
  expect(lookFirst(container)[0]).toBe('undercurrent: this browser is offline, so the application cannot be checked');
});
