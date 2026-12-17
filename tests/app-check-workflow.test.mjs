import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const workflowsDir = fileURLToPath(new URL('../.github/workflows', import.meta.url));
const workflowPath = join(workflowsDir, 'app-check.yml');
const platformCommit = 'aa4268274f272ccf1ed9703bd005260bf23eb5fe';
const platformUses = `corekraft/kore/.github/workflows/app-check.yml@${platformCommit}`;
const platformPin = /corekraft\/kore\/\.github\/workflows\/app-check\.yml@[^\s"']+/g;

function loadWorkflow() {
  return JSON.parse(readFileSync(workflowPath, 'utf8'));
}

function onlyJob() {
  const jobs = Object.values(loadWorkflow().jobs);
  assert.equal(jobs.length, 1, 'the app-check workflow should have exactly one job');
  return jobs[0];
}

function pinsInWorkflowFiles() {
  const names = readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name));
  return names.flatMap((name) => readFileSync(join(workflowsDir, name), 'utf8').match(platformPin) ?? []);
}

test('app-check.yml parses as JSON', () => {
  assert.equal(typeof loadWorkflow(), 'object');
});

test('the app-check workflow runs on a pull request and on nothing else', () => {
  assert.deepEqual(Object.keys(loadWorkflow().on), ['pull_request']);
});

test('the app-check workflow has exactly one job', () => {
  assert.deepEqual(Object.keys(loadWorkflow().jobs), ['app-check']);
});

test('the workflow files of the app hold exactly one pin of the platform app-check workflow, and it is the pinned commit', () => {
  assert.deepEqual(pinsInWorkflowFiles(), [platformUses]);
});

test('the app-check job calls the platform app-check workflow at its pinned commit SHA', () => {
  assert.equal(onlyJob().uses, platformUses);
});

test('the app-check job passes platform_sha equal to the commit of its uses line', () => {
  const job = onlyJob();
  assert.equal(job.with.platform_sha, platformCommit);
  assert.equal(job.with.platform_sha, job.uses.split('@')[1]);
});

test('the app-check job passes no input but platform_sha and no secret', () => {
  const job = onlyJob();
  assert.deepEqual(Object.keys(job.with), ['platform_sha']);
  assert.equal('secrets' in job, false, 'the app-check job sets secrets');
});

test('the app-check job grants read on contents and nothing else, and no id-token', () => {
  assert.deepEqual(onlyJob().permissions, { contents: 'read' });
});

test('the workflow grants no permission at the top level', () => {
  assert.deepEqual(loadWorkflow().permissions, {});
});

test('the app-check job has no condition that skips it on a pull request', () => {
  assert.equal('if' in onlyJob(), false, 'the app-check job sets if');
});
