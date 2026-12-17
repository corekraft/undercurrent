import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const versionPath = new URL('../VERSION', import.meta.url);
const imagesPath = new URL('../images.json', import.meta.url);
const flagsPath = new URL('../flags.yaml', import.meta.url);
const migrationsPath = new URL('../migrations', import.meta.url);

function read(path) {
  return readFileSync(path, 'utf8');
}

function images() {
  return JSON.parse(read(imagesPath));
}

function repositoryPath(relative) {
  return new URL(`../${relative}`, import.meta.url);
}

test('VERSION holds one line, the semver 0.1.0', () => {
  const text = read(versionPath);
  assert.equal(text.trim(), '0.1.0');
  assert.equal(text.trimEnd().split('\n').length, 1, 'VERSION holds more than one line');
});

test('images.json lists the frontend and bff images, in that order', () => {
  assert.deepEqual(
    images().map((image) => image.name),
    ['frontend', 'bff'],
  );
});

test('the frontend image is a Dockerfile image that carries no plan', () => {
  const [frontend] = images();
  assert.deepEqual(frontend, {
    name: 'frontend',
    context: 'frontend',
    dockerfile: 'frontend/Dockerfile',
    carriesPlan: false,
    visibility: 'public',
  });
});

test('the bff image is a Jib image that carries the plan and names its N-1 executables', () => {
  const [, bff] = images();
  assert.deepEqual(bff, {
    name: 'bff',
    context: 'bff',
    builder: 'jib',
    carriesPlan: true,
    visibility: 'public',
    n1: {
      apply: 'scripts/apply-migrations.sh',
      previousSuite: 'scripts/previous-suite.sh',
    },
  });
});

test('the frontend and bff images declare visibility public, so a node pulls them with no credential', () => {
  assert.deepEqual(
    images().map((image) => [image.name, image.visibility]),
    [
      ['frontend', 'public'],
      ['bff', 'public'],
    ],
  );
});

test('only the bff image carries the plan, because the app has migrations', () => {
  assert.ok(existsSync(migrationsPath), 'the app has no migrations directory');
  assert.deepEqual(
    images().filter((image) => image.carriesPlan).map((image) => image.name),
    ['bff'],
  );
});

test('every path that images.json names exists in the repository', () => {
  for (const image of images()) {
    assert.ok(existsSync(repositoryPath(image.context)), `${image.name} context ${image.context} does not exist`);
    if (image.builder === 'jib') {
      for (const file of ['gradlew', 'build.gradle.kts']) {
        const path = `${image.context}/${file}`;
        assert.ok(existsSync(repositoryPath(path)), `${image.name} has no ${path}`);
      }
    } else {
      assert.ok(existsSync(repositoryPath(image.dockerfile)), `${image.name} has no ${image.dockerfile}`);
    }
  }
});

test('flags.yaml names the undercurrent service and declares the cockpit screen, ingest, availability, heartbeat, records, snapshot and activation source flags in the shape the platform manifest reads', () => {
  const manifest = JSON.parse(read(flagsPath));
  assert.equal(manifest.service, 'undercurrent');
  assert.deepEqual(
    manifest.flags.map((flag) => flag.name),
    ['undercurrent.cockpit-screen', 'undercurrent.cockpit-ingest', 'undercurrent.cockpit-availability', 'undercurrent.cockpit-heartbeat', 'undercurrent.cockpit-records', 'undercurrent.cockpit-snapshot', 'undercurrent.cockpit-activation-source'],
  );
  for (const flag of manifest.flags) {
    assert.deepEqual(Object.keys(flag).sort(), ['default', 'expiry', 'name', 'owner', 'rollout', 'safetyPattern']);
    assert.equal(flag.default, false, `${flag.name} ships off`);
    assert.equal(flag.safetyPattern, 'feature-flagged');
    assert.match(flag.expiry, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(Object.keys(flag.rollout).sort(), ['criteria', 'kind', 'soakHours']);
    assert.ok(['flag', 'canary', 'dark-launch'].includes(flag.rollout.kind));
    assert.ok(Array.isArray(flag.rollout.criteria) && flag.rollout.criteria.length > 0);
    assert.ok(Number.isInteger(flag.rollout.soakHours) && flag.rollout.soakHours >= 1);
  }
});
