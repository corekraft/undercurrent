const PROMISED_AGE_MINUTES = { idea: 30, activation: 30, uptime: 6 } as const;
const STALE_AFTER_PROMISES = 2;
const PAGE_GREY_AFTER_MINUTES = 30;
const MINUTE_MS = 60_000;

export type FieldKind = keyof typeof PROMISED_AGE_MINUTES;
export type Freshness = 'fresh' | 'stale' | 'missing';

export function freshnessOf(kind: FieldKind, asOf: string | null | undefined, now: Date): Freshness {
  return ageFreshness(asOf, STALE_AFTER_PROMISES * PROMISED_AGE_MINUTES[kind] * MINUTE_MS, now);
}

export function isPageGrey(observedAt: string | null | undefined, now: Date): boolean {
  return ageFreshness(observedAt, PAGE_GREY_AFTER_MINUTES * MINUTE_MS, now) !== 'fresh';
}

function ageFreshness(stamp: string | null | undefined, limitMs: number, now: Date): Freshness {
  if (stamp === null || stamp === undefined) return 'missing';
  const stampMs = Date.parse(stamp);
  if (Number.isNaN(stampMs)) return 'missing';
  return now.getTime() - stampMs > limitMs ? 'stale' : 'fresh';
}
