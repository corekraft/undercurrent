import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpinnedUses } from './check-workflow-pins.mjs';

const scriptPath = fileURLToPath(new URL('./check-workflow-pins.mjs', import.meta.url));
const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';

function fixtureDir(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'pin-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

function runEntry(dir) {
  return spawnSync(process.execPath, [scriptPath, dir], { encoding: 'utf8' });
}

describe('check-workflow-pins', () => {
  test('a uses line that names a tag fails the pin check', () => {
    assert.equal(unpinnedUses('      uses: actions/checkout@v4\n').length, 1);
  });

  test('a uses line that names a branch fails the pin check', () => {
    assert.equal(unpinnedUses('      uses: actions/checkout@main\n').length, 1);
  });

  test('a uses line that ends in a 40-character commit SHA passes the pin check', () => {
    assert.deepEqual(unpinnedUses(`      uses: actions/checkout@${sha}\n`), []);
  });

  test('a uses line that ends in a 39-character commit SHA fails the pin check', () => {
    assert.equal(unpinnedUses(`      uses: actions/checkout@${sha.slice(1)}\n`).length, 1);
  });

  test('a uses line that starts with ./ passes the pin check as a local action', () => {
    assert.deepEqual(unpinnedUses('      uses: ./.github/actions/local\n'), []);
  });

  test('a JSON uses line that ends in a 40-character commit SHA passes the pin check', () => {
    assert.deepEqual(unpinnedUses(`  "uses": "actions/checkout@${sha}",\n`), []);
  });

  test('a JSON uses line that names a tag fails the pin check', () => {
    assert.equal(unpinnedUses('  "uses": "actions/checkout@v4",\n').length, 1);
  });

  test('the pin check reports the line number and text of each failing uses line', () => {
    const text = `name: ci\non: push\nuses: actions/checkout@v4\nuses: actions/setup-node@${sha}\n`;
    assert.deepEqual(unpinnedUses(text), [{ line: 3, text: 'uses: actions/checkout@v4' }]);
  });

  test('the entry point exits 1 and names the file and line of a failing uses line', (t) => {
    const dir = fixtureDir(t, { 'ci.yml': `name: ci\nuses: actions/checkout@v4\n` });
    const result = runEntry(dir);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /ci\.yml:2:/);
  });

  test('the entry point exits 0 when every uses line in every workflow file passes', (t) => {
    const dir = fixtureDir(t, {
      'ci.yml': `uses: actions/checkout@${sha}\n`,
      'local.yaml': `uses: ./.github/actions/local\n`,
    });
    const result = runEntry(dir);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  test('the pin check imports only Node standard library modules', () => {
    const imports = readFileSync(scriptPath, 'utf8')
      .split('\n')
      .filter((line) => /^\s*import\b/.test(line) || /\bfrom\s+['"]/.test(line));
    for (const line of imports) {
      assert.match(line, /['"]node:[a-z/]+['"]/, `non-builtin import: ${line}`);
    }
  });
});
