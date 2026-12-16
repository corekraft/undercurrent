import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dockerfilePath = new URL('../frontend/Dockerfile', import.meta.url);
const publicCopy = /^COPY public\/? (\.\/)?public\/?$/;

function buildStageLines() {
  const [build] = readFileSync(dockerfilePath, 'utf8').split(/^(?=FROM\s)/m);
  return build.split('\n').map((line) => line.trim());
}

test('the build stage copies public/ into the build, so a file there is served at its path', () => {
  assert.ok(
    buildStageLines().some((line) => publicCopy.test(line)),
    'the build stage has no COPY of public/ into /app',
  );
});

test('the build stage copies public/ before it runs the build, so Vite writes the file into dist/', () => {
  const lines = buildStageLines();
  const copyAt = lines.findIndex((line) => publicCopy.test(line));
  const buildAt = lines.indexOf('RUN npm run build');
  assert.notEqual(buildAt, -1, 'the build stage has no RUN npm run build');
  assert.ok(copyAt !== -1 && copyAt < buildAt, 'public/ is not copied before RUN npm run build');
});
