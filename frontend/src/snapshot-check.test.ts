import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { checkSnapshot, type Refusal } from './snapshot-check';

const FIXTURES = join(import.meta.dirname, '..', '..', 'schema', 'fixtures');
const REJECTED = ['ghp_', 'github_pat_', '-----BEGIN', '/home/', '/Users/', '~/'];

function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8');
}

function changed(mutate: (snapshot: Record<string, unknown>) => void): string {
  const snapshot = JSON.parse(fixture('plan-undercurrent.json')) as Record<string, unknown>;
  mutate(snapshot);
  return JSON.stringify(snapshot);
}

function firstStep(snapshot: Record<string, unknown>): Record<string, unknown> {
  return (snapshot.plans as { steps: Record<string, unknown>[] }[])[0].steps[0];
}

function refusalsAt(refusals: Refusal[], path: string): Refusal[] {
  return refusals.filter((refusal) => refusal.path === path);
}

test('accepts every fixture of schema/fixtures, and refuses each file named refused-', () => {
  const names = readdirSync(FIXTURES).filter((file) => file.endsWith('.json'));
  for (const name of names.sort((left, right) => left.localeCompare(right))) {
    const refusals = checkSnapshot(fixture(name));
    if (name.startsWith('refused-')) {
      expect(refusals.length, `${name} was accepted`).toBeGreaterThan(0);
    } else {
      expect(refusals, `${name} was refused`).toStrictEqual([]);
    }
  }
});

test('accepts a strip day whose minutes are both null, because no canary record means not measured', () => {
  const snapshot = JSON.parse(fixture('all-well.json')) as { services: { uptime: Record<string, { strip: unknown[] }> }[] };
  const strip = snapshot.services[0]?.uptime['kore-prod']?.strip ?? [];
  strip[0] = { date: '2026-12-10', upMinutes: null, downMinutes: null };
  expect(checkSnapshot(JSON.stringify(snapshot))).toStrictEqual([]);
});

test('refuses an unknown field and names it', () => {
  const refusals = checkSnapshot(fixture('refused-unknown-field.json'));
  const named = refusals.filter((refusal) => refusal.path.endsWith('.colour'));
  expect(named).toHaveLength(1);
  expect(named[0]?.message).toContain('unknown field');
});

test('counts the 64 KiB cap in UTF-8 bytes, with no Buffer in scope', () => {
  vi.stubGlobal('Buffer', undefined);
  try {
    expect(checkSnapshot('é'.repeat(40_000))[0]?.message).toContain('over the 65536-byte cap');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('refuses a text of 81 characters and accepts one of 80', () => {
  const titled = (length: number) =>
    changed((snapshot) => {
      firstStep(snapshot).title = 'x'.repeat(length);
    });
  expect(refusalsAt(checkSnapshot(titled(80)), '$.plans[0].steps[0].title')).toStrictEqual([]);
  expect(refusalsAt(checkSnapshot(titled(81)), '$.plans[0].steps[0].title')).toHaveLength(1);
});

test('refuses a step state outside done, now, blocked, next and later', () => {
  const refusals = checkSnapshot(changed((snapshot) => {
    firstStep(snapshot).state = 'shipped';
  }));
  expect(refusalsAt(refusals, '$.plans[0].steps[0].state')).toHaveLength(1);
});

test('refuses a step that omits a field of the layout, and names the field', () => {
  const refusals = checkSnapshot(changed((snapshot) => {
    delete firstStep(snapshot).proofLink;
  }));
  expect(refusals.some((refusal) => refusal.message.includes('proofLink is required'))).toBe(true);
});

test('refuses a date that the calendar does not have, and a time with an offset', () => {
  const feb30 = checkSnapshot(changed((snapshot) => {
    snapshot.observedAt = '2026-02-30T00:00:00Z';
  }));
  const offset = checkSnapshot(changed((snapshot) => {
    snapshot.observedAt = '2026-12-16T08:55:00+01:00';
  }));
  expect(refusalsAt(feb30, '$.observedAt')).toHaveLength(1);
  expect(refusalsAt(offset, '$.observedAt')).toHaveLength(1);
});

test('refuses a link that is not a GitHub issue or pull URL', () => {
  const refusals = checkSnapshot(changed((snapshot) => {
    firstStep(snapshot).link = 'https://example.com/issues/1';
  }));
  expect(refusalsAt(refusals, '$.plans[0].steps[0].link')).toHaveLength(1);
});

test.each(REJECTED)('refuses a snapshot whose plan step holds %s, and names the step title', (rejected) => {
  const refusals = checkSnapshot(changed((snapshot) => {
    firstStep(snapshot).title = `Read ${rejected} now`;
  }));
  expect(refusals.map((refusal) => refusal.message)).toStrictEqual([
    '$.plans[0].steps[0].title holds a token or a private path, which the screen refuses. Remove it.',
  ]);
});

interface ShippedPlan {
  readonly service: string;
  readonly source: { readonly file: string };
  readonly steps: readonly { readonly alias: string; readonly title: string; readonly state: string }[];
}

test('accepts the shipped cockpit snapshot, which holds the steps of plan 24 with a state each', () => {
  const shipped = readFileSync(join(import.meta.dirname, '..', 'public', 'cockpit-snapshot.json'), 'utf8');
  expect(checkSnapshot(shipped)).toStrictEqual([]);

  const plans = (JSON.parse(shipped) as { plans: ShippedPlan[] }).plans;
  const plan = plans.find((entry) => entry.source.file === 'infra/plans/24-undercurrent-cockpit.md');
  expect(plan?.service).toBe('undercurrent');
  expect(plan?.steps.map((step) => step.alias)).toStrictEqual(
    Array.from({ length: 11 }, (_unused, index) => `step-${String(index)}`),
  );
  expect(plan?.steps[0]?.title).toBe('Step 0: Research And Decisions, Done First');
  for (const step of plan?.steps ?? []) {
    expect(['done', 'now', 'blocked', 'next', 'later'], `${step.alias} has no state`).toContain(step.state);
  }
});

function withSection(section: unknown): string {
  return changed((snapshot) => {
    snapshot.mandates = section;
  });
}

test('accepts a snapshot with a mandates section, and one without it', () => {
  const section = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'mandates-section.json'), 'utf8')) as unknown;
  expect(checkSnapshot(withSection(section))).toStrictEqual([]);
  expect(checkSnapshot(changed(() => undefined))).toStrictEqual([]);
});

test('refuses a mandate with a field the layout does not name', () => {
  const refusals = checkSnapshot(withSection([{ name: 'names', label: 'tier:now-2', colour: 'red' }]));
  expect(refusals.map((refusal) => refusal.path)).toContain('$.mandates[0].colour');
});

test('refuses a mandate count that is neither a whole number nor the word unknown', () => {
  const section = [
    {
      name: 'names',
      label: 'tier:now-2',
      tickets: { closed: 'many', total: 3 },
      openPulls: 0,
      oldestOpenPullHours: 'none',
      lastMergedAt: 'none',
    },
  ];
  expect(checkSnapshot(withSection(section)).map((refusal) => refusal.path)).toContain('$.mandates[0].tickets.closed');
});

test('refuses a mandate that holds a token, so the screen never shows one', () => {
  const token = ['ghp', '_', 'x'.repeat(36)].join('');
  const section = [
    { name: token, label: 'tier:now-2', tickets: { closed: 0, total: 0 }, openPulls: 0, oldestOpenPullHours: 'none', lastMergedAt: 'none' },
  ];
  expect(checkSnapshot(withSection(section)).length).toBeGreaterThan(0);
});

function firstService(snapshot: Record<string, unknown>): Record<string, unknown> {
  return (snapshot.services as Record<string, unknown>[])[0];
}

test('accepts the products fixture of the frontend', () => {
  const text = readFileSync(join(import.meta.dirname, 'fixtures', 'products.json'), 'utf8');
  expect(checkSnapshot(text)).toStrictEqual([]);
});

test('refuses a product name that holds a private path, and says so twice', () => {
  const refusals = checkSnapshot(changed((snapshot) => {
    snapshot.products = [{ slug: 'demo', name: '/home/agent', domains: ['demo'], lane: null }];
  }));
  expect(refusals.map((refusal) => refusal.message)).toStrictEqual([
    '$.products[0].name should be text of 1 to 80 characters with no slash.',
    '$.products[0].name holds a token or a private path, which the screen refuses. Remove it.',
  ]);
});

test('refuses a service domain that is not a slug', () => {
  const refusals = checkSnapshot(changed((snapshot) => {
    firstService(snapshot).domain = 'Not A Slug';
  }));
  expect(refusals.map((refusal) => refusal.path)).toStrictEqual(['$.services[0].domain']);
});
