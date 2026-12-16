import { expect, test } from 'vitest';
import { findSecrets } from './redaction';

const REJECTED = ['ghp_', 'github_pat_', '-----BEGIN', '/home/', '/Users/', '~/'];

test.each(REJECTED)('refuses a snapshot whose text holds %s, and names the path of that text', (rejected) => {
  const snapshot = JSON.parse(`{"services":[{"name":"x ${rejected} y"}]}`) as unknown;
  expect(findSecrets(snapshot)).toStrictEqual(['$.services[0].name']);
});

test('returns the path of each rejected text, through objects and lists', () => {
  const snapshot = {
    plans: [{ steps: [{ title: 'ok' }, { title: 'open /home/agent/x' }] }],
    changes: [{ after: 'see ~/lanes' }],
  };
  expect(findSecrets(snapshot)).toStrictEqual(['$.plans[0].steps[1].title', '$.changes[0].after']);
});

test('returns no path for a snapshot with no rejected text', () => {
  expect(findSecrets({ services: [{ name: 'undercurrent', ideas: [] }] })).toStrictEqual([]);
});
