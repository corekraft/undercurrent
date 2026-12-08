import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const outsideAttribute = /\b(src|href|action)\s*=\s*["']?\s*((?:https?:|\/\/)[^\s"'>]*)/gi;
const outsideStyleReference = /(?:url\(|@import)\s*["']?\s*((?:https?:|\/\/)[^\s"')]*)/gi;
const styleElement = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const styleAttribute = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const quoteEntity = /&(?:quot|apos|#34|#39);/g;

function pageStyles(html) {
  const elements = [...html.matchAll(styleElement)].map((match) => match[1]);
  const attributes = [...html.matchAll(styleAttribute)].map((match) =>
    (match[1] ?? match[2]).replace(quoteEntity, '"'),
  );
  return [...elements, ...attributes];
}

function styleFailures(file, style) {
  return [...style.matchAll(outsideStyleReference)].map(
    ([, value]) => `${file}: a style names a different host: ${value}`,
  );
}

export function builtPageFailures(dir) {
  const pagePath = join(dir, 'index.html');
  if (!existsSync(pagePath)) return [`${pagePath} does not exist`];
  const html = readFileSync(pagePath, 'utf8');
  const attributes = [...html.matchAll(outsideAttribute)].map(
    ([, name, value]) => `index.html: ${name} names a different host: ${value}`,
  );
  const inPage = pageStyles(html).flatMap((style) => styleFailures('index.html', style));
  const inStylesheets = readdirSync(dir, { recursive: true })
    .filter((file) => file.endsWith('.css'))
    .sort()
    .flatMap((file) => styleFailures(file, readFileSync(join(dir, file), 'utf8')));
  return [...attributes, ...inPage, ...inStylesheets];
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const dir = process.argv[2];
  const failures = dir ? builtPageFailures(dir) : ['usage: node scripts/check-built-page.mjs <dir>'];
  if (failures.length > 0) {
    for (const failure of failures) console.error(failure);
    process.exit(1);
  }
  console.log('the built page loads no resource from a different host');
}
