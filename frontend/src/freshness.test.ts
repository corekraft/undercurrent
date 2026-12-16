import { expect, test } from 'vitest';
import { freshnessOf, isPageGrey } from './freshness';

const NOW = new Date('2026-12-16T09:00:00Z');

function minutesBefore(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

test('an idea field is fresh at sixty minutes and stale past it, twice its thirty-minute promise', () => {
  expect(freshnessOf('idea', minutesBefore(60), NOW)).toBe('fresh');
  expect(freshnessOf('idea', minutesBefore(61), NOW)).toBe('stale');
});

test('an activation field is fresh at sixty minutes and stale past it, twice its thirty-minute promise', () => {
  expect(freshnessOf('activation', minutesBefore(60), NOW)).toBe('fresh');
  expect(freshnessOf('activation', minutesBefore(61), NOW)).toBe('stale');
});

test('an uptime field is fresh at twelve minutes and stale past it, twice its six-minute promise', () => {
  expect(freshnessOf('uptime', minutesBefore(12), NOW)).toBe('fresh');
  expect(freshnessOf('uptime', minutesBefore(13), NOW)).toBe('stale');
});

test('a field with no time stamp reads missing, never fresh and never stale', () => {
  expect(freshnessOf('idea', null, NOW)).toBe('missing');
  expect(freshnessOf('activation', undefined, NOW)).toBe('missing');
  expect(freshnessOf('uptime', 'not a time', NOW)).toBe('missing');
});

test('a snapshot observed up to thirty minutes ago leaves the page in colour', () => {
  expect(isPageGrey(minutesBefore(30), NOW)).toBe(false);
});

test('a snapshot observed more than thirty minutes ago turns the page grey', () => {
  expect(isPageGrey(minutesBefore(31), NOW)).toBe(true);
});

test('a snapshot with no observed time turns the page grey, since no colour comes from absent data', () => {
  expect(isPageGrey(null, NOW)).toBe(true);
});
