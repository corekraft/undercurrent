import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const buildPath = new URL('../bff/build.gradle.kts', import.meta.url);
const wrapperPropertiesPath = new URL('../bff/gradle/wrapper/gradle-wrapper.properties', import.meta.url);

const pinnedDeclarations = [
  ['Kotlin', 'id("org.jetbrains.kotlin.jvm") version "2.4.21"'],
  ['the Kotlin Spring plugin', 'id("org.jetbrains.kotlin.plugin.spring") version "2.4.21"'],
  ['Spring Boot', 'id("org.springframework.boot") version "4.1.2"'],
  ['PostgreSQL JDBC', '"org.postgresql:postgresql:42.7.14"'],
];

function buildFile() {
  return readFileSync(buildPath, 'utf8');
}

test('the BFF build file pins Kotlin, Spring Boot and PostgreSQL JDBC to the exact versions the issue names', () => {
  const build = buildFile();
  for (const [name, declaration] of pinnedDeclarations) {
    assert.ok(build.includes(declaration), `${name} is not declared as ${declaration}`);
  }
});

test('the PostgreSQL JDBC driver is an implementation dependency, because the events listener opens its own connection with it', () => {
  const build = buildFile();
  assert.ok(build.includes('implementation("org.postgresql:postgresql:42.7.14")'), 'PostgreSQL JDBC is not an implementation dependency');
  assert.doesNotMatch(build, /runtimeOnly\("org\.postgresql:/, 'PostgreSQL JDBC is still runtime-only');
});

test('the BFF build file names no version range, dynamic version or latest release', () => {
  const build = buildFile();
  assert.doesNotMatch(build, /version\s*"[^"]*\+"/, 'a plugin version ends in +');
  assert.doesNotMatch(build, /:[^"\s:]*\+"/, 'a dependency version ends in +');
  assert.doesNotMatch(build, /latest\.(release|integration)/, 'a dependency uses a latest version');
  assert.doesNotMatch(build, /\[\d[^\]]*\]/, 'a dependency uses a version range');
});

test('the BFF Gradle wrapper pins Gradle 9.9.3 with a distribution SHA-256', () => {
  const properties = readFileSync(wrapperPropertiesPath, 'utf8');
  assert.match(properties, /^distributionUrl=https\\:\/\/services\.gradle\.org\/distributions\/gradle-9\.9\.3-bin\.zip$/m);
  assert.match(properties, /^distributionSha256Sum=4f2135b741f272acc88c168a52202a0a63fceee0cd61ee753da79694cd2b1e4b$/m);
});

test('the BFF build file declares jdbi3-core at exactly 3.55.0 and no other org.jdbi artifact', () => {
  const build = buildFile();
  assert.ok(build.includes('implementation("org.jdbi:jdbi3-core:3.55.0")'), 'org.jdbi:jdbi3-core is not declared at 3.55.0');
  assert.doesNotMatch(build, /org\.jdbi:(?!jdbi3-core:)/, 'a second org.jdbi artifact is declared');
});
