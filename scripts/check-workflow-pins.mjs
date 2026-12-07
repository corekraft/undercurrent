import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const usesLine = /^\s*(?:-\s+)?"?uses"?\s*:\s*(?:"([^"]*)"|'([^']*)'|([^\s#]*))/;
const commitPin = /@[0-9a-f]{40}$/;
const defaultDir = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows');

export function unpinnedUses(text) {
  const failures = [];
  text.split('\n').forEach((line, index) => {
    const match = usesLine.exec(line);
    if (!match) return;
    const reference = match[1] ?? match[2] ?? match[3];
    if (reference.startsWith('./') || commitPin.test(reference)) return;
    failures.push({ line: index + 1, text: line.trim() });
  });
  return failures;
}

export function checkWorkflowPins(dir = defaultDir) {
  const messages = [];
  const files = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).sort();
  for (const name of files) {
    const text = readFileSync(join(dir, name), 'utf8');
    for (const failure of unpinnedUses(text)) {
      messages.push(`${name}:${failure.line}: uses is not pinned to a 40-character commit SHA: ${failure.text}`);
    }
  }
  return messages;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const messages = checkWorkflowPins(process.argv[2]);
  if (messages.length > 0) {
    for (const message of messages) console.error(message);
    process.exit(1);
  }
  console.log('every uses line is pinned to a commit SHA or is a local action');
}
