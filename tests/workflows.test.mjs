import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, chmodSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflowPath = join(root, '.github', 'workflows', 'check.yml');
const scriptPath = join(root, 'scripts', 'check.sh');
const fullWorkflowPath = join(root, '.github', 'workflows', 'full.yml');
const fullScriptPath = join(root, 'scripts', 'full.sh');

const pinnedCheckout = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1';
const pinnedSetupJava = 'actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880';

function loadWorkflow() {
  return JSON.parse(readFileSync(workflowPath, 'utf8'));
}

function loadFullWorkflow() {
  return JSON.parse(readFileSync(fullWorkflowPath, 'utf8'));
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

function runScript(path, cwd) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // CI sets these for the pull request check; a scratch directory of a test must not inherit them.
  for (const name of ['KORE_DIR', 'PR_BASE_SHA', 'PR_HEAD_SHA', 'PR_TITLE']) delete env[name];
  return spawnSync(path, [], { cwd, env, encoding: 'utf8' });
}

function runCheck(cwd) {
  return runScript(scriptPath, cwd);
}

function scratchWithGradlew(t, exitCode) {
  const dir = scratchDir(t, { 'bff/gradlew': `#!/bin/sh\necho "gradlew $*"\nexit ${exitCode}\n` });
  chmodSync(join(dir, 'bff', 'gradlew'), 0o755);
  return dir;
}

function jdkSetupIndex(steps) {
  return steps.findIndex((step) => step.uses === pinnedSetupJava);
}

function fullGate() {
  return loadFullWorkflow().jobs.full.steps[0].run;
}

const gradleBuildFiles = [
  'bff/build.gradle.kts',
  'bff/settings.gradle.kts',
  'bff/gradle/wrapper/gradle-wrapper.properties',
];

function coveredByDefaultGradleKey(file) {
  const name = basename(file);
  return /\.gradle/.test(name) || name === 'gradle-wrapper.properties';
}

function runGate(testsResult) {
  const env = { ...process.env, TESTS_RESULT: testsResult };
  return spawnSync('bash', ['-c', fullGate()], { env, encoding: 'utf8' });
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

test('the check job sets up JDK 25.0.2 from Temurin through setup-java before it runs scripts/check.sh', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const setupIndex = jdkSetupIndex(steps);
  const runIndex = steps.findIndex((step) => step.run === 'scripts/check.sh');
  assert.ok(setupIndex >= 0, `no step uses ${pinnedSetupJava}`);
  assert.equal(steps[setupIndex].with['java-version'], '25.0.2');
  assert.equal(steps[setupIndex].with.distribution, 'temurin');
  assert.ok(runIndex > setupIndex, 'JDK 25 must be set up before scripts/check.sh runs');
});

test('the check job caches the Gradle dependencies in its JDK setup step', () => {
  const steps = loadWorkflow().jobs.check.steps;
  assert.equal(steps[jdkSetupIndex(steps)].with.cache, 'gradle');
});

test('the Gradle cache key of the check job uses the default patterns, which cover the bff build file, settings file and wrapper properties', () => {
  const steps = loadWorkflow().jobs.check.steps;
  assert.equal(steps[jdkSetupIndex(steps)].with['cache-dependency-path'], undefined);
  for (const file of gradleBuildFiles) {
    assert.ok(existsSync(join(root, file)), `${file} is missing`);
    assert.ok(coveredByDefaultGradleKey(file), `the default Gradle cache key does not cover ${file}`);
  }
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

test('check.sh runs the BFF tests with the Gradle wrapper when bff/ exists, and passes when they pass', (t) => {
  const result = runCheck(scratchWithGradlew(t, 0));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /gradlew --no-daemon check/);
});

test('check.sh exits 1 when the BFF tests fail', (t) => {
  const result = runCheck(scratchWithGradlew(t, 1));
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('check.sh does nothing for frontend/ and exits 0 without printing no tests yet', (t) => {
  const result = runCheck(scratchDir(t, { 'frontend/.keep': '' }));
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /no tests yet/);
});

const imagesKorePin = 'corekraft/kore/.github/workflows/app-images.yml@230ed42ce8b417f70d8d05d2c4c294bf8e070ffd';

function fakeNpmDir(t) {
  const dir = scratchDir(t, { 'bin/npm': '#!/bin/sh\necho "npm $*" >> "$NPM_LOG"\n' });
  chmodSync(join(dir, 'bin', 'npm'), 0o755);
  return dir;
}

test('the check job checks out kore at the commit the images workflow pins, into platform, with no credentials', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const kore = steps.find((step) => step.with?.repository === 'corekraft/kore');
  assert.ok(kore, 'no step checks out corekraft/kore');
  assert.equal(kore.uses, pinnedCheckout);
  assert.equal(kore.with.ref, imagesKorePin.split('@')[1], 'the kore checkout is not at the images pin');
  assert.equal(kore.with.path, 'platform');
  assert.equal(kore.with['persist-credentials'], false);
});

test('the check job fetches the full history, so the pull request base and head commits are present', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const app = steps.find((step) => step.uses === pinnedCheckout && !step.with.repository);
  assert.equal(app.with['fetch-depth'], 0);
});

test('the check job gives check.sh the kore checkout and the pull request base, head and title', () => {
  const steps = loadWorkflow().jobs.check.steps;
  const run = steps.find((step) => step.run === 'scripts/check.sh');
  assert.deepEqual(run.env, {
    KORE_DIR: '${{ github.workspace }}/platform',
    PR_BASE_SHA: '${{ github.event.pull_request.base.sha }}',
    PR_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    PR_TITLE: '${{ github.event.pull_request.title }}',
  });
});

test('check.sh builds the kore CLI with npm ci --ignore-scripts before it runs the tests, when KORE_DIR is set', (t) => {
  const dir = scratchDir(t);
  const bin = fakeNpmDir(t);
  const log = join(bin, 'npm.log');
  const env = { ...process.env, PATH: `${bin}/bin:${process.env.PATH}`, NPM_LOG: log, KORE_DIR: '/kore/checkout' };
  delete env.PR_HEAD_SHA;
  const result = spawnSync(scriptPath, [], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(
    readFileSync(log, 'utf8'),
    'npm --prefix /kore/checkout/tools/kore ci --ignore-scripts\nnpm --prefix /kore/checkout/tools/kore run build\n',
  );
});

test('check.sh runs the pull request check when PR_HEAD_SHA is set', (t) => {
  const dir = scratchDir(t);
  const env = { ...process.env, PR_HEAD_SHA: '0'.repeat(40), PR_BASE_SHA: '0'.repeat(40), PR_TITLE: 'fix', KORE_DIR: '' };
  const result = spawnSync(scriptPath, [], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /pull request check:/);
});

test('check.sh skips the pull request check on a push, when PR_HEAD_SHA is not set', (t) => {
  const dir = scratchDir(t);
  const env = { ...process.env };
  delete env.PR_HEAD_SHA;
  delete env.KORE_DIR;
  const result = spawnSync(scriptPath, [], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /pull request check:/);
});

test('full.yml parses as JSON', () => {
  assert.equal(typeof loadFullWorkflow(), 'object');
});

test('full.yml runs on workflow_dispatch and on nothing else', () => {
  assert.deepEqual(Object.keys(loadFullWorkflow().on), ['workflow_dispatch']);
});

test('full.yml grants only read access to repository contents', () => {
  assert.deepEqual(loadFullWorkflow().permissions, { contents: 'read' });
});

test('full.yml has exactly two jobs, named tests and full', () => {
  assert.deepEqual(Object.keys(loadFullWorkflow().jobs).sort(), ['full', 'tests']);
});

test('the full job needs the tests job', () => {
  assert.deepEqual(loadFullWorkflow().jobs.full.needs, ['tests']);
});

test('the full job runs even when the tests job did not succeed, so its own result decides', () => {
  assert.equal(loadFullWorkflow().jobs.full.if, 'always()');
});

test('every uses line in full.yml pins a 40-character commit SHA', () => {
  const uses = collectUses(loadFullWorkflow());
  assert.ok(uses.length > 0, 'the workflow should name at least one action');
  for (const reference of uses) {
    assert.match(reference, /@[0-9a-f]{40}$/, `${reference} is not pinned to a commit SHA`);
  }
});

test('the tests job runs on the pinned ubuntu-24.04 runner and is bounded to fifteen minutes', () => {
  const job = loadFullWorkflow().jobs.tests;
  assert.equal(job['runs-on'], 'ubuntu-24.04');
  assert.equal(job['timeout-minutes'], 15);
});

test('the tests job checks out with the kore pin and keeps no credentials in the checkout', () => {
  const checkout = loadFullWorkflow().jobs.tests.steps.find((step) => step.uses === pinnedCheckout);
  assert.ok(checkout, `no step uses ${pinnedCheckout}`);
  assert.equal(checkout.with['persist-credentials'], false);
});

test('the tests job sets the exact Node version 24.23.0 before it runs scripts/full.sh', () => {
  const steps = loadFullWorkflow().jobs.tests.steps;
  const setupIndex = steps.findIndex((step) => typeof step.uses === 'string' && step.uses.startsWith('actions/setup-node@'));
  const runIndex = steps.findIndex((step) => step.run === 'scripts/full.sh');
  assert.ok(setupIndex >= 0, 'no step sets up Node');
  assert.equal(steps[setupIndex].with['node-version'], '24.23.0');
  assert.ok(runIndex > setupIndex, 'Node must be set up before scripts/full.sh runs');
});

test('the tests job sets up JDK 25.0.2 from Temurin through setup-java before it runs scripts/full.sh', () => {
  const steps = loadFullWorkflow().jobs.tests.steps;
  const setupIndex = jdkSetupIndex(steps);
  const runIndex = steps.findIndex((step) => step.run === 'scripts/full.sh');
  assert.ok(setupIndex >= 0, `no step uses ${pinnedSetupJava}`);
  assert.equal(steps[setupIndex].with['java-version'], '25.0.2');
  assert.equal(steps[setupIndex].with.distribution, 'temurin');
  assert.ok(runIndex > setupIndex, 'JDK 25 must be set up before scripts/full.sh runs');
});

test('the tests job caches the Gradle dependencies in its JDK setup step', () => {
  const steps = loadFullWorkflow().jobs.tests.steps;
  assert.equal(steps[jdkSetupIndex(steps)].with.cache, 'gradle');
});

test('the Gradle cache key of the tests job uses the default patterns, which cover the bff build file, settings file and wrapper properties', () => {
  const steps = loadFullWorkflow().jobs.tests.steps;
  assert.equal(steps[jdkSetupIndex(steps)].with['cache-dependency-path'], undefined);
  for (const file of gradleBuildFiles) {
    assert.ok(existsSync(join(root, file)), `${file} is missing`);
    assert.ok(coveredByDefaultGradleKey(file), `the default Gradle cache key does not cover ${file}`);
  }
});

test('the tests job runs scripts/full.sh and nothing else', () => {
  const runs = loadFullWorkflow().jobs.tests.steps
    .filter((step) => typeof step.run === 'string')
    .map((step) => step.run);
  assert.deepEqual(runs, ['scripts/full.sh']);
});

test('the full job has one step, and that step takes the tests job result from needs', () => {
  const steps = loadFullWorkflow().jobs.full.steps;
  assert.equal(steps.length, 1);
  assert.equal(steps[0].env.TESTS_RESULT, '${{ needs.tests.result }}');
});

test('the full job passes when the tests job succeeded', () => {
  const gate = runGate('success');
  assert.equal(gate.status, 0, gate.stdout + gate.stderr);
});

for (const testsResult of ['failure', 'cancelled', 'skipped']) {
  test(`the full job fails when the tests job result is ${testsResult}`, () => {
    const gate = runGate(testsResult);
    assert.notEqual(gate.status, 0, gate.stdout + gate.stderr);
  });
}

test('the tests job checks out kore at the commit the images workflow pins, into platform, with no credentials', () => {
  const steps = loadFullWorkflow().jobs.tests.steps;
  const kore = steps.find((step) => step.with?.repository === 'corekraft/kore');
  assert.ok(kore, 'no step checks out corekraft/kore');
  assert.equal(kore.uses, pinnedCheckout);
  assert.equal(kore.with.ref, imagesKorePin.split('@')[1], 'the kore checkout is not at the images pin');
  assert.equal(kore.with.path, 'platform');
  assert.equal(kore.with['persist-credentials'], false);
});

test('the tests job gives full.sh the kore checkout, so the rule tests run with a built kore', () => {
  const run = loadFullWorkflow().jobs.tests.steps.find((step) => step.run === 'scripts/full.sh');
  assert.deepEqual(run.env, { KORE_DIR: '${{ github.workspace }}/platform' });
});

test('full.sh builds the kore CLI with npm ci --ignore-scripts before it runs the tests, when KORE_DIR is set', (t) => {
  const dir = scratchDir(t);
  const bin = fakeNpmDir(t);
  const log = join(bin, 'npm.log');
  const env = { ...process.env, PATH: `${bin}/bin:${process.env.PATH}`, NPM_LOG: log, KORE_DIR: '/kore/checkout' };
  const result = spawnSync(fullScriptPath, [], { cwd: dir, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(
    readFileSync(log, 'utf8'),
    'npm --prefix /kore/checkout/tools/kore ci --ignore-scripts\nnpm --prefix /kore/checkout/tools/kore run build\n',
  );
});

test('full.sh prints no tests yet and exits 0 in a directory with no tests/, bff/ or frontend/', (t) => {
  const result = runScript(fullScriptPath, scratchDir(t));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /no tests yet/);
});

test('full.sh runs node --test on the test files directly under tests/', () => {
  const lines = readFileSync(fullScriptPath, 'utf8').split('\n').map((line) => line.trim());
  assert.ok(
    lines.includes('node --test tests/*.test.mjs || exit 1'),
    'full.sh should run node --test with the tests/*.test.mjs glob',
  );
});

test('full.sh runs the tests in tests/ and passes when they pass', (t) => {
  const result = runScript(fullScriptPath, scratchDir(t, { 'tests/passing.test.mjs': passingTest }));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /passes/);
});

test('full.sh exits 1 when a test under tests/ fails', (t) => {
  const result = runScript(fullScriptPath, scratchDir(t, { 'tests/failing.test.mjs': failingTest }));
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('full.sh runs the BFF tests with the Gradle wrapper when bff/ exists, and passes when they pass', (t) => {
  const result = runScript(fullScriptPath, scratchWithGradlew(t, 0));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /gradlew --no-daemon check/);
});

test('full.sh exits 1 when the BFF tests fail', (t) => {
  const result = runScript(fullScriptPath, scratchWithGradlew(t, 1));
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

const pinTestLine = 'node --test "$(dirname "$0")/check-workflow-pins.test.mjs" || exit 1';

for (const [name, path] of [['check.sh', scriptPath], ['full.sh', fullScriptPath]]) {
  test(`${name} runs the workflow pin test beside itself in scripts/`, () => {
    const lines = readFileSync(path, 'utf8').split('\n').map((line) => line.trim());
    assert.ok(lines.includes(pinTestLine), `${name} should run the workflow pin test`);
  });
}

const builtPageTestLine = 'node --test "$(dirname "$0")/check-built-page.test.mjs" || exit 1';

for (const [name, path] of [['check.sh', scriptPath], ['full.sh', fullScriptPath]]) {
  test(`${name} runs the built page test beside itself in scripts/, with or without frontend/`, () => {
    const lines = readFileSync(path, 'utf8').split('\n');
    assert.ok(lines.includes(builtPageTestLine), `${name} should run the built page test outside any if`);
  });
}

const schemaTestLine = 'node --test schema/*.test.mjs || exit 1';

for (const [name, path] of [['check.sh', scriptPath], ['full.sh', fullScriptPath]]) {
  test(`${name} runs the cockpit schema tests under schema/ when schema/ exists`, () => {
    const lines = readFileSync(path, 'utf8').split('\n').map((line) => line.trim());
    assert.ok(lines.includes(schemaTestLine), `${name} should run node --test on schema/*.test.mjs`);
  });

  test(`${name} exits 1 when a cockpit schema test under schema/ fails`, (t) => {
    const result = runScript(path, scratchDir(t, { 'schema/failing.test.mjs': failingTest }));
    assert.equal(result.status, 1, result.stdout + result.stderr);
  });
}
