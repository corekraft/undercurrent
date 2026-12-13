import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const workflowPath = fileURLToPath(new URL('../.github/workflows/images.yml', import.meta.url));

function loadWorkflow() {
  return JSON.parse(readFileSync(workflowPath, 'utf8'));
}

function onlyJob() {
  const jobs = Object.values(loadWorkflow().jobs);
  assert.equal(jobs.length, 1, 'the images workflow should have exactly one job');
  return jobs[0];
}

test('images.yml parses as JSON', () => {
  assert.equal(typeof loadWorkflow(), 'object');
});

test('the images workflow runs on a push to main and on nothing else', () => {
  const workflow = loadWorkflow();
  assert.deepEqual(Object.keys(workflow.on), ['push']);
  assert.deepEqual(workflow.on.push.branches, ['main']);
});

test('the images workflow has exactly one job, and it is named images', () => {
  assert.deepEqual(Object.keys(loadWorkflow().jobs), ['images']);
});

test('the images job is switched off by the condition that is always false', () => {
  assert.equal(onlyJob().if, '${{ false }}');
});

test('the images job calls the platform app images workflow at a 40-character commit SHA', () => {
  assert.match(onlyJob().uses, /^corekraft\/kore\/\.github\/workflows\/app-images\.yml@[0-9a-f]{40}$/);
});

test('the images job grants read on contents and write on id-token and packages, and nothing else', () => {
  assert.deepEqual(onlyJob().permissions, {
    contents: 'read',
    'id-token': 'write',
    packages: 'write',
  });
});

test('the workflow grants no permission at the top level', () => {
  assert.deepEqual(loadWorkflow().permissions, {});
});

test('the images job passes no input and no secret to the platform workflow', () => {
  const job = onlyJob();
  assert.equal('with' in job, false, 'the images job sets with');
  assert.equal('secrets' in job, false, 'the images job sets secrets');
});
