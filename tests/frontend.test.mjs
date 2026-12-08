import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoDir = fileURLToPath(new URL('..', import.meta.url));
const frontendDir = join(repoDir, 'frontend');
const dockerfilePath = join(frontendDir, 'Dockerfile');
const nginxPath = join(frontendDir, 'nginx.conf');
const pagePath = join(frontendDir, 'index.html');
const skippedDirs = new Set(['.git', 'node_modules', 'build', '.gradle']);
const skippedFrontendDirs = new Set(['node_modules', 'dist']);
const commentMarkers = [/<!--/, /\/\*/, /^\s*\/\//m, /^\s*#/m];

function read(path) {
  return readFileSync(path, 'utf8');
}

function filesUnder(dir, skipped = skippedDirs) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return skipped.has(entry.name) ? [] : filesUnder(path, skipped);
    return [path];
  });
}

const localPage = '<script type="module" src="/assets/index.js"></script>';
const writeBuiltPage = (page) => (page === null ? 'true' : `mkdir -p dist && echo '${page}' > dist/index.html`);

function runWithFakeNpm(t, script, { failingCommand = '', builtPage = localPage } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'frontend-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'frontend'));
  writeFileSync(join(dir, 'frontend', 'package.json'), '{}');
  writeFileSync(
    join(dir, 'npm'),
    [
      '#!/bin/sh',
      'echo "npm $* in ${PWD##*/}"',
      `[ "$*" != "${failingCommand}" ] || exit 1`,
      `[ "$*" != "run build" ] || { ${writeBuiltPage(builtPage)}; }`,
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  const env = { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(join(repoDir, 'scripts', script), [], { cwd: dir, env, encoding: 'utf8' });
}

function npmCalls(stdout) {
  return stdout.split('\n').filter((line) => line.startsWith('npm '));
}

function inlineScripts(html) {
  return [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
}

function importSpecifiers(code) {
  return [...code.matchAll(/\bimport\b[^'"`;]*?(['"`])([^'"`]*)\1/g)].map((match) => match[2]);
}

test('the frontend folder holds the Dockerfile, the nginx file and the board page', () => {
  for (const path of [dockerfilePath, nginxPath, pagePath]) {
    assert.ok(existsSync(path), `${path} is missing`);
  }
});

test('the nginx file declares no location block for /api, so the frontend server never answers /api', () => {
  const locations = read(nginxPath)
    .split('\n')
    .filter((line) => /^\s*location\b/.test(line));
  assert.ok(locations.length > 0, 'the nginx file declares no location block');
  for (const line of locations) {
    assert.ok(!line.includes('/api'), `a location block names /api: "${line.trim()}"`);
  }
});

test('the board page names its title and heading, its scripts are modules that import only local files and fetch only under /api, and it loads no outside resource', () => {
  const html = read(pagePath);
  assert.match(html, /^<!doctype html>/i);
  assert.ok(html.includes('<title>Undercurrent</title>'), 'the board page has no title');
  assert.ok(html.includes('<h1>Undercurrent</h1>'), 'the board page has no heading');
  assert.doesNotMatch(
    html,
    /\b(src|href|action)\s*=\s*["']?\s*(https?:)?\/\//i,
    'the board page names an outside resource',
  );
  assert.doesNotMatch(html, /<(link|img|iframe)\b/i, 'the board page loads a resource');
  const scriptTags = html.match(/<script\b[^>]*>/gi) ?? [];
  assert.ok(scriptTags.length > 0, 'the board page has no script');
  for (const tag of scriptTags) {
    assert.match(tag, /type="module"/, `a script is not a module: ${tag}`);
    assert.doesNotMatch(tag, /\bsrc\s*=/, `a script loads an outside file: ${tag}`);
  }
  for (const code of inlineScripts(html)) {
    assert.doesNotMatch(
      code,
      /\bimport\s*\((?!\s*['"`])/,
      'a script imports through a dynamic import that names no literal file',
    );
    for (const specifier of importSpecifiers(code)) {
      assert.ok(specifier.startsWith('./'), `a script imports from outside ./: "${specifier}"`);
    }
    assert.doesNotMatch(
      code,
      /\bfetch\s*\((?!\s*['"`]\/api\/)/,
      'a script fetches a path outside /api',
    );
  }
});

test('the Dockerfile pins every base image by its sha256 digest', () => {
  const froms = read(dockerfilePath)
    .split('\n')
    .filter((line) => /^\s*FROM\s/i.test(line));
  assert.ok(froms.length > 0, 'the Dockerfile has no FROM line');
  for (const line of froms) {
    assert.match(
      line,
      /^\s*FROM\s+\S+@sha256:[0-9a-f]{64}(\s+AS\s+\S+)?\s*$/i,
      `a base image is not pinned by digest: "${line.trim()}"`,
    );
  }
});

test('the runtime stage is the nginx image, and it serves the Vite build and no file of the source folder', () => {
  const runtime = read(dockerfilePath)
    .split(/^(?=FROM\s)/m)
    .at(-1)
    .split('\n');
  assert.match(runtime[0], /^FROM nginxinc\/nginx-unprivileged:/);
  assert.deepEqual(
    runtime.filter((line) => line.startsWith('COPY ')),
    [
      'COPY nginx.conf /etc/nginx/conf.d/default.conf',
      'COPY --from=build /app/dist/ /usr/share/nginx/html/',
    ],
  );
});

test('the repository holds no Kubernetes manifest', () => {
  const yamlFiles = filesUnder(repoDir).filter((path) => /\.ya?ml$/.test(path));
  for (const path of yamlFiles) {
    const text = read(path);
    assert.ok(
      !(/^apiVersion:/m.test(text) && /^kind:/m.test(text)),
      `${basename(path)} is a Kubernetes manifest`,
    );
  }
});

test('the frontend files carry no comment, in any of their formats', () => {
  const files = filesUnder(frontendDir, skippedFrontendDirs);
  assert.ok(files.length > 0, 'the frontend folder holds no file');
  for (const path of files) {
    const text = read(path);
    if (path.endsWith('.json')) {
      assert.doesNotThrow(
        () => JSON.parse(text),
        `${basename(path)} is not strict JSON, so it can carry a comment`,
      );
      continue;
    }
    for (const marker of commentMarkers) {
      assert.doesNotMatch(text, marker, `${basename(path)} carries a comment`);
    }
  }
});

function frontendPackage() {
  return JSON.parse(read(join(frontendDir, 'package.json')));
}

test('the frontend test script runs Vitest once, so the check never waits in watch mode', () => {
  assert.equal(frontendPackage().scripts.test, 'vitest run');
});

test('the frontend lint script allows no warning, so an ESLint warning fails the check', () => {
  assert.match(frontendPackage().scripts.lint, /(^|\s)--max-warnings 0(\s|$)/);
});

test('the frontend pins every dependency and development dependency to an exact version', () => {
  const { dependencies, devDependencies } = frontendPackage();
  const pins = [...Object.entries(dependencies), ...Object.entries(devDependencies)];
  assert.ok(pins.length > 0, 'package.json names no dependency');
  assert.deepEqual(
    pins.filter(([, version]) => !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)),
    [],
  );
});

const frontendCommands = [
  ['the frontend install', 'ci'],
  ['the type check', 'run typecheck'],
  ['ESLint', 'run lint'],
  ['the unit test run', 'test'],
  ['the build', 'run build'],
];
const frontendCalls = frontendCommands.map(([, command]) => `npm ${command} in frontend`);

for (const script of ['check.sh', 'full.sh']) {
  test(`${script} installs from the lockfile, then runs the type check, ESLint, the unit tests and the build, in this order`, (t) => {
    const result = runWithFakeNpm(t, script);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(npmCalls(result.stdout), frontendCalls);
  });

  for (const [index, [step, command]] of frontendCommands.entries()) {
    test(`${script} exits 1 when ${step} fails, and runs no later frontend command`, (t) => {
      const result = runWithFakeNpm(t, script, { failingCommand: command });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.deepEqual(npmCalls(result.stdout), frontendCalls.slice(0, index + 1));
    });
  }

  test(`${script} exits 1 when the built page loads a resource from a different host`, (t) => {
    const builtPage = '<script src="https://example.com/a.js"></script>';
    const result = runWithFakeNpm(t, script, { builtPage });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, 'index.html: src names a different host: https://example.com/a.js\n');
  });

  test(`${script} exits 1 when the build writes no page to frontend/dist`, (t) => {
    const result = runWithFakeNpm(t, script, { builtPage: null });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, 'frontend/dist/index.html does not exist\n');
  });
}
