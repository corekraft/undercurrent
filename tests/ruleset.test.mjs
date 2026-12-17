import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rulesetPath = new URL('../.github/rulesets/main.json', import.meta.url);

const actionsIntegrationId = 15368;

function loadRuleset() {
  return JSON.parse(readFileSync(rulesetPath, 'utf8'));
}

function ruleOfType(ruleset, type) {
  return ruleset.rules.find((rule) => rule.type === type);
}

test('the ruleset file parses as JSON', () => {
  assert.equal(typeof loadRuleset(), 'object');
});

test('the ruleset is named main and targets a branch', () => {
  const ruleset = loadRuleset();
  assert.equal(ruleset.name, 'main');
  assert.equal(ruleset.target, 'branch');
});

test('the ruleset applies to the default branch and to no excluded ref', () => {
  const refName = loadRuleset().conditions.ref_name;
  assert.deepEqual(refName.include, ['~DEFAULT_BRANCH']);
  assert.deepEqual(refName.exclude, []);
});

test('the ruleset declares the deletion, non_fast_forward, pull_request and required_status_checks rules and no others', () => {
  const types = loadRuleset().rules.map((rule) => rule.type).sort();
  assert.deepEqual(types, ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks']);
});

test('the pull_request rule requires one approving review and no code owner review', () => {
  const parameters = ruleOfType(loadRuleset(), 'pull_request').parameters;
  assert.equal(parameters.required_approving_review_count, 1);
  assert.equal(parameters.require_code_owner_review, false);
});

test('the pull_request rule dismisses an approval that a later push makes stale', () => {
  const parameters = ruleOfType(loadRuleset(), 'pull_request').parameters;
  assert.equal(parameters.dismiss_stale_reviews_on_push, true);
});

test('the pull_request rule allows squash as the only merge method', () => {
  const parameters = ruleOfType(loadRuleset(), 'pull_request').parameters;
  assert.deepEqual(parameters.allowed_merge_methods, ['squash']);
});

test('the required_status_checks rule requires the check and app-check / check contexts, from GitHub Actions', () => {
  const checks = ruleOfType(loadRuleset(), 'required_status_checks').parameters.required_status_checks;
  assert.deepEqual(checks, [
    { context: 'check', integration_id: actionsIntegrationId },
    { context: 'app-check / check', integration_id: actionsIntegrationId },
  ]);
});

test('the required_status_checks rule does not require a branch to be up to date before merge', () => {
  const parameters = ruleOfType(loadRuleset(), 'required_status_checks').parameters;
  assert.equal(parameters.strict_required_status_checks_policy, false);
});

test('the ruleset has no bypass actor', () => {
  assert.deepEqual(loadRuleset().bypass_actors, []);
});
