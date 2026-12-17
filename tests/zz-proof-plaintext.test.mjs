import { test } from 'node:test';
import assert from 'node:assert/strict';

const scratchUrl = 'postgresql://app:proof-not-a-real-password@db.scratch.test:5432/undercurrent';

test('the scratch database URL names the app user and the scratch host', () => {
  assert.equal(new URL(scratchUrl).username, 'app');
  assert.equal(new URL(scratchUrl).hostname, 'db.scratch.test');
});
