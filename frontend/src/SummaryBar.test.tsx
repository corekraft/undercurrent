import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { SummaryBar } from './SummaryBar';
import { ALL_WELL, PROD_DOWN } from './fixture-snapshots';
import { readVerdict, type Idea, type Plan, type Service, type Snapshot, type Uptime } from './verdict';

const NOW = new Date('2026-12-16T09:00:00Z');
const NOW_ISO = '2026-12-16T09:00:00Z';
const CURRENT_STEP = 'Step 2: The Plan View, From A File';
const STALE_IDEA = '2026-12-16T08:20:00Z';
const NONPROD = 'kore-nonprod';
const PROD = 'kore-prod';

afterEach(() => {
  cleanup();
});

function must<T>(value: T | undefined, missing: string): T {
  if (value === undefined) throw new Error(`the fixture has no ${missing}`);
  return value;
}

function allWellService(): Service {
  return must(ALL_WELL.services.at(0), 'service');
}

function uptimeOf(service: Service, environment: string): Uptime {
  return must(service.uptime[environment], `uptime for ${environment}`);
}

function prodDownWithStaleIdeas(): Snapshot {
  return {
    ...PROD_DOWN,
    services: PROD_DOWN.services.map((service) => ({
      ...service,
      ideas: service.ideas.map((idea) => ({ ...idea, asOf: STALE_IDEA })),
    })),
  };
}

function blockedIdea(title: string): Idea {
  return { ...must(allWellService().ideas.at(0), 'idea'), title, blocked: { cause: 'waiting for the write route', sinceHours: 5 } };
}

function notMeasuredAt(service: Service, environment: string): Service {
  return { ...service, uptime: { ...service.uptime, [environment]: { ...uptimeOf(service, environment), state: 'not-measured' } } };
}

function renderBar(snapshot: Snapshot): HTMLElement {
  const { container } = render(<SummaryBar snapshot={snapshot} now={NOW} />);
  return container;
}

function verdictWord(container: HTMLElement): string | undefined {
  return container.querySelector('.summary-verdict')?.textContent;
}

function lookFirstTexts(container: HTMLElement): string[] {
  return [...container.querySelectorAll('.summary-look-first a')].map((link) => link.textContent);
}

test('a prod outage with a stale idea source shows Needs attention', () => {
  expect(verdictWord(renderBar(prodDownWithStaleIdeas()))).toBe('Needs attention');
});

test('a prod outage with a stale idea source lists the outage first, then the stale source', () => {
  expect(lookFirstTexts(renderBar(prodDownWithStaleIdeas()))).toStrictEqual([
    'undercurrent: kore-prod is down now',
    'undercurrent: ideas are stale',
  ]);
});

test('fresh and all-good data shows All well with no look-first link', () => {
  const container = renderBar(ALL_WELL);
  expect(verdictWord(container)).toBe('All well');
  expect(container.querySelector('.summary-look-first')).toBeNull();
});

test('at most three look-first links show, even when more items need attention', () => {
  const crowded: Snapshot = {
    ...PROD_DOWN,
    services: [
      {
        ...must(PROD_DOWN.services.at(0), 'service'),
        ideas: ['First idea', 'Second idea', 'Third idea', 'Fourth idea'].map(blockedIdea),
      },
    ],
  };
  expect(lookFirstTexts(renderBar(crowded))).toStrictEqual([
    'undercurrent: kore-prod is down now',
    'undercurrent: First idea is blocked for 5 h: waiting for the write route',
    'undercurrent: Second idea is blocked for 5 h: waiting for the write route',
  ]);
});

test('a service not measured is counted in the bar and never reads All well', () => {
  const unmeasured: Snapshot = {
    ...ALL_WELL,
    services: [notMeasuredAt(allWellService(), NONPROD)],
  };
  const container = renderBar(unmeasured);
  expect(verdictWord(container)).not.toBe('All well');
  expect(container.querySelector('.summary-not-measured')?.textContent).toBe('1 service not measured');
});

test('the bar counts each service that is not measured', () => {
  const unmeasured = notMeasuredAt(allWellService(), PROD);
  const twoUnmeasured: Snapshot = {
    ...ALL_WELL,
    services: [
      { ...unmeasured, name: 'billing' },
      { ...unmeasured, name: 'ledger' },
    ],
  };
  expect(renderBar(twoUnmeasured).querySelector('.summary-not-measured')?.textContent).toBe('2 services not measured');
});

test('the bar shows no ticket count', () => {
  expect(renderBar(prodDownWithStaleIdeas()).textContent).not.toMatch(/ticket/i);
});

test('the bar names its verdict as a slug for the page to colour, and Needs attention is not All well', () => {
  const slug = (snapshot: Snapshot) => renderBar(snapshot).querySelector('section.summary-bar')?.getAttribute('data-verdict');
  expect(slug(ALL_WELL)).toBe('all-well');
  cleanup();
  expect(slug(PROD_DOWN)).toBe('needs-attention');
  cleanup();
  expect(slug({ ...ALL_WELL, services: [] })).toBe('no-data');
});

test('each look-first item names its kind, so the page draws it with its own mark', () => {
  const kinds = [...renderBar(prodDownWithStaleIdeas()).querySelectorAll('.summary-look-first li')].map((row) => row.getAttribute('data-kind'));
  expect(kinds).toStrictEqual(['outage', 'stale']);
});

test('the bar shows the words Look first above the items, and nothing when there is no item', () => {
  expect(renderBar(prodDownWithStaleIdeas()).querySelector('.summary-label')?.textContent).toBe('Look first');
  cleanup();
  expect(renderBar(ALL_WELL).querySelector('.summary-label')).toBeNull();
});

test('the bar lists each service as a link to its card, worst first, with its state kind', () => {
  const billing: Service = { ...allWellService(), name: 'billing' };
  const plan = must(ALL_WELL.plans.at(0), 'plan');
  const container = renderBar({
    ...PROD_DOWN,
    services: [billing, must(PROD_DOWN.services.at(0), 'service')],
    plans: [...PROD_DOWN.plans, { ...plan, service: 'billing' }],
  });
  const pips = [...container.querySelectorAll<HTMLAnchorElement>('.summary-services a')];
  expect(pips.map((pip) => [pip.textContent, pip.dataset.kind, pip.getAttribute('href')])).toStrictEqual([
    ['undercurrent', 'outage', '#cockpit-card-undercurrent'],
    ['billing', 'ok', '#cockpit-card-billing'],
  ]);
});

test('the bar shows no not-measured line when every service is measured', () => {
  expect(renderBar(ALL_WELL).querySelector('.summary-not-measured')).toBeNull();
});

test('the service links sit in the side column with the Look first items, never in the verdict column', () => {
  const container = renderBar(prodDownWithStaleIdeas());
  expect(container.querySelector('.summary-main .summary-services')).toBeNull();
  expect(container.querySelector('.summary-side .summary-services')).not.toBeNull();
  expect(container.querySelector('.summary-side .summary-look-first')).not.toBeNull();
  cleanup();
  const quiet = renderBar(ALL_WELL);
  expect(quiet.querySelector('.summary-side .summary-services')).not.toBeNull();
  expect(quiet.querySelector('.summary-side .summary-look-first')).toBeNull();
});

function currentStepPlan(service: string, currentState: Plan['steps'][number]['state'] = 'now'): Plan {
  const step = (alias: string, title: string, state: Plan['steps'][number]['state']): Plan['steps'][number] => ({
    alias,
    title,
    state,
    blockedCause: null,
    replaces: null,
    subjectKey: `undercurrent:planstep:${alias}`,
    lastChange: null,
    link: null,
    proofLink: null,
  });
  return {
    service,
    purpose: 'Build the cockpit',
    source: { file: 'infra/plans/24-undercurrent-cockpit.md', version: '8a535fb69769' },
    steps: [
      step('step-1', 'Step 1: Snapshot Contract With Plans And Records', 'done'),
      step('step-2', CURRENT_STEP, currentState),
      step('step-3', 'Step 3: Use It', 'next'),
    ],
  };
}

function plannedSnapshot(observedAt: string = NOW_ISO): Snapshot {
  const name = allWellService().name;
  return { ...ALL_WELL, observedAt, services: [{ name, ideas: [], features: [], uptime: {} }], plans: [currentStepPlan(name)] };
}

test('a plan with no other data shows its current step as the big text, and no No data verdict', () => {
  const container = renderBar(plannedSnapshot());
  expect(container.querySelector('.summary-now-text')?.textContent).toBe(`Now: ${CURRENT_STEP}`);
  expect(container.querySelector('.summary-verdict')).toBeNull();
});

test('a plan with no other data says under the big text that ideas, features and uptime are not connected yet', () => {
  expect(renderBar(plannedSnapshot()).querySelector('.summary-not-connected')?.textContent).toBe(
    'Ideas, features and uptime not connected yet',
  );
});

test('a plan with no current step keeps No data as the big text', () => {
  const container = renderBar({ ...plannedSnapshot(), plans: [currentStepPlan(allWellService().name, 'next')] });
  expect(verdictWord(container)).toBe('No data');
  expect(container.querySelector('.summary-now')).toBeNull();
});

test('a Needs you state keeps its verdict as the big text, with no current step in its place', () => {
  const service = allWellService();
  const asked: Snapshot = {
    ...ALL_WELL,
    services: [{ ...service, ideas: service.ideas.map((idea) => ({ ...idea, moneyAsk: true })) }],
    plans: [currentStepPlan(service.name)],
  };
  const container = renderBar(asked);
  expect(verdictWord(container)).toBe('Needs you');
  expect(container.querySelector('.summary-now')).toBeNull();
});

test('a Needs attention state keeps its verdict as the big text, with no current step in its place', () => {
  const service = must(PROD_DOWN.services.at(0), 'service');
  const container = renderBar({ ...PROD_DOWN, plans: [currentStepPlan(service.name)] });
  expect(verdictWord(container)).toBe('Needs attention');
  expect(container.querySelector('.summary-now')).toBeNull();
});

test('a stale plan keeps its STALE mark beside the big text', () => {
  const container = renderBar(plannedSnapshot('2026-12-16T08:00:00Z'));
  expect(container.querySelector('.summary-now-text')?.textContent).toBe(`Now: ${CURRENT_STEP}`);
  expect(container.querySelector('.summary-now .summary-stale')?.textContent).toBe('STALE');
});

test('a fresh plan shows no STALE mark beside the big text', () => {
  expect(renderBar(plannedSnapshot()).querySelector('.summary-stale')).toBeNull();
});

test('the verdict in the data stays No data while its current step shows as the big text', () => {
  const snapshot = plannedSnapshot();
  const container = renderBar(snapshot);
  expect(container.querySelector('section.summary-bar')?.getAttribute('data-verdict')).toBe('no-data');
  expect(readVerdict(snapshot, NOW).verdict).toBe('No data');
});
