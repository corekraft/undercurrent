import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../frontend/src/board.test.js';
import '../frontend/src/stream.test.js';

const repoDir = fileURLToPath(new URL('..', import.meta.url));
const frontendDir = join(repoDir, 'frontend');
const dockerfilePath = join(frontendDir, 'Dockerfile');
const nginxPath = join(frontendDir, 'nginx.conf');
const pagePath = join(frontendDir, 'src', 'index.html');
const skippedDirs = new Set(['.git', 'node_modules', 'build', '.gradle']);
const commentMarkers = [/<!--/, /\/\*/, /^\s*\/\//m, /^\s*#/m];

function read(path) {
  return readFileSync(path, 'utf8');
}

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return skippedDirs.has(entry.name) ? [] : filesUnder(path);
    return [path];
  });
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
  const files = filesUnder(frontendDir);
  assert.ok(files.length > 0, 'the frontend folder holds no file');
  for (const path of files) {
    const text = read(path);
    for (const marker of commentMarkers) {
      assert.doesNotMatch(text, marker, `${basename(path)} carries a comment`);
    }
  }
});
