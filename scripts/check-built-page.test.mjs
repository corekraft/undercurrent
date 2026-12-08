import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as builtPage from './check-built-page.mjs';

const scriptPath = fileURLToPath(new URL('./check-built-page.mjs', import.meta.url));

function builtDir(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'built-page-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  return dir;
}

function runScript(...args) {
  return spawnSync(process.execPath, args, { encoding: 'utf8' });
}

function failuresFor(t, files) {
  return builtPage.builtPageFailures(builtDir(t, files));
}

const attributeCases = [
  ['<script src="https://example.com/a.js"></script>', 'src', 'https://example.com/a.js'],
  ['<script src="http://example.com/a.js"></script>', 'src', 'http://example.com/a.js'],
  ['<script src="//example.com/a.js"></script>', 'src', '//example.com/a.js'],
  ["<img src='https://example.com/a.png'>", 'src', 'https://example.com/a.png'],
  ['<img src=https://example.com/a.png>', 'src', 'https://example.com/a.png'],
  ['<IMG SRC = " HTTPS://example.com/a.png">', 'SRC', 'HTTPS://example.com/a.png'],
  ['<link rel="stylesheet" href="https://example.com/a.css">', 'href', 'https://example.com/a.css'],
  ['<form action="//example.com/send"></form>', 'action', '//example.com/send'],
  ['<a href="http:a.html">a</a>', 'href', 'http:a.html'],
];

const pageStyleCases = [
  ['a url() in a style element', '<style>body { background: url(https://example.com/a.png); }</style>', 'https://example.com/a.png'],
  ['a quoted url() in a style element', "<style>body { background: URL( '//example.com/a.png' ); }</style>", '//example.com/a.png'],
  ['an @import in a style element', '<style>@import "https://example.com/a.css";</style>', 'https://example.com/a.css'],
  ['an @import of a url() in a style element', '<style>@import url("//example.com/a.css");</style>', '//example.com/a.css'],
  ['a url() in a style attribute', '<p style="background: url(\'https://example.com/a.png\')"></p>', 'https://example.com/a.png'],
  ['a url() quoted with entities in a style attribute', '<p style="background: url(&quot;https://example.com/a.png&quot;)"></p>', 'https://example.com/a.png'],
];

const stylesheetCases = [
  ['a url()', 'a{background:url(https://example.com/a.png)}', 'https://example.com/a.png'],
  ['an @import with no space', '@import"//example.com/a.css";', '//example.com/a.css'],
];

const localPage = `<!doctype html>
<html lang="en">
  <head>
    <script type="module" crossorigin src="/assets/index.js"></script>
    <link rel="stylesheet" href="./assets/index.css">
    <style>
      body { background: url(/a.png), url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>"); }
      @import "./b.css";
    </style>
  </head>
  <body>
    <a href="#top" style="background: url('a.png')">https://example.com is only text</a>
    <form action="/api/tiles"></form>
  </body>
</html>
`;

describe('check-built-page', () => {
  test('a built page with a script from a different host fails the check', (t) => {
    const dir = builtDir(t, { 'index.html': '<script src="https://example.com/a.js"></script>\n' });
    const result = runScript(scriptPath, dir);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, 'index.html: src names a different host: https://example.com/a.js\n');
  });

  for (const [markup, name, value] of attributeCases) {
    test(`the page ${markup} fails, because its ${name} names a different host`, (t) => {
      assert.deepEqual(failuresFor(t, { 'index.html': markup }), [
        `index.html: ${name} names a different host: ${value}`,
      ]);
    });
  }

  for (const [label, markup, value] of pageStyleCases) {
    test(`${label} that names a different host fails`, (t) => {
      assert.deepEqual(failuresFor(t, { 'index.html': markup }), [
        `index.html: a style names a different host: ${value}`,
      ]);
    });
  }

  for (const [label, css, value] of stylesheetCases) {
    test(`${label} in a stylesheet file that names a different host fails`, (t) => {
      const files = { 'index.html': '<!doctype html>', 'assets/index.css': css };
      assert.deepEqual(failuresFor(t, files), [
        `assets/index.css: a style names a different host: ${value}`,
      ]);
    });
  }

  test('a page whose resources are all local or inline data passes', (t) => {
    const files = { 'index.html': localPage, 'assets/index.css': 'a{background:url(./a.png)}' };
    assert.deepEqual(failuresFor(t, files), []);
  });

  test('URL text in a JavaScript bundle does not fail, because React ships namespace URLs and help links', (t) => {
    const files = {
      'index.html': '<script type="module" src="/assets/index.js"></script>',
      'assets/index.js': 'const a = "http://www.w3.org/2000/svg"; const b = \'url(https://react.dev/errors)\';',
    };
    assert.deepEqual(failuresFor(t, files), []);
  });

  test('a folder with no index.html fails', (t) => {
    const dir = builtDir(t, { 'assets/index.js': '' });
    assert.deepEqual(builtPage.builtPageFailures(dir), [`${join(dir, 'index.html')} does not exist`]);
  });

  test('a folder that does not exist fails', (t) => {
    const dir = join(builtDir(t, {}), 'dist');
    assert.deepEqual(builtPage.builtPageFailures(dir), [`${join(dir, 'index.html')} does not exist`]);
  });

  test('a built page with only local resources exits 0 and prints nothing to stderr', (t) => {
    const result = runScript(scriptPath, builtDir(t, { 'index.html': localPage }));
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
  });

  test('a run that names no folder exits 1 and says how to call the check', () => {
    const result = runScript(scriptPath);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, 'usage: node scripts/check-built-page.mjs <dir>\n');
  });

  test('a run through a symlinked path still checks the page', (t) => {
    const dir = builtDir(t, { 'index.html': '<img src="//example.com/a.png">' });
    const link = join(dir, 'linked-check.mjs');
    symlinkSync(scriptPath, link);
    const result = runScript(link, dir);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr, 'index.html: src names a different host: //example.com/a.png\n');
  });
});
