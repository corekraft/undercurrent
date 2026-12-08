import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

const flags = 'declare const a: boolean;\ndeclare const b: boolean;\n';

async function lintMessages(code: string) {
  const eslint = new ESLint({ cwd: process.cwd() });
  const results = await eslint.lintText(code, { filePath: 'lint/probe.ts' });
  return results.flatMap((result) => result.messages);
}

async function refusingRules(code: string) {
  const messages = await lintMessages(code);
  expect(messages.filter((message) => message.fatal)).toEqual([]);
  return messages.map((message) => message.ruleId);
}

test('ESLint refuses a negated conjunction', { timeout: 60000 }, async () => {
  const rules = await refusingRules(`${flags}export const c = !(a && b);\n`);
  expect(rules).toContain('de-morgan/no-negated-conjunction');
});

test('ESLint refuses a negated disjunction', { timeout: 60000 }, async () => {
  const rules = await refusingRules(`${flags}export const c = !(a || b);\n`);
  expect(rules).toContain('de-morgan/no-negated-disjunction');
});

test('ESLint refuses an if chain with a repeated condition', { timeout: 60000 }, async () => {
  const chain = 'export let c = 0;\nif (a) {\n  c = 1;\n} else if (a) {\n  c = 2;\n}\n';
  const rules = await refusingRules(`${flags}${chain}`);
  expect(rules).toContain('sonarjs/no-identical-conditions');
});
