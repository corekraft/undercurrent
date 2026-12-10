import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflowPath = join(root, '.github', 'workflows', 'package-visibility.yml');
const dockerfilePath = join(root, 'frontend', 'Dockerfile');

const controlPackage = 'corekraft/kore/reference';
const chosenName = 'frontend';
const testPackage = `corekraft/undercurrent/${chosenName}`;
const packageEnvValue = 'corekraft/undercurrent/${{ inputs.name }}';

function loadWorkflow() {
  return JSON.parse(readFileSync(workflowPath, 'utf8'));
}

function jobRunText(name) {
  return loadWorkflow()
    .jobs[name].steps.filter((step) => typeof step.run === 'string')
    .map((step) => step.run)
    .join('\n');
}

function allRunText() {
  return ['push', 'check'].map(jobRunText).join('\n');
}

function frontendSourceLabel() {
  const match = readFileSync(dockerfilePath, 'utf8').match(/^LABEL org\.opencontainers\.image\.source="([^"]*)"$/m);
  assert.ok(match, 'frontend/Dockerfile has no source label line');
  return match[1];
}

function checkScript() {
  const runs = loadWorkflow()
    .jobs.check.steps.filter((step) => typeof step.run === 'string')
    .map((step) => step.run);
  assert.equal(runs.length, 1, 'the check job should run one script step');
  return runs[0];
}

function pushCheckScript() {
  return loadWorkflow().jobs.push.steps[0].run;
}

const fakeCurl = `#!/bin/sh
out=""
fmt=""
url=""
login=""
bearer=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -w) fmt="$2"; shift 2 ;;
    -u) login="$2"; shift 2 ;;
    -H) bearer="$2"; shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
printf '%s\\n' "$url" >> "$FAKE_CURL_LOG"
tok="anonymous-token"
case "$url" in
  *"scope=repository:corekraft/kore/reference:"*) code="$FAKE_KORE_TOKEN" ;;
  *"/token?"*)
    if [ -n "$login" ]; then
      code="$FAKE_LOGIN_TOKEN"
      tok="login-token"
    else
      code="$FAKE_TEST_TOKEN"
    fi
    ;;
  *"/v2/corekraft/kore/reference/"*) code="$FAKE_KORE_LIST" ;;
  *"/tags/list"*)
    case "$bearer" in
      *login-token*) code="$FAKE_LOGIN_LIST" ;;
      *) code="$FAKE_TEST_LIST" ;;
    esac
    ;;
  *) code="000" ;;
esac
if [ -n "$out" ] && [ "$out" != "/dev/null" ]; then
  printf 'file %s\\n' "$url" >> "$FAKE_CURL_LOG"
  printf '{"token":"%s"}' "$tok" > "$out"
  printf '%s' "$code"
elif [ -z "$out" ]; then
  printf '{"token":"%s"}\\n%s' "$tok" "$code"
else
  printf '%s' "$code"
fi
`;

function runScript(t, script, statuses) {
  const dir = mkdtempSync(join(tmpdir(), 'visibility-job-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const curlPath = join(dir, 'curl');
  writeFileSync(curlPath, fakeCurl);
  chmodSync(curlPath, 0o755);
  const scriptPath = join(dir, 'job.sh');
  writeFileSync(scriptPath, script);
  const logPath = join(dir, 'requests.log');
  writeFileSync(logPath, '');
  const env = {
    ...process.env,
    PATH: `${dir}:${process.env.PATH}`,
    FAKE_CURL_LOG: logPath,
    PACKAGE: testPackage,
    GITHUB_TOKEN: 'fake-workflow-token',
    GITHUB_ACTOR: 'fake-actor',
    FAKE_KORE_TOKEN: '200',
    FAKE_KORE_LIST: '200',
    FAKE_TEST_TOKEN: '401',
    FAKE_TEST_LIST: '401',
    FAKE_LOGIN_TOKEN: '200',
    FAKE_LOGIN_LIST: '200',
    ...statuses,
  };
  const result = spawnSync('bash', [scriptPath], { env, encoding: 'utf8' });
  return { ...result, requests: readFileSync(logPath, 'utf8') };
}

function runCheckJob(t, statuses) {
  return runScript(t, checkScript(), statuses);
}

function runPushCheck(t, statuses) {
  return runScript(t, pushCheckScript(), statuses);
}

test('the visibility workflow parses as JSON', () => {
  assert.equal(typeof loadWorkflow(), 'object');
});

test('the visibility workflow runs on workflow_dispatch and on nothing else', () => {
  assert.deepEqual(Object.keys(loadWorkflow().on), ['workflow_dispatch']);
});

test('the visibility workflow takes one required name input that is one of the five packages', () => {
  const inputs = loadWorkflow().on.workflow_dispatch.inputs;
  assert.deepEqual(Object.keys(inputs), ['name']);
  assert.equal(inputs.name.type, 'choice');
  assert.equal(inputs.name.required, true);
  assert.deepEqual(inputs.name.options, ['seed-probe', 'seed-probe-linked', 'seed-probe-window', 'frontend', 'bff']);
});

test('the visibility workflow has exactly two jobs, named push and check', () => {
  assert.deepEqual(Object.keys(loadWorkflow().jobs).sort(), ['check', 'push']);
});

test('the visibility workflow grants no permission at the top level', () => {
  assert.deepEqual(loadWorkflow().permissions, {});
});

test('the push job may write packages and nothing else', () => {
  assert.deepEqual(loadWorkflow().jobs.push.permissions, { packages: 'write' });
});

test('the check job has no permission', () => {
  assert.deepEqual(loadWorkflow().jobs.check.permissions, {});
});

test('the check job runs only after the push job succeeds', () => {
  const needs = loadWorkflow().jobs.check.needs;
  assert.deepEqual([].concat(needs), ['push']);
});

test('the push job and the check job both take the package from the name input', () => {
  assert.equal(loadWorkflow().jobs.push.env.PACKAGE, packageEnvValue);
  assert.equal(loadWorkflow().jobs.check.env.PACKAGE, packageEnvValue);
});

test('the push job checks the package in its first step, before it logs in or builds', () => {
  const steps = loadWorkflow().jobs.push.steps;
  const loginIndex = steps.findIndex((step) => typeof step.run === 'string' && step.run.includes('docker login'));
  assert.ok(loginIndex > 0, 'the push job does not log in after a check step');
  assert.match(steps[0].run, /tags\/list/);
});

test('the push check gives the workflow token to the read and no other value', () => {
  assert.deepEqual(loadWorkflow().jobs.push.steps[0].env, { GITHUB_TOKEN: '${{ github.token }}' });
});

test('the push job builds its image from scratch with one file and no app content', () => {
  const run = jobRunText('push');
  assert.match(run, /FROM scratch/);
  const copies = run.match(/COPY [^ \\'"]+/g) ?? [];
  assert.deepEqual(copies, ['COPY marker.txt']);
  assert.doesNotMatch(run, /COPY \.|ADD |--secret|build-arg/);
});

test('the push job labels its image with the source label of frontend/Dockerfile', () => {
  const label = frontendSourceLabel();
  assert.ok(
    jobRunText('push').includes(`LABEL org.opencontainers.image.source="${label}"`),
    `the push job does not carry the label ${label}`,
  );
});

test('the push job builds and pushes the package named by the input with buildx and no provenance or SBOM', () => {
  const run = jobRunText('push');
  assert.match(run, /docker buildx build /);
  assert.match(run, /--provenance=false/);
  assert.match(run, /--sbom=false/);
  assert.match(run, /--push/);
  assert.ok(run.includes('ghcr.io/$PACKAGE:${{ github.run_id }}'), 'the push job does not push to the package named by the input');
});

test('no step signs, attests or makes build provenance', () => {
  const text = `${allRunText()}\n${JSON.stringify(loadWorkflow())}`;
  assert.doesNotMatch(text, /cosign|attest|sigstore|slsa|provenance=true|sbom=true|--sign/i);
});

test('the push job logs in to the registry with the workflow token and no other secret', () => {
  const push = loadWorkflow().jobs.push;
  assert.match(jobRunText('push'), /docker login ghcr\.io/);
  const values = push.steps.flatMap((step) => Object.values(step.env ?? {}));
  assert.ok(values.includes('${{ github.token }}'), 'the push job does not pass the workflow token to the login');
  for (const value of values) {
    assert.doesNotMatch(value, /secrets\.(?!GITHUB_TOKEN)/, `${value} names a secret other than the workflow token`);
  }
});

test('the check job names no login, no secret and no token', () => {
  const text = jobRunText('check');
  assert.doesNotMatch(text, /docker login|secrets\.|github\.token|GITHUB_TOKEN|Basic /);
});

test('the push check passes when the login reads the package and no login gets its tag list refused', (t) => {
  const result = runPushCheck(t, { FAKE_TEST_TOKEN: '401' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the push check passes when no login gets its tag list refused with 403', (t) => {
  const result = runPushCheck(t, { FAKE_TEST_TOKEN: '200', FAKE_TEST_LIST: '403' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the push check keeps the registry token responses out of every file', (t) => {
  const result = runPushCheck(t, {});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.requests, /^file /m);
});

test('the push check stops the push when the login token request is refused', (t) => {
  const result = runPushCheck(t, { FAKE_LOGIN_TOKEN: '401' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the push check stops the push when the login cannot read the tag list', (t) => {
  const result = runPushCheck(t, { FAKE_LOGIN_LIST: '401' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the push check stops the push and says the package is public when no login can read its tag list', (t) => {
  const result = runPushCheck(t, { FAKE_TEST_TOKEN: '200', FAKE_TEST_LIST: '200' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /public/);
});

test('the push check stops the push on an unexpected status with no login', (t) => {
  const result = runPushCheck(t, { FAKE_TEST_TOKEN: '500' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the check job passes when the control package reads and the package is private at the token step', (t) => {
  const result = runCheckJob(t, { FAKE_TEST_TOKEN: '401' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the check job passes when the package gives a token but its tag list is refused', (t) => {
  const result = runCheckJob(t, { FAKE_TEST_TOKEN: '200', FAKE_TEST_LIST: '401' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the check job passes when the package tag list is refused with 403', (t) => {
  const result = runCheckJob(t, { FAKE_TEST_TOKEN: '200', FAKE_TEST_LIST: '403' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the check job fails and says the package is public when its tag list is readable', (t) => {
  const result = runCheckJob(t, { FAKE_TEST_TOKEN: '200', FAKE_TEST_LIST: '200' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /public/);
});

test('the check job fails when the control token request is refused', (t) => {
  const result = runCheckJob(t, { FAKE_KORE_TOKEN: '401' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the check job fails when the control tag list is refused', (t) => {
  const result = runCheckJob(t, { FAKE_KORE_LIST: '401' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the check job reads no package named by the input when the control package fails', (t) => {
  const result = runCheckJob(t, { FAKE_KORE_TOKEN: '500' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.ok(!result.requests.includes(testPackage), 'the package was read after the control failed');
});

test('the check job fails on an unexpected status from the package token request', (t) => {
  const result = runCheckJob(t, { FAKE_TEST_TOKEN: '500' });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the check job reads the control package before the package named by the input', (t) => {
  const result = runCheckJob(t, { FAKE_TEST_TOKEN: '401' });
  const lines = result.requests.trim().split('\n');
  assert.ok(lines[0].includes(controlPackage), `first request was ${lines[0]}`);
  assert.ok(lines.some((line) => line.includes(testPackage)), 'the package named by the input was never read');
});
