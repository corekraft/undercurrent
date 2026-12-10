import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const workflowPath = join(root, '.github', 'workflows', 'package-seed.yml');
const dockerfilePath = join(root, 'frontend', 'Dockerfile');

const packageEnvValue = 'corekraft/undercurrent/${{ inputs.name }}';
const testPackage = 'corekraft/undercurrent/seed-probe-window';

function loadWorkflow() {
  return JSON.parse(readFileSync(workflowPath, 'utf8'));
}

function steps() {
  return loadWorkflow().jobs.seed.steps;
}

function stepRun(index) {
  return steps()[index].run;
}

function frontendSourceLabel() {
  const match = readFileSync(dockerfilePath, 'utf8').match(/^LABEL org\.opencontainers\.image\.source="([^"]*)"$/m);
  assert.ok(match, 'frontend/Dockerfile has no source label line');
  return match[1];
}

function stepIndex(predicate) {
  const index = steps().findIndex(predicate);
  assert.ok(index >= 0, 'no step matches');
  return index;
}

function gateIndex() {
  return stepIndex((step) => typeof step.run === 'string' && step.run.includes('gh api repos/$GITHUB_REPOSITORY --jq .private'));
}

function pushIndex() {
  return stepIndex((step) => typeof step.run === 'string' && step.run.includes('docker buildx build'));
}

function publicCheckIndex() {
  return stepIndex((step) => typeof step.run === 'string' && step.run.includes('tags/list') && !step.run.includes('docker'));
}

const fakeGh = `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_GH_LOG"
echo "$FAKE_PRIVATE"
`;

const fakeCurl = `#!/bin/sh
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -w) shift 2 ;;
    -H) shift 2 ;;
    -u) printf 'login sent\\n' >> "$FAKE_CURL_LOG"; shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
printf '%s\\n' "$url" >> "$FAKE_CURL_LOG"
case "$url" in
  *"/token?"*)
    code="$FAKE_TOKEN_CODE"
    body='{"token":"anonymous-token"}'
    ;;
  *"/tags/list"*)
    code="$FAKE_LIST_CODE"
    body='{}'
    ;;
  *) code=000; body='' ;;
esac
if [ -n "$out" ] && [ "$out" != /dev/null ]; then
  printf '%s' "$body" > "$out"
fi
printf '%s' "$code"
`;

const fakeDocker = `#!/bin/sh
printf '%s config=%s\\n' "$*" "\${DOCKER_CONFIG:-unset}" >> "$FAKE_DOCKER_LOG"
if [ "$1" = login ] && [ -n "\${DOCKER_CONFIG:-}" ]; then
  cat > "$DOCKER_CONFIG/config.json"
fi
`;

function runWithFakes(t, script, fakes, env) {
  const dir = mkdtempSync(join(tmpdir(), 'package-seed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(fakes)) {
    const path = join(dir, name);
    writeFileSync(path, body);
    chmodSync(path, 0o755);
  }
  const scriptPath = join(dir, 'step.sh');
  writeFileSync(scriptPath, script);
  const logPath = join(dir, 'requests.log');
  writeFileSync(logPath, '');
  const result = spawnSync('bash', [scriptPath], {
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH}`,
      FAKE_CURL_LOG: logPath,
      FAKE_GH_LOG: logPath,
      GITHUB_REPOSITORY: 'corekraft/undercurrent',
      PACKAGE: testPackage,
      ...env,
    },
    encoding: 'utf8',
  });
  return { ...result, requests: readFileSync(logPath, 'utf8') };
}

function runGate(t, privateAnswer) {
  return runWithFakes(t, stepRun(gateIndex()), { gh: fakeGh }, {
    FAKE_PRIVATE: privateAnswer,
  });
}

function runPublicCheck(t, tokenCode, listCode) {
  return runWithFakes(t, stepRun(publicCheckIndex()), { curl: fakeCurl }, {
    FAKE_TOKEN_CODE: tokenCode,
    FAKE_LIST_CODE: listCode,
  });
}

test('the seed workflow parses as JSON', () => {
  assert.equal(typeof loadWorkflow(), 'object');
});

test('the seed workflow runs on workflow_dispatch and on nothing else', () => {
  assert.deepEqual(Object.keys(loadWorkflow().on), ['workflow_dispatch']);
});

test('the seed workflow takes one required name input that is one of the three seed packages', () => {
  const inputs = loadWorkflow().on.workflow_dispatch.inputs;
  assert.deepEqual(Object.keys(inputs), ['name']);
  assert.equal(inputs.name.type, 'choice');
  assert.equal(inputs.name.required, true);
  assert.deepEqual(inputs.name.options, ['seed-probe-window', 'frontend', 'bff']);
});

test('the seed workflow has exactly one job, named seed', () => {
  assert.deepEqual(Object.keys(loadWorkflow().jobs), ['seed']);
});

test('the seed workflow grants no permission at the top level', () => {
  assert.deepEqual(loadWorkflow().permissions, {});
});

test('the seed job may write packages and nothing else', () => {
  assert.deepEqual(loadWorkflow().jobs.seed.permissions, { packages: 'write' });
});

test('the seed job takes the package from the name input', () => {
  assert.equal(loadWorkflow().jobs.seed.env.PACKAGE, packageEnvValue);
});

test('the gate lets the run go on when gh api answers true', (t) => {
  const result = runGate(t, 'true');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the gate refuses to push when gh api answers false', (t) => {
  const result = runGate(t, 'false');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /not private/);
});

test('the gate refuses to push when gh api answers with anything but true', (t) => {
  const result = runGate(t, '');
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the gate gives the workflow token to gh as GH_TOKEN and no other value', () => {
  assert.deepEqual(steps()[gateIndex()].env, { GH_TOKEN: '${{ github.token }}' });
});

test('the gate runs before the push', () => {
  assert.ok(gateIndex() < pushIndex(), 'the push runs before the private gate');
});

test('the push builds an image from scratch with no copied file', () => {
  const run = stepRun(pushIndex());
  assert.match(run, /FROM scratch/);
  assert.doesNotMatch(run, /\bCOPY\b|\bADD\b/);
});

test('the push labels its image with the source label of frontend/Dockerfile', () => {
  const label = frontendSourceLabel();
  assert.ok(
    stepRun(pushIndex()).includes(`LABEL org.opencontainers.image.source="${label}"`),
    `the push does not carry the label ${label}`,
  );
});

test('the push builds and pushes the package named by the input with buildx and no provenance or SBOM', () => {
  const run = stepRun(pushIndex());
  assert.match(run, /docker buildx build /);
  assert.match(run, /--provenance=false/);
  assert.match(run, /--sbom=false/);
  assert.match(run, /--push/);
  assert.ok(run.includes('ghcr.io/$PACKAGE:${{ github.run_id }}'), 'the push does not push to the package named by the input');
});

test('the push step gives the workflow token to the login as GITHUB_TOKEN and no other value', () => {
  assert.deepEqual(steps()[pushIndex()].env, { GITHUB_TOKEN: '${{ github.token }}' });
});

test('the push step logs in by piping GITHUB_TOKEN to docker login with --password-stdin', () => {
  assert.match(stepRun(pushIndex()), /echo "\$GITHUB_TOKEN" \| docker login ghcr\.io .*--password-stdin/);
});

test('no step names a secret, so the workflow reads no repository secret', () => {
  for (const step of steps()) {
    assert.doesNotMatch(JSON.stringify(step), /secrets\./, `the step ${step.name} names a secret`);
  }
});

test('the push keeps its docker login config in /dev/shm and removes it when the step exits', (t) => {
  const runner = mkdtempSync(join(tmpdir(), 'package-seed-runner-'));
  t.after(() => rmSync(runner, { recursive: true, force: true }));
  const script = stepRun(pushIndex()).replaceAll('${{ github.run_id }}', '1');
  const dockerLog = join(runner, 'docker.log');
  const result = runWithFakes(t, script, { docker: fakeDocker }, {
    GITHUB_TOKEN: 'workflow-token',
    GITHUB_ACTOR: 'octocat',
    RUNNER_TEMP: runner,
    FAKE_DOCKER_LOG: dockerLog,
  });
  const configPath = readFileSync(dockerLog, 'utf8').match(/^login .* config=(\/\S+)$/m)?.[1];
  t.after(() => configPath && rmSync(configPath, { recursive: true, force: true }));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(configPath, 'docker login ran without a DOCKER_CONFIG directory');
  assert.match(configPath, /^\/dev\/shm\//, `the docker config ${configPath} is not in /dev/shm`);
  assert.equal(existsSync(configPath), false, `the docker config ${configPath} is still on disk after the step exits`);
});

test('no step signs, attests or makes build provenance', () => {
  assert.doesNotMatch(JSON.stringify(loadWorkflow()), /cosign|attest|sigstore|slsa|provenance=true|sbom=true|--sign/i);
});

test('the public check runs after the push', () => {
  assert.ok(pushIndex() < publicCheckIndex(), 'the public check runs before the push');
});

test('the public check sends no login and reads no token of the workflow', () => {
  const step = steps()[publicCheckIndex()];
  assert.equal(step.env, undefined);
  assert.doesNotMatch(step.run, /GITHUB_TOKEN|github\.token|-u |docker login/);
});

test('the public check fails when a request with no login can read the package', (t) => {
  const result = runPublicCheck(t, '200', '200');
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /public/);
});

test('the public check passes when a request with no login is refused the token', (t) => {
  const result = runPublicCheck(t, '401', '-');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the public check passes when a request with no login gets its tag list refused with 403', (t) => {
  const result = runPublicCheck(t, '200', '403');
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the public check fails on an unexpected status, so an unknown result does not pass', (t) => {
  const result = runPublicCheck(t, '500', '-');
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the public check never sends a login to the registry', (t) => {
  const result = runPublicCheck(t, '200', '403');
  assert.ok(!result.requests.includes('login sent'), 'the public check sent a login');
});
