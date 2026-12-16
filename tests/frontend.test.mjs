import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoDir = fileURLToPath(new URL('..', import.meta.url));
const frontendDir = join(repoDir, 'frontend');
const dockerfilePath = join(frontendDir, 'Dockerfile');
const nginxPath = join(frontendDir, 'nginx.conf');
const pagePath = join(frontendDir, 'index.html');
const sourceDir = join(frontendDir, 'src');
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

function plainJavaScriptFiles(names) {
  return names.filter((name) => /\.(js|jsx|mjs|cjs)$/.test(name));
}

function frontendSourceNames(dir = sourceDir) {
  return filesUnder(dir, new Set())
    .map((path) => relative(dir, path))
    .sort();
}

test('the source listing reads each folder, also one with the name of a build output', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'frontend-src-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const folder of ['build', 'node_modules']) {
    mkdirSync(join(dir, folder));
    writeFileSync(join(dir, folder, 'a.js'), '');
  }
  assert.deepEqual(frontendSourceNames(dir), ['build/a.js', 'node_modules/a.js']);
});

test('frontend/src holds no plain JavaScript file', () => {
  assert.deepEqual(plainJavaScriptFiles(frontendSourceNames()), []);
});

test('the plain JavaScript check names a .js, .jsx, .mjs or .cjs file and no TypeScript file', () => {
  assert.deepEqual(
    plainJavaScriptFiles(['a.js', 'b.jsx', 'c.mjs', 'd.cjs', 'e.ts', 'f.tsx', 'g.json']),
    ['a.js', 'b.jsx', 'c.mjs', 'd.cjs'],
  );
});

function inlineScripts(html) {
  return [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
}

function importSpecifiers(code) {
  return [...code.matchAll(/\bimport\b[^'"`;]*?(['"`])([^'"`]*)\1/g)].map((match) => match[2]);
}

function reExportSpecifiers(code) {
  const reExport = /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*(['"])([^'"]*)\1/g;
  return [...code.matchAll(reExport)].map((match) => match[2]);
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

test('the board page names its title and heading, and it loads no outside resource', () => {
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
});

function scriptTagFailures(tag, fileExists) {
  const failures = [];
  if (!/\stype="module"/.test(tag)) failures.push(`a script is not a module: ${tag}`);
  const src = /\ssrc="([^"]*)"/.exec(tag)?.[1];
  if (!src?.startsWith('/src/')) {
    failures.push(`a script names no file under /src/: ${tag}`);
  } else if (!fileExists(src)) {
    failures.push(`a script names a file that does not exist: ${src}`);
  }
  return failures;
}

function pageScriptFailures(html, fileExists) {
  const tags = html.match(/<script\b[^>]*>/gi) ?? [];
  if (tags.length === 0) return ['the board page has no script'];
  const inline = inlineScripts(html)
    .filter((code) => code.trim() !== '')
    .map((code) => `a script has inline code: ${code.trim()}`);
  return [...tags.flatMap((tag) => scriptTagFailures(tag, fileExists)), ...inline];
}

function sourceNames(names) {
  const testSupport = new Set(['board-test-support.tsx', 'fake-event-source.ts']);
  return names.filter(
    (name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !testSupport.has(name),
  );
}

function importFailures(files, dependencies) {
  const isAllowed = (specifier) =>
    specifier.startsWith('./') ||
    dependencies.some((name) => specifier === name || specifier.startsWith(`${name}/`));
  return files.flatMap(({ name, code }) =>
    [...importSpecifiers(code), ...reExportSpecifiers(code)]
      .filter((specifier) => !isAllowed(specifier))
      .map((specifier) => `${name} imports from outside ./ and the dependencies: "${specifier}"`),
  );
}

function dynamicImportFailures(files) {
  const computed = /\bimport\s*\((?!\s*(?:'[^'\n]*'|"[^"\n]*"|`[^`$\n]*`)\s*[,)])/;
  return files
    .filter(({ code }) => computed.test(code))
    .map(({ name }) => `${name} imports through a dynamic import that names no literal file`);
}

const callsFetch = /\bfetch\s*(?:\?\.\s*)?\(/;
const callsFetchFn = /\bfetchFn\s*(?:\?\.\s*)?\(/;

const STATIC_FILE_PATHS = { COCKPIT_FILE_PATH: "'/cockpit-snapshot.json'" };

function pathFailures(name, code) {
  return [...code.matchAll(/\bconst\s+(\w+_PATH)\b[^=]*=\s*([^;\n]*)/g)]
    .filter(([, constant, value]) => STATIC_FILE_PATHS[constant] !== value && !/^(['"])\/api\/[^'"]*\1$/.test(value))
    .map(([, constant]) => `${name} declares a path outside /api/: ${constant}`);
}

function fetchFnCallFailures(name, code) {
  if (name !== 'api.ts') {
    return callsFetchFn.test(code) ? [`${name} calls fetchFn, and only api.ts may`] : [];
  }
  return [...code.matchAll(/\bfetchFn\s*(?:\?\.\s*)?\(\s*([^,)]*)/g)]
    .map(([, argument]) => argument.trim())
    .filter((argument) => !/^\w+_PATH$/.test(argument))
    .map((argument) => `${name} calls fetchFn with no path constant: ${argument}`);
}

function apiFetchFailures(files) {
  return files.flatMap(({ name, code }) => [
    ...(callsFetch.test(code) ? [`${name} calls fetch`] : []),
    ...pathFailures(name, code),
    ...fetchFnCallFailures(name, code),
  ]);
}

function componentFetchFailures(files) {
  return files
    .filter(({ name }) => name.endsWith('.tsx'))
    .filter(({ code }) => callsFetch.test(code) || callsFetchFn.test(code))
    .map(({ name }) => `${name} is a component file that calls fetch`);
}

function outsideAddressFailures(files) {
  return files
    .filter(({ code }) => /https?:\/\//i.test(code))
    .map(({ name }) => `${name} names an http or https address`);
}

function sourceFiles() {
  const files = sourceNames(frontendSourceNames()).map((name) => ({
    name,
    code: read(join(sourceDir, name)),
  }));
  assert.ok(
    files.some(({ name }) => name === 'main.tsx'),
    'the source files do not hold main.tsx',
  );
  return files;
}

test('each script of the board page is a module that loads an existing file under /src/, with no inline code', () => {
  assert.deepEqual(
    pageScriptFailures(read(pagePath), (src) => existsSync(join(frontendDir, src))),
    [],
  );
});

test('the script check names a classic script, an outside file, a missing file and inline code', () => {
  const html = [
    '<script src="/src/a.tsx"></script>',
    '<script type="module" src="/assets/a.js"></script>',
    '<script type="module" data-src="/src/a.tsx"></script>',
    '<script type="module" src="/src/gone.tsx"></script>',
    '<script type="module" src="/src/a.tsx">start();</script>',
    '<script type="module" src="/src/a.tsx"></script>',
  ].join('\n');
  assert.deepEqual(
    pageScriptFailures(html, (src) => src === '/src/a.tsx'),
    [
      'a script is not a module: <script src="/src/a.tsx">',
      'a script names no file under /src/: <script type="module" src="/assets/a.js">',
      'a script names no file under /src/: <script type="module" data-src="/src/a.tsx">',
      'a script names a file that does not exist: /src/gone.tsx',
      'a script has inline code: start();',
    ],
  );
});

test('the script check names a page that has no script', () => {
  assert.deepEqual(pageScriptFailures('<h1>Undercurrent</h1>', () => true), [
    'the board page has no script',
  ]);
});

test('a source file is a .ts or .tsx file that is no test and no test support file', () => {
  assert.deepEqual(
    sourceNames([
      'App.test.tsx',
      'App.tsx',
      'api.test.ts',
      'api.ts',
      'board-test-support.tsx',
      'data.json',
      'fake-event-source.ts',
    ]),
    ['App.tsx', 'api.ts'],
  );
});

test('each source file imports only ./ files and the packages in dependencies', () => {
  assert.deepEqual(importFailures(sourceFiles(), Object.keys(frontendPackage().dependencies)), []);
});

test('the import check names a parent folder, a development dependency and a re-export from outside', () => {
  const code = [
    "import { a } from './a';",
    "import { createRoot } from 'react-dom/client';",
    "import React from 'react';",
    "import type {\n  B,\n} from '../b';",
    "import { test } from 'vitest';",
    "import 'react-domino';",
    "export * from 'left-pad';",
    "export { c } from 'right-pad';",
    "export type { D } from './d';",
  ].join('\n');
  assert.deepEqual(importFailures([{ name: 'a.ts', code }], ['react', 'react-dom']), [
    'a.ts imports from outside ./ and the dependencies: "../b"',
    'a.ts imports from outside ./ and the dependencies: "vitest"',
    'a.ts imports from outside ./ and the dependencies: "react-domino"',
    'a.ts imports from outside ./ and the dependencies: "left-pad"',
    'a.ts imports from outside ./ and the dependencies: "right-pad"',
  ]);
});

test('no source file imports through a dynamic import of a computed name', () => {
  assert.deepEqual(dynamicImportFailures(sourceFiles()), []);
});

test('the dynamic import check names a variable, a joined string and a filled template', () => {
  const files = [
    { name: 'variable.ts', code: 'await import(name);' },
    { name: 'joined.ts', code: "await import('./pages/' + name);" },
    { name: 'filled.ts', code: 'await import(`./pages/${name}`);' },
    { name: 'literal.ts', code: "await import('./a'); await import(\"./b\"); await import(`./c`);" },
  ];
  assert.deepEqual(dynamicImportFailures(files), [
    'variable.ts imports through a dynamic import that names no literal file',
    'joined.ts imports through a dynamic import that names no literal file',
    'filled.ts imports through a dynamic import that names no literal file',
  ]);
});

test('only api.ts calls fetchFn, with a path constant under /api/, and no source file calls fetch', () => {
  assert.deepEqual(apiFetchFailures(sourceFiles()), []);
});

test('the fetch check names a fetch call, a fetchFn call outside api.ts and a path outside /api/', () => {
  const files = [
    {
      name: 'api.ts',
      code: [
        "export const TILES_PATH = '/api/tiles';",
        "export const OTHER_PATH = '/other';",
        'const JOINED_PATH = base + TILES_PATH;',
        'fetchFn(TILES_PATH);',
        'fetchFn(TILES_PATH, { method: "POST" });',
        "fetchFn('/api/tiles');",
        "fetchFn(TILES_PATH + '/..');",
      ].join('\n'),
    },
    { name: 'use-board.ts', code: 'fetchFn?.(TILES_PATH); postTile(fetchFn, tile);' },
    { name: 'stream.ts', code: 'await globalThis.fetch (EVENTS_PATH); refetch(); typeof fetch;' },
  ];
  assert.deepEqual(apiFetchFailures(files), [
    'api.ts declares a path outside /api/: OTHER_PATH',
    'api.ts declares a path outside /api/: JOINED_PATH',
    "api.ts calls fetchFn with no path constant: '/api/tiles'",
    "api.ts calls fetchFn with no path constant: TILES_PATH + '/..'",
    'use-board.ts calls fetchFn, and only api.ts may',
    'stream.ts calls fetch',
  ]);
});

test('the fetch check allows the static cockpit file path, and no other path outside /api/', () => {
  assert.deepEqual(pathFailures('api.ts', "export const COCKPIT_FILE_PATH = '/cockpit-snapshot.json';"), []);
  assert.deepEqual(pathFailures('api.ts', "export const OTHER_PATH = '/cockpit-snapshot.json';"), [
    'api.ts declares a path outside /api/: OTHER_PATH',
  ]);
});

test('no component calls fetch or fetchFn', () => {
  assert.deepEqual(componentFetchFailures(sourceFiles()), []);
});

test('the component check names a .tsx file that calls fetch or fetchFn, and no other file', () => {
  const files = [
    { name: 'A.tsx', code: "fetch('/api/tiles');" },
    { name: 'B.tsx', code: 'fetchFn(TILES_PATH);' },
    { name: 'C.tsx', code: 'useBoard(fetchFn, globalThis.fetch);' },
    { name: 'api.ts', code: 'fetchFn(TILES_PATH);' },
  ];
  assert.deepEqual(componentFetchFailures(files), [
    'A.tsx is a component file that calls fetch',
    'B.tsx is a component file that calls fetch',
  ]);
});

test('no source file names an http or https address', () => {
  assert.deepEqual(outsideAddressFailures(sourceFiles()), []);
});

test('the address check names an http and an https address, and no path of this host', () => {
  const files = [
    { name: 'a.ts', code: "new EventSource('http://example.com/events');" },
    { name: 'B.tsx', code: '<img src="HTTPS://example.com/a.png" />' },
    { name: 'c.ts', code: "const path = '/api/events';" },
  ];
  assert.deepEqual(outsideAddressFailures(files), [
    'a.ts names an http or https address',
    'B.tsx names an http or https address',
  ]);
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

const stylePath = join(sourceDir, 'cockpit.css');
const DARK_QUERY = '@media (prefers-color-scheme: dark)';
const SCREEN_CLASS = '.cockpit-screen';
const AA_TEXT_RATIO = 4.5;

function unscopedSelectors(css) {
  return [...css.matchAll(/([^{}]+)\{/g)]
    .map((match) => match[1].trim())
    .filter((header) => !header.startsWith('@'))
    .flatMap((header) => header.split(/\s*,\s*/))
    .filter((selector) => !selector.includes(SCREEN_CLASS));
}

function colorTokens(block) {
  return Object.fromEntries(
    [...block.matchAll(/--([a-z]+):\s*(#[0-9a-f]{6})\s*;/g)].map((match) => [match[1], match[2]]),
  );
}

function themesOf(css) {
  const light = colorTokens(css.slice(0, css.indexOf('@media')));
  const darkStart = css.indexOf(DARK_QUERY);
  const dark = colorTokens(css.slice(darkStart, css.indexOf('body:has(', darkStart)));
  return { light, dark: { ...light, ...dark } };
}

function luminance(hex) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first, second) {
  const [light, dark] = [luminance(first), luminance(second)].sort((left, right) => right - left);
  return (light + 0.05) / (dark + 0.05);
}

function lowContrastPairs(theme) {
  const pairs = ['text', 'muted', 'ok', 'bad', 'warn', 'info'].flatMap((foreground) =>
    ['panel', 'bg', 'inset'].map((background) => [foreground, background]),
  );
  return pairs
    .filter(([foreground, background]) => contrast(theme[foreground], theme[background]) < AA_TEXT_RATIO)
    .map(([foreground, background]) => `${foreground} on ${background}`);
}

test('each selector of the cockpit stylesheet names .cockpit-screen, so the page with the flag off keeps its look', () => {
  assert.ok(existsSync(stylePath), 'frontend/src/cockpit.css is missing');
  assert.deepEqual(unscopedSelectors(read(stylePath)), []);
});

test('the scope check names a selector that leaves out .cockpit-screen, also in a list and in a media query', () => {
  const css = [
    '.cockpit-screen .a, .b { color: red; }',
    '@media (max-width: 1px) { body > h1 { color: red; } :root:has(.cockpit-screen) { color: red; } }',
  ].join('\n');
  assert.deepEqual(unscopedSelectors(css), ['.b', 'body > h1']);
});

test('the state colours and the text colours of the cockpit meet WCAG AA contrast in the light and the dark theme', () => {
  const themes = themesOf(read(stylePath));
  assert.deepEqual(Object.keys(themes.light).sort(), ['bad', 'bg', 'info', 'inset', 'line', 'muted', 'ok', 'panel', 'text', 'warn']);
  assert.deepEqual(lowContrastPairs(themes.light), []);
  assert.deepEqual(lowContrastPairs(themes.dark), []);
});

test('the contrast check gives 21 for black on white, and names a pair under 4.5', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  const theme = { text: '#000000', muted: '#777777', ok: '#000000', bad: '#000000', warn: '#000000', info: '#000000', panel: '#ffffff', bg: '#ffffff', inset: '#ffffff' };
  assert.deepEqual(lowContrastPairs(theme), ['muted on panel', 'muted on bg', 'muted on inset']);
});

test('the cockpit stylesheet loads no font, image or style from another host', () => {
  const css = read(stylePath);
  assert.doesNotMatch(css, /@import|@font-face|url\s*\(/i);
  assert.doesNotMatch(css, /(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
});

test('the entry file imports the stylesheet from src, which is the folder that the image copies', () => {
  assert.match(read(join(sourceDir, 'main.tsx')), /^import '\.\/cockpit\.css';$/m);
  assert.ok(read(dockerfilePath).split('\n').includes('COPY src/ src/'));
});
