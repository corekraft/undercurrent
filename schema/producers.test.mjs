import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// No producer of the snapshot exists in this repository yet. These tests
// fail as soon as one appears, so the schema test has to cover it first.
// The ingest route ticket must update this file when it adds the first
// producer.

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const scannedRoots = ['bff', 'frontend'];
const skippedDirectories = new Set(['node_modules', 'dist', 'build', 'out', 'bin', '.gradle', '.git']);
const sourceFile = /\.(kt|kts|ts|tsx|js|jsx|mjs|java)$/;

// A key that holds a value: `generatedAt: '...'`, `"observedAt": "..."`,
// or the Kotlin form `schemaVersion = 1`. A type annotation such as
// `generatedAt: string` does not count.
const buildsSnapshotBody = /["']?\b(schemaVersion|generatedAt|observedAt)\b["']?\s*(:(?!\s*(string|number|boolean)\b)|=(?!=))/;

// Files that hold a snapshot body in memory and never post it: test files that
// feed a reader, and the checker that reads the layout. Each one names a file
// that never posts the body. The second test below keeps the list honest.
const readerFixtures = new Set([
  'frontend/src/verdict.test.ts',
  'frontend/src/CardList.test.tsx',
  'frontend/src/snapshot-check.test.ts',
  'frontend/src/snapshot-check.ts',
  // Reads the layout and never posts it.
  'bff/src/main/kotlin/dev/kore/bff/cockpit/SnapshotRecordAppender.kt',
  // Builds the snapshot body from the latest view for a signed-in reader and never posts it.
  'bff/src/main/kotlin/dev/kore/bff/cockpit/SnapshotRoute.kt',
  // Posts an accepted fixture to the in-memory route and reads it back. It never posts it anywhere.
  'bff/src/test/kotlin/dev/kore/bff/cockpit/PlanStoreEndToEndTest.kt',
  // Writes a fixture section to the appender in a test database, and builds LatestRecord values for the read path.
  // It never goes through the ingest route. The regex matches the named observedAt argument of LatestRecord, not a snapshot body.
  'bff/src/test/kotlin/dev/kore/bff/cockpit/MandatesSectionTest.kt',
]);

function walk(directory, found) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (skippedDirectories.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(path, found);
    } else if (sourceFile.test(entry.name)) {
      found.push(relative(repoRoot, path).split(sep).join('/'));
    }
  }
}

function sourceFiles() {
  const found = [];
  for (const root of scannedRoots) walk(join(repoRoot, root), found);
  return found.sort();
}

function read(file) {
  return readFileSync(join(repoRoot, file), 'utf8');
}

test('no file under bff/ or frontend/ posts a snapshot to the ingest route yet', () => {
  const posters = sourceFiles().filter((file) => read(file).includes('/ingest'));
  assert.deepEqual(
    posters,
    [],
    `these files post a snapshot to the ingest route, so the schema test must cover them first: ${posters.join(', ')}`,
  );
});

test('no file under bff/ or frontend/ builds a snapshot body, except a reader fixture on the allowlist', () => {
  const builders = sourceFiles().filter((file) => !readerFixtures.has(file) && buildsSnapshotBody.test(read(file)));
  assert.deepEqual(
    builders,
    [],
    `these files build a snapshot body, so the schema test must cover them first: ${builders.join(', ')}`,
  );
});

test('the reader fixture allowlist names only files that exist and still build a snapshot body', () => {
  for (const file of readerFixtures) {
    assert.ok(existsSync(join(repoRoot, file)), `${file} does not exist; remove it from the allowlist`);
    assert.match(read(file), buildsSnapshotBody, `${file} no longer builds a snapshot body; remove it from the allowlist`);
  }
});
