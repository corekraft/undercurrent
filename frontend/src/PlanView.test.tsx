import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PlanView } from './PlanView';
import type { Plan, PlanStep } from './verdict';

afterEach(() => {
  cleanup();
});

const TICKET_LINK = 'https://github.com/corekraft/kore/issues/5786';
const PULL_LINK = 'https://github.com/corekraft/undercurrent/pull/65';

function step(overrides: Partial<PlanStep>): PlanStep {
  return {
    alias: '5786',
    title: 'Show the plan view',
    state: 'next',
    blockedCause: null,
    replaces: null,
    subjectKey: 'undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X5E',
    lastChange: null,
    link: TICKET_LINK,
    proofLink: PULL_LINK,
    ...overrides,
  };
}

function plan(steps: PlanStep[]): Plan {
  return {
    service: 'undercurrent',
    purpose: 'Show the cockpit of each service',
    source: { file: 'infra/plans/24-undercurrent-cockpit.md', version: '1' },
    steps,
  };
}

const EVERY_STATE = plan([
  step({ title: 'Read a plan file into steps', state: 'done' }),
  step({ title: 'Show the plan view', state: 'now' }),
  step({ title: 'Show the change marks', state: 'blocked', blockedCause: 'approval' }),
  step({ title: 'Show the uptime strip', state: 'next', proofLink: null }),
  step({ title: 'Show the lanes view', state: 'later' }),
]);

function renderPlan(value: Plan, fresh = true): HTMLElement {
  const { container } = render(<PlanView plan={value} fresh={fresh} />);
  return container;
}

function chips(container: HTMLElement): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('button[data-state]')];
}

function chipFor(container: HTMLElement, title: string): HTMLButtonElement {
  const found = chips(container).find((chip) => chip.textContent.includes(title));
  if (found === undefined) throw new Error(`no chip for the step ${title}`);
  return found;
}

test('the plan view shows the purpose line of the plan', () => {
  const container = renderPlan(EVERY_STATE);
  expect(container.textContent).toContain('Show the cockpit of each service');
});

test('each step shows its state word, in the order of the plan', () => {
  const container = renderPlan(EVERY_STATE);
  const shown = chips(container).map((chip) => [chip.dataset.state, chip.textContent]);
  expect(shown).toStrictEqual([
    ['done', expect.stringContaining('done')],
    ['now', expect.stringContaining('now')],
    ['blocked', expect.stringContaining('blocked')],
    ['next', expect.stringContaining('next')],
    ['later', expect.stringContaining('later')],
  ]);
});

test('a blocked step shows one cause word beside its state word', () => {
  const container = renderPlan(EVERY_STATE);
  expect(chipFor(container, 'Show the change marks').textContent).toContain('approval');
});

test('the Now line names the step in state now and the Next line names the step in state next', () => {
  const container = renderPlan(EVERY_STATE);
  expect(container.querySelector('.plan-now-next')?.textContent).toBe(
    'Now: Show the plan view. Next: Show the uptime strip.',
  );
});

test('a click on a step shows its ticket link and its proof link', () => {
  const container = renderPlan(EVERY_STATE);
  expect(container.querySelector('a.plan-link')).toBeNull();
  fireEvent.click(chipFor(container, 'Show the plan view'));
  const ticket = container.querySelector<HTMLAnchorElement>('a.plan-link');
  const proof = container.querySelector<HTMLAnchorElement>('a.plan-proof');
  expect(ticket?.getAttribute('href')).toBe(TICKET_LINK);
  expect(proof?.getAttribute('href')).toBe(PULL_LINK);
});

test('a step with no proof link shows no proof yet on its click', () => {
  const container = renderPlan(EVERY_STATE);
  fireEvent.click(chipFor(container, 'Show the uptime strip'));
  expect(container.querySelector('.plan-proof')?.textContent).toBe('no proof yet');
  expect(container.querySelector('a.plan-proof')).toBeNull();
});

test('the plan view shows no count of tickets', () => {
  const container = renderPlan(EVERY_STATE);
  expect(container.textContent).not.toMatch(/ticket/i);
});

test('each step keeps its title and its state word in two elements, so the word stands apart from the title', () => {
  const container = renderPlan(EVERY_STATE);
  const now = chipFor(container, 'Show the plan view');
  expect(now.querySelector('.plan-step-title')?.textContent).toBe('Show the plan view');
  expect(now.querySelector('.plan-step-state')?.textContent).toBe('now');
});

test('each step carries a mark that the page draws as its own shape, hidden from a screen reader', () => {
  const container = renderPlan(EVERY_STATE);
  const marks = [...container.querySelectorAll('.plan-step .plan-step-mark')];
  expect(marks).toHaveLength(5);
  for (const mark of marks) expect(mark.getAttribute('aria-hidden')).toBe('true');
});

test('only the step in state now is the current step', () => {
  const container = renderPlan(EVERY_STATE);
  const current = chips(container).filter((chip) => chip.getAttribute('aria-current') === 'step');
  expect(current.map((chip) => chip.dataset.state)).toStrictEqual(['now']);
});

test('the track lists each step in an item that names its state', () => {
  const container = renderPlan(EVERY_STATE);
  const states = [...container.querySelectorAll<HTMLElement>('.plan-steps > li')].map((item) => item.dataset.state);
  expect(states).toStrictEqual(['done', 'now', 'blocked', 'next', 'later']);
});

test('a plan older than its promise is marked not fresh, so the page drops its colour', () => {
  expect(renderPlan(EVERY_STATE).querySelector('section.plan')?.getAttribute('data-fresh')).toBe('true');
  cleanup();
  expect(renderPlan(EVERY_STATE, false).querySelector('section.plan')?.getAttribute('data-fresh')).toBe('false');
});

test('a link of a step reads as the repository and the number, and a link that is no ticket reads as it is', () => {
  const container = renderPlan(
    plan([step({ state: 'now', proofLink: 'https://example.com/proof' })]),
  );
  fireEvent.click(chipFor(container, 'Show the plan view'));
  expect(container.querySelector('a.plan-link')?.textContent).toBe('kore#5786');
  expect(container.querySelector('a.plan-proof')?.textContent).toBe('https://example.com/proof');
});

test('a proof link to a pull request reads as the repository and the number', () => {
  const container = renderPlan(EVERY_STATE);
  fireEvent.click(chipFor(container, 'Show the plan view'));
  expect(container.querySelector('a.plan-proof')?.textContent).toBe('undercurrent#65');
});

test('a step with no link shows no link yet on its click', () => {
  const container = renderPlan(plan([step({ state: 'next', link: null })]));
  fireEvent.click(chipFor(container, 'Show the plan view'));
  expect(container.querySelector('.plan-link')?.textContent).toBe('no link yet');
  expect(container.querySelector('a.plan-link')).toBeNull();
});
