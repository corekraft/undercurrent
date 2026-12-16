import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { identitySourceOn, squashMessage } from '../scripts/check-pr-pattern.mjs';

const scriptPath = fileURLToPath(new URL('../scripts/check-pr-pattern.mjs', import.meta.url));
const koreDir = process.env.KORE_DIR;

// The integration tests run the kore eval at the pinned platform commit, which check.sh builds
// into KORE_DIR. Locally they skip without KORE_DIR. In CI they always run, so a missing KORE_DIR fails them.
const integration = koreDir === undefined && process.env.CI !== 'true'
  ? { skip: 'set KORE_DIR to a kore checkout at the pinned commit to run the rule' }
  : {};

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'test author',
  GIT_AUTHOR_EMAIL: 'test-author@localhost',
  GIT_COMMITTER_NAME: 'test author',
  GIT_COMMITTER_EMAIL: 'test-author@localhost',
};

function git(cwd, args, input) {
  const result = spawnSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', input });
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function writeFiles(dir, files) {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
}

function commit(dir, files, message) {
  writeFiles(dir, files);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-F', '-'], message);
  return git(dir, ['rev-parse', 'HEAD']);
}

// A small application repository: a flags manifest, a version, a source file and a test file.
// The base commit is the target of the pull request; each test adds its own commits on top.
function appRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pr-pattern-app-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ['-c', 'init.defaultBranch=main', 'init', '-q']);
  const base = commit(dir, {
    'flags.yaml': '{"service": "undercurrent", "flags": []}\n',
    VERSION: '0.1.0\n',
    'src/app.js': 'export const greeting = "hello";\n',
    'tests/app.test.mjs': 'export const placeholder = true;\n',
    'tests/other.test.mjs': 'export const placeholder = true;\n',
  }, 'chore: start the application\n');
  return { dir, base };
}

function runCheck(dir, { base, head, title = 'fix: change the greeting' }) {
  return spawnSync(process.execPath, [scriptPath], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      KORE_DIR: koreDir ?? '',
      PR_BASE_SHA: base,
      PR_HEAD_SHA: head,
      PR_TITLE: title,
    },
  });
}

test('the squash message keeps the title and the body of every commit, in order', () => {
  const message = squashMessage({
    title: 'fix: change the greeting',
    bodies: [
      'first commit\n\nSafety-pattern: no-behaviour-change\nIdentity-test: tests/app.test.mjs\n',
      'second commit\n\nSafety-pattern: no-behaviour-change\n',
    ],
  });
  assert.equal(
    message,
    'fix: change the greeting\n\n' +
      'first commit\n\nSafety-pattern: no-behaviour-change\nIdentity-test: tests/app.test.mjs\n\n' +
      'second commit\n\nSafety-pattern: no-behaviour-change\n',
  );
});

test('the identity-source flag is read as the overlay of the sign job reads it', () => {
  assert.equal(identitySourceOn('{"features": {"app-eval-identity-source": true}}'), true);
  assert.equal(identitySourceOn('{"features": {"app-eval-identity-source": false}}'), false);
});

test('a missing identity-source flag refuses the check and names the key', () => {
  assert.throws(
    () => identitySourceOn('{"features": {}}'),
    /app-eval-identity-source/,
  );
});

test('a no-behaviour-change pull request to a source file without an Identity-test trailer fails the pull request check', integration, (t) => {
  const { dir, base } = appRepo(t);
  const head = commit(dir, { 'src/app.js': 'export const greeting = "hi";\n' },
    'fix: change the greeting\n\nSafety-pattern: no-behaviour-change\n');
  const result = runCheck(dir, { base, head });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /Identity-test/);
});

test('the same pull request with an Identity-test trailer naming a test it changes passes the pull request check', integration, (t) => {
  const { dir, base } = appRepo(t);
  const head = commit(dir, {
    'src/app.js': 'export const greeting = "hi";\n',
    'tests/app.test.mjs': 'export const placeholder = false;\n',
  }, 'fix: change the greeting\n\nSafety-pattern: no-behaviour-change\nIdentity-test: tests/app.test.mjs\n');
  const result = runCheck(dir, { base, head });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('an Identity-test trailer in an earlier commit of the pull request counts, as the squash counts it', integration, (t) => {
  const { dir, base } = appRepo(t);
  commit(dir, { 'tests/app.test.mjs': 'export const placeholder = false;\n' },
    'test: pin the greeting\n\nSafety-pattern: no-behaviour-change\nIdentity-test: tests/app.test.mjs\n');
  const head = commit(dir, { 'src/app.js': 'export const greeting = "hi";\n' },
    'fix: change the greeting\n\nSafety-pattern: no-behaviour-change\n');
  const result = runCheck(dir, { base, head });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('an Identity-test trailer that names a test the pull request does not change fails the pull request check', integration, (t) => {
  const { dir, base } = appRepo(t);
  const head = commit(dir, { 'src/app.js': 'export const greeting = "hi";\n' },
    'fix: change the greeting\n\nSafety-pattern: no-behaviour-change\nIdentity-test: tests/other.test.mjs\n');
  const result = runCheck(dir, { base, head });
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, /tests\/other\.test\.mjs/);
});

test('a no-behaviour-change pull request that changes only a test passes without an Identity-test trailer', integration, (t) => {
  const { dir, base } = appRepo(t);
  const head = commit(dir, { 'tests/app.test.mjs': 'export const placeholder = false;\n' },
    'test: pin the greeting\n\nSafety-pattern: no-behaviour-change\n');
  const result = runCheck(dir, { base, head });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('a pull request whose base is not a commit of the repository fails the check', integration, (t) => {
  const { dir } = appRepo(t);
  const head = git(dir, ['rev-parse', 'HEAD']);
  const result = runCheck(dir, { base: '0'.repeat(40), head });
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('the check removes its scratch worktree and leaves the application repository unchanged', integration, (t) => {
  const { dir, base } = appRepo(t);
  const head = commit(dir, { 'tests/app.test.mjs': 'export const placeholder = false;\n' },
    'test: pin the greeting\n\nSafety-pattern: no-behaviour-change\n');
  const before = git(dir, ['rev-parse', 'HEAD']);
  runCheck(dir, { base, head });
  assert.equal(git(dir, ['rev-parse', 'HEAD']), before);
  assert.equal(git(dir, ['worktree', 'list', '--porcelain']).split('\n').filter((line) => line.startsWith('worktree ')).length, 1);
});
