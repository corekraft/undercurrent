import { expect, test } from 'vitest';
import { ageOf } from './age';

const NOW = new Date('2026-12-16T09:00:00Z');

function ago(seconds: number): string {
  return new Date(NOW.getTime() - seconds * 1000).toISOString();
}

test('an age under a minute reads just now, also for a time a little ahead of the clock', () => {
  expect(ageOf(ago(0), NOW)).toBe('just now');
  expect(ageOf(ago(59), NOW)).toBe('just now');
  expect(ageOf(ago(-30), NOW)).toBe('just now');
});

test('an age under an hour reads in whole minutes', () => {
  expect(ageOf(ago(60), NOW)).toBe('1 min ago');
  expect(ageOf(ago(2 * 60 + 40), NOW)).toBe('2 min ago');
  expect(ageOf(ago(59 * 60), NOW)).toBe('59 min ago');
});

test('an age under two days reads in whole hours, and a longer age reads in days', () => {
  expect(ageOf(ago(60 * 60), NOW)).toBe('1 h ago');
  expect(ageOf(ago(47 * 3600), NOW)).toBe('47 h ago');
  expect(ageOf(ago(48 * 3600), NOW)).toBe('2 d ago');
});

test('a time that does not parse reads unknown, never NaN', () => {
  expect(ageOf('not a time', NOW)).toBe('unknown');
});
