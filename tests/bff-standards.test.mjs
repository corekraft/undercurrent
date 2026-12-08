import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const bffDir = resolve(process.cwd(), process.env.BFF_DIR || 'bff');
const appDir = dirname(bffDir);
const buildPath = join(bffDir, 'build.gradle.kts');
const mainDir = join(bffDir, 'src', 'main');
const testDir = join(bffDir, 'src', 'test');
const checkPath = join(appDir, 'scripts', 'check.sh');

const versions = {
  spotless: '8.12.0',
  detekt: '2.0.0-alpha.7',
  ktfmt: '0.64',
  ktlint: '1.8.0',
  kotest: '6.2.7',
  flyway: '12.4.0',
  testcontainers: '2.0.5',
  squawk: '2.75.0',
  mockk: '1.14.13',
};

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

function kotlinFiles(dir) {
  return files(dir).filter((path) => /\.kts?$/.test(path));
}

function read(path) {
  return readFileSync(path, 'utf8');
}

function buildText() {
  return read(buildPath);
}

test('the BFF build applies Spotless at the pinned version', () => {
  assert.ok(
    buildText().includes(`id("com.diffplug.spotless") version "${versions.spotless}"`),
    `Spotless is not applied at ${versions.spotless}`,
  );
});

test('Spotless checks Kotlin with ktlint and formats it with ktfmt at the pinned versions, ktfmt last so it controls the format', () => {
  const build = buildText();
  const ktlint = `ktlint("${versions.ktlint}")`;
  const ktfmt = `ktfmt("${versions.ktfmt}")`;
  assert.ok(build.includes(ktlint), `ktlint is not declared as ${ktlint}`);
  assert.ok(build.includes(ktfmt), `ktfmt is not declared as ${ktfmt}`);
  assert.ok(build.indexOf(ktfmt) > build.indexOf(ktlint), 'ktfmt must come after ktlint so its format wins');
});

test('scripts/check.sh runs the Gradle check task', () => {
  assert.match(read(checkPath), /gradlew --no-daemon check\b/);
});

test('no lint baseline exists and no finding is suppressed, ignored or switched off', () => {
  assert.deepEqual(files(bffDir).filter((path) => /baseline/i.test(basename(path))), []);
  const build = buildText();
  assert.doesNotMatch(build, /baseline/i, 'the build file names a baseline');
  assert.doesNotMatch(build, /ignoreFailures/, 'the build file ignores lint failures');
  for (const path of [buildPath, ...kotlinFiles(mainDir), ...kotlinFiles(testDir)]) {
    const text = read(path);
    assert.doesNotMatch(text, /spotless:off|detekt-disable|ktlint-disable/, `${path} switches a linter off`);
    assert.doesNotMatch(text, /@Suppress\([^)]*(detekt|ktlint|spotless)/i, `${path} suppresses a finding`);
  }
});

test('no new plugin or dependency in the build file uses a dynamic version or a range', () => {
  const build = buildText();
  assert.doesNotMatch(build, /version\s*"[^"]*\+"/, 'a plugin version ends in +');
  assert.doesNotMatch(build, /:[^"\s:]*\+"/, 'a dependency version ends in +');
  assert.doesNotMatch(build, /latest\.(release|integration)/, 'a dependency uses a latest version');
  assert.doesNotMatch(build, /\[\d[^\]]*\]/, 'a dependency uses a version range');
});

test('the BFF build declares MockK at the pinned version as a test dependency', () => {
  assert.ok(
    buildText().includes(`testImplementation("io.mockk:mockk:${versions.mockk}")`),
    `MockK is not declared as a test dependency at ${versions.mockk}`,
  );
});

test('no BFF test imports Mockito, because MockK is the mocking library', () => {
  for (const path of kotlinFiles(testDir)) {
    assert.doesNotMatch(read(path), /org\.mockito/, `${path} still imports Mockito`);
  }
});

const junitUsage = /org\.junit\.|@(Test|BeforeAll|AfterAll|BeforeEach|AfterEach|TestInstance|EnabledIfEnvironmentVariable)\b/;

test('no BFF test uses JUnit, its assertions or its annotations', () => {
  for (const path of kotlinFiles(testDir)) {
    assert.doesNotMatch(read(path), junitUsage, `${path} still uses JUnit`);
  }
});

test('each BFF test file is a Kotest spec and the build file declares Kotest at the pinned version', () => {
  const build = buildText();
  assert.ok(build.includes(`testImplementation("io.kotest:kotest-runner-junit5:${versions.kotest}")`));
  assert.ok(build.includes(`testImplementation("io.kotest:kotest-assertions-core:${versions.kotest}")`));
  for (const path of kotlinFiles(testDir).filter((path) => /Test\.kt$/.test(path))) {
    assert.match(read(path), /import io\.kotest\./, `${path} does not use Kotest`);
  }
});

const hikariSettingNames = [
  'maximum-pool-size',
  'minimum-idle',
  'connection-timeout',
  'validation-timeout',
  'idle-timeout',
  'max-lifetime',
  'keepalive-time',
];

function hikariBlock() {
  const lines = read(join(mainDir, 'resources', 'application.yaml')).split('\n');
  const spring = lines.indexOf('spring:');
  const datasource = lines.indexOf('  datasource:', spring);
  const hikari = lines.indexOf('    hikari:', datasource);
  const values = {};
  if (spring < 0 || datasource < 0 || hikari < 0) return values;
  for (const line of lines.slice(hikari + 1)) {
    if (line.trim() === '') continue;
    if (!line.startsWith('      ')) break;
    const [key, value] = line.trim().split(/:\s*/);
    values[key] = value;
  }
  return values;
}

test('application.yaml sets the session-store pool size, minimum idle and times under spring.datasource.hikari', () => {
  const values = hikariBlock();
  for (const name of hikariSettingNames) {
    assert.match(values[name] ?? '', /^\d+$/, `spring.datasource.hikari.${name} is missing or not a whole number of milliseconds`);
  }
});

test('the session-store data source reads its pool settings from spring.datasource.hikari, not from code', () => {
  const bindings = kotlinFiles(mainDir).filter((path) =>
    /ConfigurationProperties\(\s*(prefix\s*=\s*)?"spring\.datasource\.hikari"/.test(read(path)),
  );
  assert.equal(bindings.length, 1, 'no class binds spring.datasource.hikari');
  for (const path of kotlinFiles(mainDir)) {
    for (const setter of ['maximumPoolSize', 'minimumIdle', 'connectionTimeout', 'validationTimeout', 'idleTimeout', 'maxLifetime', 'keepaliveTime']) {
      assert.doesNotMatch(read(path), new RegExp(`\\b${setter}\\s*=\\s*\\d`), `${path} sets ${setter} in code`);
    }
  }
});

test('detekt is pinned to 2.0.0-alpha.7 under the dev.detekt plugin id, and the check task runs its main and test tasks', () => {
  const build = buildText();
  assert.ok(build.includes(`id("dev.detekt") version "${versions.detekt}"`), `detekt is not pinned to ${versions.detekt}`);
  assert.doesNotMatch(build, /io\.gitlab\.arturbosch\.detekt/, 'the detekt 1.x plugin is still applied');
  assert.match(build, /buildUponDefaultConfig = true/);
  assert.match(build, /tasks\.named\("check"\) \{ dependsOn\("detektMain", "detektTest"\) \}/);
});

test('no detekt finding is ignored, and no baseline or second JDK toolchain is used', () => {
  const build = buildText();
  assert.doesNotMatch(build, /toolchain|languageVersion/, 'the build uses a JDK toolchain');
  assert.doesNotMatch(build, /ignoreFailures|isIgnoreFailures/);
  assert.doesNotMatch(build, /baseline/i);
});

test('scripts/check.sh and scripts/full.sh both run the Gradle check task, so detekt runs in CI', () => {
  for (const script of ['check.sh', 'full.sh']) {
    assert.match(read(join(appDir, 'scripts', script)), /gradlew --no-daemon check\b/, `${script} does not run check`);
  }
});

test('the README records the detekt alpha pin and the condition to move to a stable release', () => {
  const readme = read(join(appDir, 'README.md'));
  assert.ok(readme.includes(`detekt ${versions.detekt}`), 'README does not record the detekt alpha pin');
  assert.match(readme, /2\.0\.0 or later with no pre-release suffix/);
});

test('the README says the BFF keeps no access or refresh token after sign-in', () => {
  assert.match(read(join(appDir, 'README.md')), /The BFF keeps no access or refresh token after sign-in\./);
});

const migrationsDir = join(appDir, 'migrations');

function migrationFiles() {
  if (!existsSync(migrationsDir)) return [];
  return readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
}

function migrationText() {
  return migrationFiles().map((name) => read(join(migrationsDir, name))).join('\n');
}

test('Flyway and the migrate command are pinned, Flyway is not a Spring Boot module, and the app never migrates at start', () => {
  const build = buildText();
  assert.ok(build.includes(`implementation("org.flywaydb:flyway-core:${versions.flyway}")`), 'flyway-core is not pinned');
  assert.ok(
    build.includes(`implementation("org.flywaydb:flyway-database-postgresql:${versions.flyway}")`),
    'flyway-database-postgresql is not pinned',
  );
  assert.doesNotMatch(build, /spring-boot-starter-flyway|spring-boot-flyway/, 'the Spring Boot Flyway module is in the build');
  assert.ok(build.includes('"dev.kore.bff.migration.MigrateKt"'), 'the migrate task does not run MigrateKt');
  assert.match(build, /register<JavaExec>\("migrate"\)/, 'no migrate Gradle task');
});

test('the migrations are read from the repository migrations folder as classpath db/migration', () => {
  assert.match(buildText(), /from\("\.\.\/migrations"\)\s*\{\s*into\("db\/migration"\)/);
});

test('the migration files are named V<n>__<name>.sql and count up from 1 without a gap', () => {
  const names = migrationFiles();
  assert.ok(names.length >= 2, `found ${names.length} migration files in ${migrationsDir}`);
  names.forEach((name, index) => {
    assert.match(name, /^V\d+__[a-z0-9_]+\.sql$/, `${name} is not named V<n>__<name>.sql`);
    assert.equal(name.match(/^V(\d+)__/)[1], String(index + 1), `${name} is not number ${index + 1}`);
  });
});

test('the migrations create every table, column and index of the Spring Session PostgreSQL schema they copy', () => {
  const sql = migrationText();
  for (const name of ['SPRING_SESSION', 'SPRING_SESSION_ATTRIBUTES', 'SPRING_SESSION_IX1', 'SPRING_SESSION_IX2', 'SPRING_SESSION_IX3']) {
    assert.ok(sql.includes(name), `no migration defines ${name}`);
  }
});

test('the second migration creates its indexes concurrently', () => {
  const second = migrationFiles()[1];
  const sql = read(join(migrationsDir, second));
  assert.match(sql, /CREATE INDEX CONCURRENTLY IF NOT EXISTS/);
});

test('no migration file carries a comment', () => {
  for (const name of migrationFiles()) {
    assert.doesNotMatch(read(join(migrationsDir, name)), /--|\/\*/, `${name} has a comment`);
  }
});

test('the migrate command sets the timeouts, allows no mixed migration and takes no transactional lock', () => {
  const migrate = read(join(mainDir, 'kotlin', 'dev', 'kore', 'bff', 'migration', 'Migrate.kt'));
  assert.ok(migrate.includes(`.initSql("SET lock_timeout = '5s'; SET statement_timeout = '60s'")`), 'no initSql timeouts');
  assert.doesNotMatch(migrate, /flyway\.mixed|\.mixed\(/, 'mixed migrations are allowed');
  assert.match(migrate, /"flyway\.postgresql\.transactional\.lock" to "false"/);
});

test('the Kotlin code holds no table DDL, and SessionSchema is gone', () => {
  assert.equal(existsSync(join(mainDir, 'kotlin', 'dev', 'kore', 'bff', 'session', 'SessionSchema.kt')), false);
  for (const path of kotlinFiles(mainDir)) {
    assert.doesNotMatch(read(path), /CREATE\s+(TABLE|(UNIQUE\s+)?INDEX)\b/i, `${path} still holds table DDL`);
  }
});

test('scripts/check.sh and scripts/full.sh lint each migration with squawk at the pinned version', () => {
  for (const script of ['check.sh', 'full.sh']) {
    const text = read(join(appDir, 'scripts', script));
    assert.ok(text.includes(`squawk-cli@${versions.squawk}`), `${script} does not pin squawk to ${versions.squawk}`);
    assert.match(text, /migrations\/\*\.sql/, `${script} does not lint each migration`);
  }
});

test('squawk skips the timeout rule for each migration and the column type rules for the first one only', () => {
  const columnTypes = 'ban-char-field,prefer-bigint-over-int,prefer-text-field';
  for (const script of ['check.sh', 'full.sh']) {
    const text = read(join(appDir, 'scripts', script));
    const excluded = [...text.matchAll(/squawk-cli@\S+(?: --exclude (\S+))? "\$migration"/g)].map((match) => match[1]);
    assert.deepEqual(excluded, [`require-timeout-settings,${columnTypes}`, 'require-timeout-settings'], script);
    assert.match(text, new RegExp(`migrations/V1__create_session_tables\\.sql\\)\\s+npx \\S+ \\S+ --exclude require-timeout-settings,${columnTypes} `), script);
  }
});

test('Testcontainers is pinned, the BFF tests run PostgreSQL 17 by digest, and H2 is gone', () => {
  const build = buildText();
  assert.ok(build.includes(`testImplementation("org.testcontainers:testcontainers-postgresql:${versions.testcontainers}")`));
  assert.doesNotMatch(build, /h2database/, 'the build still declares H2');
  const support = read(join(testDir, 'kotlin', 'dev', 'kore', 'bff', 'PostgresForTests.kt'));
  assert.ok(
    support.includes('ghcr.io/cloudnative-pg/postgresql:17.4@sha256:3c0ba08ea353c9705a755c113e4ae395be76553e0ed68076e5410cb09b9d17d9'),
    'the tests do not use the pinned PostgreSQL 17 image',
  );
  for (const path of kotlinFiles(testDir)) {
    assert.doesNotMatch(read(path), /import org\.h2|jdbc:h2/, `${path} still uses H2`);
  }
});

const otherSpecStyles =/\b(FunSpec|StringSpec|WordSpec|BehaviorSpec|FreeSpec|ShouldSpec|ExpectSpec|FeatureSpec|AnnotationSpec|FunSpec)\b/;

test('only the event listener calls prepareStatement or createStatement, because every app query runs through JDBI', () => {
  for (const path of kotlinFiles(mainDir).filter((path) => !/EventListener\.kt$/.test(path))) {
    assert.doesNotMatch(read(path), /\b(prepareStatement|createStatement)\(/, `${path} runs plain JDBC`);
  }
});

test('each BFF Kotest class is a DescribeSpec, built from describe and it blocks, and no other spec style', () => {
  for (const path of kotlinFiles(testDir).filter((path) => /Test\.kt$/.test(path))) {
    const text = read(path);
    assert.doesNotMatch(text, otherSpecStyles, `${path} uses another Kotest spec style`);
    if (/class \w+/.test(text)) {
      assert.match(text, /:\s*DescribeSpec\(\{/, `${path} is not a DescribeSpec`);
    }
  }
});
