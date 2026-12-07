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
  ktfmt: '0.64',
  ktlint: '1.8.0',
  kotest: '6.2.7',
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

test('the BFF keeps every test it had on JUnit, as a Kotest it block', () => {
  const count = kotlinFiles(testDir).reduce(
    (total, path) => total + [...read(path).matchAll(/^\s*it\(/gm)].length,
    0,
  );
  assert.ok(count >= 45, `${count} Kotest tests; the JUnit suite had 45`);
});

const otherSpecStyles = /\b(FunSpec|StringSpec|WordSpec|BehaviorSpec|FreeSpec|ShouldSpec|ExpectSpec|FeatureSpec|AnnotationSpec|FunSpec)\b/;

test('each BFF Kotest class is a DescribeSpec, built from describe and it blocks, and no other spec style', () => {
  for (const path of kotlinFiles(testDir).filter((path) => /Test\.kt$/.test(path))) {
    const text = read(path);
    assert.doesNotMatch(text, otherSpecStyles, `${path} uses another Kotest spec style`);
    if (/class \w+/.test(text)) {
      assert.match(text, /:\s*DescribeSpec\(\{/, `${path} is not a DescribeSpec`);
    }
  }
});
