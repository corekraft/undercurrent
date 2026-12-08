import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const undercurrentSource = 'https://github.com/corekraft/undercurrent';
const dockerfilePath = new URL('../frontend/Dockerfile', import.meta.url);
const buildPath = new URL('../bff/build.gradle.kts', import.meta.url);

function read(path) {
  return readFileSync(path, 'utf8');
}

function dockerfileSourceLabels(text) {
  return [...text.matchAll(/org\.opencontainers\.image\.source="([^"]*)"/g)].map((match) => match[1]);
}

function jibSourceLabels(text) {
  return [...text.matchAll(/"org\.opencontainers\.image\.source" to "([^"]*)"/g)].map((match) => match[1]);
}

test('the frontend image names the whole undercurrent repository URL in its source label', () => {
  assert.deepEqual(dockerfileSourceLabels(read(dockerfilePath)), [undercurrentSource]);
});

test('the BFF image names the whole undercurrent repository URL in its jib source label', () => {
  assert.deepEqual(jibSourceLabels(read(buildPath)), [undercurrentSource]);
});
