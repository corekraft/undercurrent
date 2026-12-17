import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { SummaryBar, type AvailabilityShown } from './SummaryBar';
import type { HeartbeatView } from './heartbeat';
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
  vi.useRealTimers();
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
  const { container } = render(<SummaryBar snapshot={snapshot} now={NOW} availability={null} />);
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

const NOT_ANSWERING = 'Not answering';

function answerOf(state: 'up' | 'down' | 'cannot-tell'): AvailabilityShown {
  return {
    kind: 'answer',
    availability: {
      state,
      parts: [{ name: 'undercurrent-bff', availableReplicas: state === 'down' ? 0 : 1, specReplicas: 1 }],
      checkedAt: NOW_ISO,
    },
  };
}

function renderWith(snapshot: Snapshot, availability: AvailabilityShown | null): HTMLElement {
  const { container } = render(<SummaryBar snapshot={snapshot} now={NOW} availability={availability} />);
  return container;
}

function bigTextOf(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('.summary-availability');
}

function bigText(container: HTMLElement): string | null | undefined {
  return bigTextOf(container)?.textContent;
}

test('an answer of up shows Up as the big text, with no verdict word beside it', () => {
  const container = renderWith(ALL_WELL, answerOf('up'));
  expect(bigText(container)).toBe('Up');
  expect(bigTextOf(container)?.dataset.state).toBe('up');
  expect(container.querySelector('.summary-verdict')).toBeNull();
});

test('an answer of down shows Down as the big text', () => {
  expect(bigText(renderWith(ALL_WELL, answerOf('down')))).toBe('Down');
});

test('an answer of cannot-tell shows Cannot tell as the big text', () => {
  expect(bigText(renderWith(ALL_WELL, answerOf('cannot-tell')))).toBe('Cannot tell');
});

test('a pending answer shows Checking as the big text, and never Up', () => {
  const container = renderWith(ALL_WELL, { kind: 'pending' });
  expect(bigText(container)).toBe('Checking');
  expect(bigTextOf(container)?.dataset.state).toBe('pending');
});

test('an answer of down shows Down as the big text, and names the part with no available replica', () => {
  const container = renderWith(ALL_WELL, answerOf('down'));
  expect(bigText(container)).toBe('Down');
  expect(bigTextOf(container)?.dataset.state).toBe('down');
  expect(container.querySelector('.summary-down-parts')?.textContent).toBe('bff: 0 of 1 ready');
});

test('a down part whose spec count is null reads as bff: 0 ready, never as 0 of null', () => {
  const noSpec: AvailabilityShown = {
    kind: 'answer',
    availability: {
      state: 'down',
      parts: [{ name: 'undercurrent-bff', availableReplicas: 0, specReplicas: null }],
      checkedAt: NOW_ISO,
    },
  };
  expect(renderWith(ALL_WELL, noSpec).querySelector('.summary-down-parts')?.textContent).toBe('bff: 0 ready');
});

test('a sign-in reading shows Cannot tell as the big text and the line Sign in again to check', () => {
  const container = renderWith(ALL_WELL, { kind: 'sign-in' });
  expect(bigText(container)).toBe('Cannot tell');
  expect(bigTextOf(container)?.dataset.state).toBe('cannot-tell');
  expect(container.querySelector('.summary-sign-in')?.textContent).toBe('Sign in again to check');
  expect(container.querySelector('section.summary-bar')?.getAttribute('data-availability')).toBe('cannot-tell');
});

test('an answer that is not Down shows no down-parts line', () => {
  expect(renderWith(ALL_WELL, answerOf('up')).querySelector('.summary-down-parts')).toBeNull();
});

test('the section names the availability state for its top edge colour, and an answer of up names up', () => {
  const container = renderWith(ALL_WELL, answerOf('up'));
  expect(container.querySelector('section.summary-bar')?.getAttribute('data-availability')).toBe('up');
  cleanup();
  expect(renderWith(ALL_WELL, { kind: 'silent' }).querySelector('section.summary-bar')?.getAttribute('data-availability')).toBe('silent');
});

const CSS = readFileSync(join(import.meta.dirname, 'cockpit.css'), 'utf8');

function ruleOf(selector: string): string {
  const start = CSS.indexOf(`${selector} {`);
  return start < 0 ? '' : CSS.slice(start, CSS.indexOf('}', start));
}

function valueOf(block: string, name: string): string | undefined {
  return new RegExp(`(?:^|[\\s{;])${name}: ([^;]+);`).exec(block)?.[1];
}

const LIGHT_THEME = ruleOf(':root:has(.cockpit-screen)');
const DARK_THEME = CSS.slice(CSS.indexOf('@media (prefers-color-scheme: dark)'), CSS.indexOf('body:has(.cockpit-screen)'));

test('each availability state takes its own colour: Up the live ok, Down and Not answering the live bad, Cannot tell the muted grey', () => {
  expect(valueOf(ruleOf(".cockpit-screen .summary-bar[data-availability='up']"), '--c')).toBe('var(--live-ok)');
  expect(valueOf(ruleOf(".cockpit-screen .summary-bar[data-availability='down']"), '--c')).toBe('var(--live-bad)');
  expect(valueOf(ruleOf(".cockpit-screen .summary-bar[data-availability='silent']"), '--c')).toBe('var(--live-bad)');
  expect(valueOf(ruleOf(".cockpit-screen .summary-bar[data-availability='cannot-tell']"), '--c')).toBe('var(--muted)');
});

test('the live colours take the ok and bad values of each theme, and the stale rule does not set them', () => {
  for (const theme of [LIGHT_THEME, DARK_THEME]) {
    expect(valueOf(theme, '--live-ok')).toBe(valueOf(theme, '--ok'));
    expect(valueOf(theme, '--live-bad')).toBe(valueOf(theme, '--bad'));
  }
  expect(ruleOf(".cockpit-screen[data-stale='true']")).not.toContain('--live');
});

test('the availability word is on one line, so that its sign and its words stay together', () => {
  expect(valueOf(ruleOf('.cockpit-screen .summary-availability'), 'white-space')).toBe('nowrap');
});

test('the current step line has 0.5 rem above it in availability mode', () => {
  expect(valueOf(ruleOf('.cockpit-screen .summary-big ~ .summary-now'), 'margin')).toBe('0.5rem 0 0');
});

test('the STALE mark beside the step in availability mode is muted', () => {
  expect(valueOf(ruleOf('.cockpit-screen .summary-big ~ .summary-now .summary-stale'), 'color')).toBe('var(--muted)');
});

test('with the availability off the section carries no availability state', () => {
  expect(renderWith(ALL_WELL, null).querySelector('section.summary-bar')?.hasAttribute('data-availability')).toBe(false);
});

test('in availability mode the lines run in order: state, last check, current step, not-connected line', () => {
  const container = renderWith(plannedSnapshot(), answerOf('up'));
  const order = [...(container.querySelector('.summary-main')?.children ?? [])].map((child) => child.className);
  expect(order).toStrictEqual(['summary-availability summary-big', 'summary-checked', 'summary-now', 'summary-not-connected']);
});

test('a BFF that does not answer shows that the application does not answer', () => {
  expect(bigText(renderWith(ALL_WELL, { kind: 'silent' }))).toBe(NOT_ANSWERING);
});

test('the current plan step shows as the line under the availability big text', () => {
  const container = renderWith(plannedSnapshot(), answerOf('up'));
  expect(container.querySelector('.summary-availability ~ .summary-now .summary-now-text')?.textContent).toBe(`Now: ${CURRENT_STEP}`);
});

test('the availability word is the big text, and the current step line sits under it', () => {
  const container = renderWith(plannedSnapshot(), answerOf('up'));
  const big = container.querySelector<HTMLElement>('.summary-main > .summary-big');
  expect(big?.textContent).toBe('Up');
  const lines = [...(container.querySelector('.summary-main')?.children ?? [])];
  expect(lines.findIndex((line) => line.classList.contains('summary-now'))).toBeGreaterThan(lines.indexOf(big as Element));
  expect(container.querySelector('.summary-main > .summary-now .summary-now-text')?.textContent).toBe(`Now: ${CURRENT_STEP}`);
});

test('the last check reads as an age in seconds that counts up between reads', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  try {
    vi.setSystemTime(NOW);
    const container = renderWith(ALL_WELL, answerOf('up'));
    expect(container.querySelector('.summary-checked')?.textContent).toBe('checked 0 s ago');
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(container.querySelector('.summary-checked')?.textContent).toBe('checked 20 s ago');
  } finally {
    vi.useRealTimers();
  }
});

test('with the availability off the summary keeps the verdict word as the big text', () => {
  const container = renderWith(ALL_WELL, null);
  expect(verdictWord(container)).toBe('All well');
  expect(bigTextOf(container)).toBeNull();
});

test('with ideas, features and uptime all missing the line under the big text names all three', () => {
  expect(renderWith(plannedSnapshot(), answerOf('up')).querySelector('.summary-not-connected')?.textContent).toBe(
    'Ideas, features and uptime history not connected yet',
  );
});

test('with only uptime missing the line under the big text names only uptime', () => {
  const noUptime: Snapshot = { ...ALL_WELL, services: [{ ...allWellService(), uptime: {} }] };
  expect(renderWith(noUptime, answerOf('up')).querySelector('.summary-not-connected')?.textContent).toBe('Uptime history not connected yet');
});

test('a connected part that is stale is not named as not connected', () => {
  const staleIdeas: Snapshot = {
    ...ALL_WELL,
    services: [{ ...allWellService(), ideas: allWellService().ideas.map((idea) => ({ ...idea, asOf: STALE_IDEA })) }],
  };
  expect(renderWith(staleIdeas, answerOf('up')).querySelector('.summary-not-connected')).toBeNull();
});

test('with every part connected the line under the big text is not shown', () => {
  expect(renderWith(ALL_WELL, answerOf('up')).querySelector('.summary-not-connected')).toBeNull();
});

test('with a current step, look first drops the ideas-are-missing and features-are-missing items and keeps plan is stale', () => {
  const container = renderWith(plannedSnapshot('2026-12-16T08:00:00Z'), answerOf('up'));
  expect(lookFirstTexts(container)).toStrictEqual(['undercurrent: plan is stale']);
});

const DOWN_ITEM = 'undercurrent: the application is down, no available replica: bff: 0 of 1 ready';
const SILENT_ITEM = 'undercurrent: the application does not answer';

test('with state Down the first Look first item says the application is down and names the parts with no available replica', () => {
  const texts = lookFirstTexts(renderWith(prodDownWithStaleIdeas(), answerOf('down')));
  expect(texts[0]).toBe(DOWN_ITEM);
});

test('with state Not answering the first Look first item says the application does not answer', () => {
  expect(lookFirstTexts(renderWith(prodDownWithStaleIdeas(), { kind: 'silent' }))[0]).toBe(SILENT_ITEM);
});

test('the availability item stands before the items about the plan and survives the cut to three', () => {
  const texts = lookFirstTexts(renderWith(prodDownWithStaleIdeas(), answerOf('down')));
  expect(texts).toHaveLength(3);
  expect(texts[0]).toBe(DOWN_ITEM);
});

test('with state Up, Cannot tell, a sign-in reading or a pending reading Look first is as it is with the flag off', () => {
  const off = lookFirstTexts(renderWith(prodDownWithStaleIdeas(), null));
  const shown: AvailabilityShown[] = [answerOf('up'), answerOf('cannot-tell'), { kind: 'sign-in' }, { kind: 'pending' }];
  for (const reading of shown) {
    expect(lookFirstTexts(renderWith(prodDownWithStaleIdeas(), reading))).toStrictEqual(off);
    cleanup();
  }
});

test('with the flag off Look first names no availability item', () => {
  const texts = lookFirstTexts(renderWith(prodDownWithStaleIdeas(), null));
  expect(texts.join(' ')).not.toContain('the application');
});

const GOOD_CHECK = '2026-12-16T08:59:45Z';

function renderBeating(reading: AvailabilityShown, heartbeat: HeartbeatView | null): HTMLElement {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  const { container } = render(<SummaryBar snapshot={ALL_WELL} now={NOW} availability={reading} heartbeat={heartbeat} />);
  return container;
}

function beatLines(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll('.summary-beat')].map((line) => line.textContent);
}

test('a good application check shows the parts running and how long ago the application answered', () => {
  const container = renderBeating(answerOf('up'), { kind: 'good', lastGoodAt: GOOD_CHECK });
  expect(beatLines(container)).toStrictEqual(['Parts running: 1 of 1', 'Application answers, checked 15 seconds ago']);
  expect(container.querySelector('.summary-checked')).toBeNull();
});

test('one failed check keeps the big word and changes only the small line', () => {
  const container = renderBeating(answerOf('up'), { kind: 'failing', lastGoodAt: GOOD_CHECK });
  expect(bigText(container)).toBe('Up');
  expect(beatLines(container)[1]).toBe('Application did not answer, last good check 15 seconds ago');
});

test.each([
  ['two failed checks show Down with the time of the last good check', 'down', { kind: 'down', lastGoodAt: GOOD_CHECK }, 'Down', 'Application does not answer, last good check at 08:59:45 UTC'],
  ['pods that are down with no check yet show Down with the reason', 'down', { kind: 'none', lastGoodAt: null }, 'Down', 'No application check yet'],
  ['no check yet shows Cannot tell with the reason', 'cannot-tell', { kind: 'none', lastGoodAt: null }, 'Cannot tell', 'No application check yet'],
  ['an offline browser shows Cannot tell with the reason, not Down', 'cannot-tell', { kind: 'offline', lastGoodAt: GOOD_CHECK }, 'Cannot tell', 'This browser is offline, so the application cannot be checked'],
] as const)('%s', (_name, state, view, word, line) => {
  const container = renderBeating(answerOf(state), view);
  expect(bigText(container)).toBe(word);
  expect(beatLines(container)[1]).toBe(line);
});

test('pods that give no count show the parts running as not known', () => {
  expect(beatLines(renderBeating({ kind: 'sign-in' }, { kind: 'good', lastGoodAt: GOOD_CHECK }))[0]).toBe('Parts running: not known');
});
