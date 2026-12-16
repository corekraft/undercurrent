import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const agentsPath = new URL('../AGENTS.md', import.meta.url);
const templatePath = new URL('../.github/pull_request_template.md', import.meta.url);
const readmePath = new URL('../README.md', import.meta.url);

const safetyPatterns = [
  'no-behaviour-change',
  'feature-flagged',
  'dark-launched',
  'branch-by-abstraction',
  'expand-contract',
  'none',
];

const agentsRules = [
  ['the app reaches the platform only through public contracts', 'public contracts'],
  ['one pull request changes one repository', 'One pull request changes one repository'],
  ['a failing test is written first', 'failing test first'],
  ['migrations are expand-contract only', 'expand-contract'],
  ['every event carries a sequence number', 'sequence number'],
  ['no secret sits in the repository', 'No secret'],
  ['every dependency, tool and image is pinned to an exact version', 'exact version'],
  ['commit subjects follow Conventional Commits', 'Conventional Commits'],
  ['a missing platform capability is filed as a Capability request', 'Capability request'],
  ['a no-behaviour-change change to a source file names its Identity-test trailer', 'Identity-test'],
];

const koreOnlyNames = [
  'docs/index.md',
  'harness',
  'kore local',
  'kore/evidence',
  'ADR',
  'mise run',
  '.claude/',
  'herdr',
];

function read(path) {
  return readFileSync(path, 'utf8');
}

test('the pull request template holds the Safety pattern, Idea and Refs lines', () => {
  const lines = read(templatePath).split('\n');
  assert.ok(lines.some((line) => line.startsWith('Safety pattern:')), 'no Safety pattern line');
  assert.ok(lines.some((line) => line.startsWith('Idea:')), 'no Idea line');
  assert.ok(lines.some((line) => line.startsWith('Refs corekraft/kore#')), 'no Refs corekraft/kore# line');
});

test('the pull request template has an Evidence section for the checks the writer ran', () => {
  const lines = read(templatePath).split('\n');
  assert.ok(lines.some((line) => /^#{1,6} Evidence\s*$/.test(line)), 'no Evidence heading');
});

test('the pull request template names the six safety patterns inside a comment', () => {
  const comments = (read(templatePath).match(/<!--[\s\S]*?-->/g) ?? []).join('\n');
  for (const pattern of safetyPatterns) {
    assert.ok(comments.includes(pattern), `no comment names ${pattern}`);
  }
});

test('the pull request template holds exactly one Safety pattern line', () => {
  const lines = read(templatePath).split('\n');
  assert.equal(lines.filter((line) => line.startsWith('Safety pattern:')).length, 1);
});

test('the Safety pattern line is the last line of the pull request template', () => {
  const lines = read(templatePath).trimEnd().split('\n');
  assert.ok(lines.at(-1).startsWith('Safety pattern:'), `last line is "${lines.at(-1)}"`);
});

for (const [rule, keyword] of agentsRules) {
  test(`AGENTS.md states the rule that ${rule}`, () => {
    assert.ok(read(agentsPath).includes(keyword), `AGENTS.md does not contain "${keyword}"`);
  });
}

test('the README says the BFF follows the Kotlin BFF template of kore and names the template path', () => {
  const readme = read(readmePath);
  assert.ok(readme.includes('templates/kotlin-bff'), 'README does not name templates/kotlin-bff');
  assert.match(readme, /BFF[^\n]*follows[^\n]*template[^\n]*kore|kore[^\n]*template[^\n]*BFF/i);
});

test('AGENTS.md records the sign-in session exception to the no-memory-state rule, with its end condition', () => {
  const agents = read(agentsPath);
  assert.match(agents, /^## Exceptions$/m, 'AGENTS.md has no Exceptions section');
  const exceptions = agents.slice(agents.indexOf('## Exceptions'));
  assert.ok(exceptions.includes('Sign-in sessions are an exception to "State is never held in memory across replicas"'));
  assert.ok(exceptions.includes('GOLDEN_PATH_BFF_SHARED_SESSION'), 'the exception does not name the flag');
  assert.ok(exceptions.includes('It ends when the platform turns the flag on'), 'the exception has no end condition');
  assert.ok(exceptions.includes('The next BFF release then removes the in-memory path'), 'the exception names no removal');
});

test('AGENTS.md names no kore-only file, tool or term', () => {
  const agents = read(agentsPath);
  for (const name of koreOnlyNames) {
    assert.ok(!agents.includes(name), `AGENTS.md names ${name}`);
  }
});
