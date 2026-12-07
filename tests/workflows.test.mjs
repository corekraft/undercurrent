import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflowPath = join(root, '.github', 'workflows', 'check.yml');
const scriptPath = join(root, 'scripts', 'check.sh');

const pinnedCheckout = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';

function loadWorkflow() {
  return JSON.parse(readFileSync(workflowPath, 'utf8'));
}

function collectUses(node, found = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectUses(item, found);
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'uses') found.push(value);
      else collectUses(value, found);
    }
  }
  return found;
}

function scratchDir(t, files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-sh-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  return dir;
}

function runCheck(cwd) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(scriptPath, [], { cwd, env, encoding: 'utf8' });
}

const passingTest = `import { test } from 'node:test';
import assert from 'node:assert/strict';

test('passes', () => {
  assert.equal(1, 1);
});
`;

const failingTest = `import { test } from 'node:test';

test('fails', () => {
  throw new Error('boom');
});
`;

test('check.yml parses as JSON', () => {
  assert.equal(typeof loadWorkflow(), 'object');
});

test('the workflow runs on pull_request and on push to main', () => {
  const workflow = loadWorkflow();
  assert.deepEqual(Object.keys(workflow.on).sort(), ['pull_request', 'push']);
  assert.deepEqual(workflow.on.push.branches, ['main']);
});

test('the workflow has exactly one job, and it is named check', () => {
  const workflow = loadWorkflow();
  assert.deepEqual(Object.keys(workflow.jobs), ['check']);
  assert.equal(workflow.jobs.check.name, 'check');
});

test('the workflow grants only read access to repository contents', () => {
  assert.deepEqual(loadWorkflow().permissions, { contents: 'read' });
});

test('every uses line pins a 40-character commit SHA', () => {
  const uses = collectUses(loadWorkflow());
  assert.ok(uses.length > 0, 'the workflow should name at least one action');
  for (const reference of uses) {
    assert.match(reference, /@[0-9a-f]{40}$/, `${reference} is not pinned to a commit SHA`);
  }
});

test('the checkout uses the kore pin and keeps no credentials in the checkout', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const checkout = steps.find((step) => step.uses === pinnedCheckout);
  assert.ok(checkout, `no step uses ${pinnedCheckout}`);
  assert.equal(checkout.with['persist-credentials'], false);
});

test('the check job is bounded to fifteen minutes', () => {
  assert.equal(loadWorkflow().jobs.check['timeout-minutes'], 15);
});

test('the check job runs on the pinned ubuntu-24.04 runner', () => {
  assert.equal(loadWorkflow().jobs.check['runs-on'], 'ubuntu-24.04');
});

test('the check job sets the exact Node version 24.23.0 through setup-node', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const setup = steps.find((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/setup-node@'));
  assert.ok(setup, 'no step sets up Node');
  assert.equal(setup.with['node-version'], '24.23.0');
});

test('the check job sets up Node before it runs scripts/check.sh', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const setupIndex = steps.findIndex((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/setup-node@'));
  const runIndex = steps.findIndex((step) => step.run === 'scripts/check.sh');
  assert.ok(setupIndex >= 0 && runIndex > setupIndex, 'Node must be set up before scripts/check.sh runs');
});

test('the check job runs scripts/check.sh and nothing else', () => {
  const runs = loadWorkflow().jobs.check.steps
    .filter((step) => typeof step.run === 'string')
    .map((step) => step.run);
  assert.deepEqual(runs, ['scripts/check.sh']);
});

test('check.sh prints no tests yet and exits 0 when no tests/, bff/ or frontend/ exists', (t) => {
  const result = runCheck(scratchDir(t));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /no tests yet/);
});

test('check.sh runs node --test on the test files directly under tests/', () => {
  const lines = readFileSync(scriptPath, 'utf8').split('\n').map((line) => line.trim());
  assert.ok(
    lines.includes('node --test tests/*.test.mjs || exit 1'),
    'check.sh should run node --test with the tests/*.test.mjs glob',
  );
});

test('check.sh runs the tests in tests/ and passes when they pass', (t) => {
  const result = runCheck(scratchDir(t, { 'tests/passing.test.mjs': passingTest }));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /passes/);
});

test('check.sh exits 1 when a test under tests/ fails', (t) => {
  const result = runCheck(scratchDir(t, { 'tests/failing.test.mjs': failingTest }));
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('check.sh does nothing for bff/ or frontend/ and exits 0 without printing no tests yet', (t) => {
  const result = runCheck(scratchDir(t, { 'frontend/.keep': '' }));
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /no tests yet/);
});
