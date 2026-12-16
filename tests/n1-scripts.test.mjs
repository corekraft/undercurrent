import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('..', import.meta.url));
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'n1 test',
  GIT_AUTHOR_EMAIL: 'n1@example.test',
  GIT_COMMITTER_NAME: 'n1 test',
  GIT_COMMITTER_EMAIL: 'n1@example.test',
};

// A stand-in for bff/gradlew. It logs its working folder, its arguments, the
// migrations it can see and the PostgreSQL variables Migrate reads, then exits
// with STUB_EXIT (0 when unset).
const GRADLE_STUB = [
  '#!/bin/sh',
  '{',
  '  echo "cwd=$(pwd)"',
  '  echo "args=$*"',
  '  echo "migrations=$(ls ../migrations 2>/dev/null | paste -sd, -)"',
  '  echo "PGHOST=${PGHOST-}"',
  '  echo "PGPORT=${PGPORT-}"',
  '  echo "PGDATABASE=${PGDATABASE-}"',
  '  echo "PGUSER=${PGUSER-}"',
  '  echo "PGPASSWORD=${PGPASSWORD-}"',
  '  echo "PGSSLMODE=${PGSSLMODE-}"',
  '  echo "JAVA_TOOL_OPTIONS=${JAVA_TOOL_OPTIONS-}"',
  '} >> "$STUB_LOG"',
  'exit "${STUB_EXIT:-0}"',
  '',
].join('\n');

const DB_TEST = [
  'package dev.kore.bff.migration',
  '',
  'class MigrationTest {',
  '  val database = PostgresForTests.emptyDatabase()',
  '}',
  '',
].join('\n');

const PLAIN_TEST = ['package dev.kore.bff.flags', '', 'class FlagManifestTest', ''].join('\n');

// A PostgreSQL URL built from its parts at run time. The scheme is a variable,
// and the user and password join as one segment, so no line of this file holds
// a whole URL with a password. Each part is used as given: an encoded user or
// password stays encoded. `host` carries the optional port, and `options`
// carries the database and any query, such as '/bff?sslmode=disable'.
const postgresScheme = 'postgres';

function postgresUrl({ user, password, host, options = '' }) {
  const userinfo = `${user}:${password}`;
  return `${postgresScheme}://${userinfo}@${host}${options}`;
}

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function writeRepositoryFile(root, path, text, mode = 0o644) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode });
  chmodSync(join(root, path), mode);
}

function copyScript(root, name) {
  writeRepositoryFile(root, `scripts/${name}`, readFileSync(join(repository, 'scripts', name)), 0o755);
}

// A folder with the bff build stub and the Migrate-side files, not a git repository.
function scaffoldApp(name) {
  const root = mkdtempSync(join(tmpdir(), 'n1-app-'));
  writeRepositoryFile(root, 'bff/gradlew', GRADLE_STUB, 0o755);
  writeRepositoryFile(root, 'migrations/V1__create_session_tables.sql', 'CREATE TABLE a (id int);\n');
  copyScript(root, name);
  return root;
}

// A git repository whose base commit holds an old suite and an old migration
// that the head deletes, and whose head adds one migration.
function appRepository() {
  const root = mkdtempSync(join(tmpdir(), 'n1-repo-'));
  git(root, 'init', '-q');
  writeRepositoryFile(root, 'bff/gradlew', GRADLE_STUB, 0o755);
  writeRepositoryFile(root, 'bff/src/test/kotlin/dev/kore/bff/migration/MigrationTest.kt', DB_TEST);
  writeRepositoryFile(root, 'bff/src/test/kotlin/dev/kore/bff/flags/FlagManifestTest.kt', PLAIN_TEST);
  writeRepositoryFile(root, 'migrations/V0__old_only.sql', 'CREATE TABLE old (id int);\n');
  writeRepositoryFile(root, 'migrations/V1__create_session_tables.sql', 'CREATE TABLE a (id int);\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  const base = git(root, 'rev-parse', 'HEAD');
  rmSync(join(root, 'migrations/V0__old_only.sql'));
  writeRepositoryFile(root, 'migrations/V2__create_events_table.sql', 'CREATE TABLE b (id int);\n');
  copyScript(root, 'previous-suite.sh');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'head');
  return { root, base };
}

function runScript(root, name, env) {
  const logDirectory = mkdtempSync(join(tmpdir(), 'n1-log-'));
  const log = join(logDirectory, 'stub.log');
  const result = spawnSync(join(root, 'scripts', name), [], {
    cwd: root,
    env: { PATH: process.env.PATH, STUB_LOG: log, ...env },
    encoding: 'utf8',
  });
  const stub = existsSync(log) ? readFileSync(log, 'utf8') : '';
  return { ...result, stub, field: (key) => fieldOf(stub, key) };
}

function fieldOf(stub, key) {
  const line = stub.split('\n').find((text) => text.startsWith(`${key}=`));
  return line === undefined ? undefined : line.slice(key.length + 1);
}

function images() {
  return JSON.parse(readFileSync(new URL('../images.json', import.meta.url), 'utf8'));
}

test('images.json names the two N-1 executables for the bff image that carries the plan', () => {
  const [, bff] = images();
  assert.deepEqual(bff.n1, {
    apply: 'scripts/apply-migrations.sh',
    previousSuite: 'scripts/previous-suite.sh',
  });
});

test('each N-1 executable images.json names is an executable file in the repository', () => {
  const [, bff] = images();
  for (const path of [bff.n1.apply, bff.n1.previousSuite]) {
    const file = join(repository, path);
    assert.ok(existsSync(file), `${path} does not exist`);
    assert.ok((statSync(file).mode & 0o111) !== 0, `${path} is not executable`);
  }
});

test('apply-migrations runs the bff migrate task on the PostgreSQL that DATABASE_URL names', () => {
  const root = scaffoldApp('apply-migrations.sh');
  const result = runScript(root, 'apply-migrations.sh', {
    DATABASE_URL: postgresUrl({
      user: 'app',
      password: 's3cret',
      host: 'db.scratch.test:6543',
      options: '/bff?sslmode=disable',
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.field('args'), '--no-daemon migrate');
  assert.equal(result.field('PGHOST'), 'db.scratch.test');
  assert.equal(result.field('PGPORT'), '6543');
  assert.equal(result.field('PGDATABASE'), 'bff');
  assert.equal(result.field('PGUSER'), 'app');
  assert.equal(result.field('PGPASSWORD'), 's3cret');
  assert.equal(result.field('PGSSLMODE'), 'disable');
});

test('apply-migrations decodes a percent-encoded user and password before Migrate reads them', () => {
  const root = scaffoldApp('apply-migrations.sh');
  const result = runScript(root, 'apply-migrations.sh', {
    DATABASE_URL: postgresUrl({
      user: 'ap%40p',
      password: 'p%40ss%2Fword',
      host: 'db.scratch.test',
      options: '/bff?sslmode=require',
    }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.field('PGUSER'), 'ap@p');
  assert.equal(result.field('PGPASSWORD'), 'p@ss/word');
  assert.equal(result.field('PGPORT'), '5432');
});

test('apply-migrations names DATABASE_URL and runs nothing when it is not set', () => {
  const root = scaffoldApp('apply-migrations.sh');
  const result = runScript(root, 'apply-migrations.sh', {});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /DATABASE_URL is not set/);
  assert.equal(result.stub, '');
});

test('apply-migrations refuses a DATABASE_URL with no sslmode and prints no part of it', () => {
  const root = scaffoldApp('apply-migrations.sh');
  const result = runScript(root, 'apply-migrations.sh', {
    DATABASE_URL: postgresUrl({
      user: 'app',
      password: 's3cret',
      host: 'db.scratch.test',
      options: '/bff',
    }),
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sslmode/);
  assert.doesNotMatch(result.stderr, /s3cret|db\.scratch\.test/);
  assert.equal(result.stub, '');
});

test('apply-migrations passes a failed migrate through as its own exit status', () => {
  const root = scaffoldApp('apply-migrations.sh');
  const result = runScript(root, 'apply-migrations.sh', {
    DATABASE_URL: postgresUrl({
      user: 'app',
      password: 's3cret',
      host: 'db.scratch.test',
      options: '/bff?sslmode=disable',
    }),
    STUB_EXIT: '3',
  });
  assert.equal(result.status, 3);
});

test('previous-suite names N1_BASE_COMMIT and runs nothing when it is not set', () => {
  const { root } = appRepository();
  const result = runScript(root, 'previous-suite.sh', {});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /N1_BASE_COMMIT is not set/);
  assert.equal(result.stub, '');
});

test("previous-suite runs the base's old suite on the head's migrations, not the base's", () => {
  const { root, base } = appRepository();
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.field('migrations'), 'V1__create_session_tables.sql,V2__create_events_table.sql');
});

test('previous-suite runs only the database test classes of the base', () => {
  const { root, base } = appRepository();
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.field('args'), '--no-daemon test --tests dev.kore.bff.migration.MigrationTest');
});

test('previous-suite excludes by name the one base test that counts the migrations, and no other', () => {
  const { root, base } = appRepository();
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.equal(result.status, 0, result.stderr);
  const option = result.field('JAVA_TOOL_OPTIONS');
  const prefix = '-Dkotest.filter.tests=';
  assert.ok(option.startsWith(prefix), `JAVA_TOOL_OPTIONS is ${option}`);
  const filter = new RegExp(option.slice(prefix.length));
  const counting = "MigrationTest > the migrate command on PostgreSQL > It: records its history in schema_migrations and not in Flyway's default table";
  assert.equal(filter.test(counting), false, 'the counting test is not excluded');
  assert.equal(filter.test('creates both session tables on an empty database'), true, 'a sibling test is excluded');
});

test('previous-suite needs no DATABASE_URL, because the base starts its own PostgreSQL', () => {
  const { root, base } = appRepository();
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.field('PGHOST'), '');
});

test('previous-suite leaves the head checkout and its migrations as they were', () => {
  const { root, base } = appRepository();
  const before = readFileSync(join(root, 'migrations/V2__create_events_table.sql'), 'utf8');
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git(root, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(root, 'migrations/V2__create_events_table.sql'), 'utf8'), before);
});

test('previous-suite removes the temporary folder it made', () => {
  const { root, base } = appRepository();
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.equal(result.status, 0, result.stderr);
  const suiteFolder = dirname(result.field('cwd'));
  assert.notEqual(suiteFolder, root);
  assert.equal(existsSync(suiteFolder), false);
});

test('previous-suite fails when the base has no database test to run', () => {
  const { root } = appRepository();
  rmSync(join(root, 'bff/src/test/kotlin/dev/kore/bff/migration/MigrationTest.kt'));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base with no database test');
  const base = git(root, 'rev-parse', 'HEAD');
  const result = runScript(root, 'previous-suite.sh', { N1_BASE_COMMIT: base });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no database test/);
});
