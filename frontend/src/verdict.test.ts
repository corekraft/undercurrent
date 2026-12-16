import { expect, test } from 'vitest';
import { isFieldStale, rankServices, readVerdict, serviceKind, type Feature, type Idea, type Plan, type PlanStep, type Service, type Snapshot, type Uptime } from './verdict';

const NOW = new Date('2026-12-16T09:00:00Z');
const FRESH_IDEA = '2026-12-16T08:55:00Z';
const STALE_IDEA = '2026-12-16T08:20:00Z';
const FRESH_UPTIME = '2026-12-16T08:59:00Z';
const STALE_UPTIME = '2026-12-16T08:50:00Z';

function idea(overrides: Partial<Idea> = {}): Idea {
  return {
    title: 'Read the snapshot schema',
    flag: null,
    stage: 'outcome',
    state: 'worked',
    blocked: null,
    moneyAsk: false,
    asOf: FRESH_IDEA,
    ...overrides,
  };
}

function feature(overrides: Partial<Feature> = {}): Feature {
  return {
    name: 'undercurrent-cockpit-screen',
    group: null,
    cells: {
      'kore-nonprod': { cell: 'active', since: '2026-12-14', reason: null },
      'kore-prod': { cell: 'ready', since: null, reason: null },
    },
    asOf: FRESH_IDEA,
    ...overrides,
  };
}

function uptime(overrides: Partial<Uptime> = {}): Uptime {
  return {
    state: 'up',
    lastRecord: FRESH_UPTIME,
    strip: [{ date: '2026-12-16', upMinutes: 1440, downMinutes: 0 }],
    worstDay: null,
    deploys: null,
    asOf: FRESH_UPTIME,
    ...overrides,
  };
}

function service(overrides: Partial<Service> = {}): Service {
  return {
    name: 'undercurrent',
    ideas: [idea()],
    features: [feature()],
    uptime: { 'kore-nonprod': uptime(), 'kore-prod': uptime() },
    ...overrides,
  };
}

function planStep(overrides: Partial<PlanStep> = {}): PlanStep {
  return {
    alias: '5786',
    title: 'Read a plan file into steps',
    state: 'done',
    blockedCause: null,
    replaces: null,
    subjectKey: 'undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X5D',
    lastChange: null,
    link: null,
    proofLink: null,
    ...overrides,
  };
}

function plan(overrides: Partial<Plan> = {}): Plan {
  return {
    service: 'undercurrent',
    purpose: 'Show the plan of each service',
    source: { file: 'infra/plans/24-undercurrent-cockpit.md', version: '1' },
    steps: [planStep()],
    ...overrides,
  };
}

function snapshot(...services: Service[]): Snapshot {
  return {
    schemaVersion: 1,
    observedAt: FRESH_IDEA,
    generatedAt: '2026-12-16T09:00:00Z',
    services,
    plans: services.map((named) => plan({ service: named.name })),
    changes: [],
  };
}

test('a snapshot with every field fresh and well gives All well', () => {
  const reading = readVerdict(snapshot(service()), NOW);
  expect(reading).toEqual({ verdict: 'All well', lookFirst: [], notMeasured: 0 });
});

test('a fresh outage on prod gives Needs attention with the outage as the first look-first item', () => {
  const down = service({ uptime: { 'kore-prod': uptime({ state: 'down' }) } });
  const reading = readVerdict(snapshot(down), NOW);
  expect(reading.verdict).toBe('Needs attention');
  expect(reading.lookFirst[0]).toEqual({
    kind: 'outage',
    service: 'undercurrent',
    text: 'undercurrent: kore-prod is down now',
  });
});

test('a prod outage outranks a stale idea source, and the outage comes first', () => {
  const down = service({
    ideas: [idea({ asOf: STALE_IDEA })],
    uptime: { 'kore-prod': uptime({ state: 'down' }) },
  });
  const reading = readVerdict(snapshot(down), NOW);
  expect(reading.verdict).toBe('Needs attention');
  expect(reading.lookFirst.map((item) => item.kind)).toEqual(['outage', 'stale']);
});

test('a stale outage never reads as down now, so it gives No data and not Needs attention', () => {
  const staleDown = service({ uptime: { 'kore-prod': uptime({ state: 'down', asOf: STALE_UPTIME }) } });
  const reading = readVerdict(snapshot(staleDown), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst.map((item) => item.kind)).not.toContain('outage');
});

test('a past down minute on a service that is up now never makes the state read down', () => {
  const recovered = service({
    uptime: {
      'kore-prod': uptime({
        state: 'up',
        strip: [{ date: '2026-12-10', upMinutes: 1437, downMinutes: 3 }],
        worstDay: { date: '2026-12-10', downMinutes: 3 },
        deploys: { count: 2, downNear: 0 },
      }),
    },
  });
  expect(readVerdict(snapshot(recovered), NOW)).toEqual({ verdict: 'All well', lookFirst: [], notMeasured: 0 });
});

test('a feature not proven on prod gives Needs attention with its reason in the look-first list', () => {
  const unproven = service({
    features: [
      feature({
        name: 'undercurrent-cockpit-plan',
        cells: { 'kore-prod': { cell: 'not-proven', since: null, reason: 'test failed' } },
      }),
    ],
  });
  const reading = readVerdict(snapshot(unproven), NOW);
  expect(reading.verdict).toBe('Needs attention');
  expect(reading.lookFirst).toEqual([
    {
      kind: 'not-proven',
      service: 'undercurrent',
      text: 'undercurrent: undercurrent-cockpit-plan is not proven on kore-prod (test failed)',
    },
  ]);
});

test('a money ask as the only open item gives Needs you', () => {
  const asking = service({ ideas: [idea({ moneyAsk: true, stage: 'refine', state: 'queued' })] });
  const reading = readVerdict(snapshot(asking), NOW);
  expect(reading.verdict).toBe('Needs you');
  expect(reading.lookFirst).toEqual([
    { kind: 'money-ask', service: 'undercurrent', text: 'undercurrent: money ask for Read the snapshot schema' },
  ]);
});

test('a blocked idea gives Needs attention with its title, age and cause in the look-first list', () => {
  const stalled = service({
    ideas: [
      idea({
        title: 'Show the cockpit card shell',
        stage: 'building',
        state: 'building',
        blocked: { cause: 'waiting for the write route', sinceHours: 5 },
      }),
    ],
  });
  const reading = readVerdict(snapshot(stalled), NOW);
  expect(reading.verdict).toBe('Needs attention');
  expect(reading.lookFirst).toEqual([
    {
      kind: 'blocked',
      service: 'undercurrent',
      text: 'undercurrent: Show the cockpit card shell is blocked for 5 h: waiting for the write route',
    },
  ]);
});

test('a blocked plan step gives Needs attention and shows in the look-first list with its cause', () => {
  const planned = {
    ...snapshot(service()),
    plans: [
      plan({
        steps: [
          planStep(),
          planStep({ title: 'Show the plan view', state: 'blocked', blockedCause: 'waiting for the card shell' }),
        ],
      }),
    ],
  };
  const reading = readVerdict(planned, NOW);
  expect(reading.verdict).toBe('Needs attention');
  expect(reading.lookFirst).toEqual([
    {
      kind: 'blocked',
      service: 'undercurrent',
      text: 'undercurrent: plan step Show the plan view is blocked: waiting for the card shell',
    },
  ]);
});

test('a stale idea source alone gives No data and never All well', () => {
  const stale = service({ ideas: [idea({ asOf: STALE_IDEA })] });
  const reading = readVerdict(snapshot(stale), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([{ kind: 'stale', service: 'undercurrent', text: 'undercurrent: ideas are stale' }]);
});

test('an uptime reading that is not measured gives No data and never All well', () => {
  const unmeasured = service({ uptime: { 'kore-prod': uptime({ state: 'not-measured' }) } });
  const reading = readVerdict(snapshot(unmeasured), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([
    {
      kind: 'stale',
      service: 'undercurrent',
      text: 'undercurrent: uptime is stale, unknown or not measured on kore-prod',
    },
  ]);
});

test('a service with no uptime readings gives No data and never All well', () => {
  const silent = service({ uptime: {} });
  const reading = readVerdict(snapshot(silent), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([
    { kind: 'stale', service: 'undercurrent', text: 'undercurrent: uptime has no reading for kore-prod' },
  ]);
});

test('a service with no prod uptime reading gives No data and never All well, even when non-prod is up', () => {
  const nonprodOnly = service({ uptime: { 'kore-nonprod': uptime() } });
  const reading = readVerdict(snapshot(nonprodOnly), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([
    { kind: 'stale', service: 'undercurrent', text: 'undercurrent: uptime has no reading for kore-prod' },
  ]);
});

test('a service with no ideas gives No data and never All well', () => {
  const empty = service({ ideas: [] });
  const reading = readVerdict(snapshot(empty), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([{ kind: 'stale', service: 'undercurrent', text: 'undercurrent: ideas are missing' }]);
});

test('a service with no features gives No data and never All well', () => {
  const empty = service({ features: [] });
  const reading = readVerdict(snapshot(empty), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([{ kind: 'stale', service: 'undercurrent', text: 'undercurrent: features are missing' }]);
});

test('a feature with no prod cell gives No data and never All well', () => {
  const noProd = service({
    features: [feature({ cells: { 'kore-nonprod': { cell: 'active', since: '2026-12-14', reason: null } } })],
  });
  const reading = readVerdict(snapshot(noProd), NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([
    {
      kind: 'stale',
      service: 'undercurrent',
      text: 'undercurrent: undercurrent-cockpit-screen has no cell for kore-prod',
    },
  ]);
});

test('a plan with no steps gives No data and never All well', () => {
  const emptyPlan = { ...snapshot(service()), plans: [plan({ steps: [] })] };
  const reading = readVerdict(emptyPlan, NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([{ kind: 'stale', service: 'undercurrent', text: 'undercurrent: plan has no steps' }]);
});

test('a service with no plan gives No data and never All well', () => {
  const planless = { ...snapshot(service()), plans: [] };
  const reading = readVerdict(planless, NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([{ kind: 'stale', service: 'undercurrent', text: 'undercurrent: plan is missing' }]);
});

test('a service reads only the plan whose service name is its own', () => {
  const otherPlan = { ...snapshot(service()), plans: [plan({ service: 'billing' })] };
  expect(readVerdict(otherPlan, NOW).lookFirst).toEqual([
    { kind: 'stale', service: 'undercurrent', text: 'undercurrent: plan is missing' },
  ]);
});

test('a plan older than twice its promise gives No data, judged by the observedAt of the snapshot', () => {
  const stalePlan = { ...snapshot(service()), observedAt: STALE_IDEA };
  const reading = readVerdict(stalePlan, NOW);
  expect(reading.verdict).toBe('No data');
  expect(reading.lookFirst).toEqual([{ kind: 'stale', service: 'undercurrent', text: 'undercurrent: plan is stale' }]);
});

test('a fresh bad state outranks missing data, so a stale source with a blocked idea gives Needs attention', () => {
  const mixed = service({
    ideas: [idea({ asOf: STALE_IDEA }), idea({ title: 'Show the card', blocked: { cause: 'no route', sinceHours: 1 } })],
  });
  expect(readVerdict(snapshot(mixed), NOW).verdict).toBe('Needs attention');
});

test('look-first items keep the fixed rank and stop at three', () => {
  const everything = service({
    ideas: [
      idea({ title: 'Ask for money', moneyAsk: true }),
      idea({ title: 'Stalled idea', blocked: { cause: 'no route', sinceHours: 2 } }),
      idea({ title: 'Old idea', asOf: STALE_IDEA }),
    ],
    features: [feature({ cells: { 'kore-prod': { cell: 'not-proven', since: null, reason: 'test unclear' } } })],
    uptime: { 'kore-prod': uptime({ state: 'down' }) },
  });
  const reading = readVerdict(snapshot(everything), NOW);
  expect(reading.lookFirst.map((item) => item.kind)).toEqual(['outage', 'not-proven', 'money-ask']);
});

test('the count of services with an unmeasured environment is returned', () => {
  const measured = service({ name: 'undercurrent' });
  const unmeasured = service({
    name: 'billing',
    uptime: { 'kore-nonprod': uptime({ state: 'not-measured' }), 'kore-prod': uptime() },
  });
  expect(readVerdict(snapshot(measured, unmeasured), NOW).notMeasured).toBe(1);
});

test('a snapshot with no services gives No data and never All well', () => {
  expect(readVerdict(snapshot(), NOW).verdict).toBe('No data');
});

test('rankServices puts a service with a fresh prod outage before a service with a blocked idea', () => {
  const blocked = service({ name: 'billing', ideas: [idea({ blocked: { cause: 'no route', sinceHours: 2 } })] });
  const down = service({ name: 'undercurrent', uptime: { 'kore-prod': uptime({ state: 'down' }) } });
  expect(rankServices(snapshot(blocked, down), NOW).map((ranked) => ranked.name)).toEqual(['undercurrent', 'billing']);
});

test('rankServices puts a service with a stale source before a service that is All well', () => {
  const well = service({ name: 'undercurrent' });
  const stale = service({ name: 'billing', ideas: [idea({ asOf: STALE_IDEA })] });
  expect(rankServices(snapshot(well, stale), NOW).map((ranked) => ranked.name)).toEqual(['billing', 'undercurrent']);
});

test('rankServices keeps the given order of services that share a rank', () => {
  const billing = service({ name: 'billing' });
  const undercurrent = service({ name: 'undercurrent' });
  expect(rankServices(snapshot(billing, undercurrent), NOW).map((ranked) => ranked.name)).toEqual(['billing', 'undercurrent']);
  expect(rankServices(snapshot(undercurrent, billing), NOW).map((ranked) => ranked.name)).toEqual(['undercurrent', 'billing']);
});

test('serviceKind names the worst thing a service shows, and ok for a service with nothing to look at', () => {
  const blocked = service({ name: 'billing', ideas: [idea({ blocked: { cause: 'no route', sinceHours: 2 } })] });
  const down = service({ name: 'undercurrent', uptime: { 'kore-prod': uptime({ state: 'down' }) } });
  const stale = service({ name: 'ledger', ideas: [idea({ asOf: STALE_IDEA })] });
  const well = service({ name: 'ok' });
  const whole = snapshot(blocked, down, stale, well);
  expect([blocked, down, stale, well].map((named) => serviceKind(named, whole, NOW))).toEqual(['blocked', 'outage', 'stale', 'ok']);
});

test('serviceKind puts the outage before a blocked idea in the same service', () => {
  const both = service({ ideas: [idea({ blocked: { cause: 'no route', sinceHours: 2 } })], uptime: { 'kore-prod': uptime({ state: 'down' }) } });
  expect(serviceKind(both, snapshot(both), NOW)).toBe('outage');
});

test('isFieldStale is true past twice the promised age of its field and false up to it', () => {
  expect(isFieldStale('2026-12-16T08:53:59Z', 'uptime', NOW)).toBe(true);
  expect(isFieldStale('2026-12-16T08:54:00Z', 'uptime', NOW)).toBe(false);
  expect(isFieldStale('2026-12-16T08:54:00Z', 'ideas', NOW)).toBe(false);
  expect(isFieldStale('2026-12-16T08:30:00Z', 'ideas', NOW)).toBe(false);
  expect(isFieldStale('2026-12-16T08:29:59Z', 'ideas', NOW)).toBe(true);
  expect(isFieldStale('not a time', 'plan', NOW)).toBe(true);
});
