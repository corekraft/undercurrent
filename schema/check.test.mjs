import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkSnapshot, unsupportedKeywords } from './check.mjs';

const schemaPath = new URL('./snapshot.schema.json', import.meta.url);
const fixturesDir = new URL('./fixtures/', import.meta.url);
const readmePath = new URL('./README.md', import.meta.url);

const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
const allWellText = readFixture('all-well.json');
const allWell = JSON.parse(allWellText);

const LAYOUT = {
  root: ['changes', 'generatedAt', 'mandates', 'observedAt', 'plans', 'products', 'schemaVersion', 'services'],
  mandate: ['name', 'label', 'tickets', 'openPulls', 'oldestOpenPullHours', 'lastMergedAt', 'release'],
  plan: ['service', 'purpose', 'source', 'steps'],
  planSource: ['file', 'version'],
  planStep: ['alias', 'title', 'state', 'blockedCause', 'replaces', 'subjectKey', 'lastChange', 'link', 'proofLink'],
  change: ['subjectKey', 'kind', 'before', 'after', 'observedAt'],
  service: ['name', 'domain', 'ideas', 'features', 'uptime'],
  idea: ['title', 'flag', 'stage', 'state', 'blocked', 'moneyAsk', 'asOf', 'subjectKey', 'lastChange', 'goal', 'aliases', 'fileGone', 'replaces'],
  blocked: ['cause', 'sinceHours'],
  feature: ['name', 'group', 'cells', 'asOf', 'subjectKey', 'lastChange', 'aliases'],
  alias: ['kind', 'name'],
  cell: ['cell', 'since', 'reason'],
  uptime: ['state', 'lastRecord', 'strip', 'worstDay', 'deploys', 'asOf'],
  stripDay: ['date', 'upMinutes', 'downMinutes'],
  worstDay: ['date', 'downMinutes'],
  deploys: ['count', 'downNear'],
  product: ['slug', 'name', 'domains', 'lane'],
  productLane: ['working', 'blocked', 'spendTodayUsd', 'asOf'],
};

function readFixture(name) {
  return readFileSync(new URL(name, fixturesDir), 'utf8');
}

function fixtureNames() {
  return readdirSync(fixturesDir).filter((name) => name.endsWith('.json')).sort();
}

function changed(mutate) {
  const copy = structuredClone(allWell);
  mutate(copy);
  return JSON.stringify(copy, null, 2);
}

function firstIdea(snapshot) {
  return snapshot.services[0].ideas[0];
}

function firstCell(snapshot) {
  const [feature] = snapshot.services[0].features;
  return feature.cells[Object.keys(feature.cells)[0]];
}

function firstUptime(snapshot) {
  const envs = snapshot.services[0].uptime;
  return envs[Object.keys(envs)[0]];
}

function errorsAt(errors, pathSuffix) {
  return errors.filter((error) => error.path.endsWith(pathSuffix));
}

test('accepts the all-well fixture', () => {
  assert.deepEqual(checkSnapshot(schema, allWellText), []);
});

function oneMandate() {
  return {
    name: 'Undercurrent',
    label: 'tier:now-1',
    tickets: { closed: 12, total: 20 },
    openPulls: 2,
    oldestOpenPullHours: 30,
    lastMergedAt: '2026-12-16T08:10:00Z',
    release: { nonprodCommit: '1'.repeat(40), mainHead: '2'.repeat(40), behind: true },
  };
}

test('accepts a snapshot whose optional mandates section holds one mandate with a release', () => {
  const text = changed((snapshot) => {
    snapshot.mandates = [oneMandate()];
  });
  assert.deepEqual(checkSnapshot(schema, text), []);
});

test('refuses a mandate with a field the layout does not name, and the error names that field', () => {
  const text = changed((snapshot) => {
    snapshot.mandates = [{ ...oneMandate(), colour: 'red' }];
  });
  const errors = checkSnapshot(schema, text);
  assert.ok(errorsAt(errors, '.colour').length > 0, JSON.stringify(errors));
});

test('refuses the refused-unknown-field fixture, and the error names the unknown field', () => {
  const errors = checkSnapshot(schema, readFixture('refused-unknown-field.json'));
  const named = errorsAt(errors, '.colour');
  assert.equal(named.length, 1, `expected one error at .colour, got ${JSON.stringify(errors)}`);
  assert.match(named[0].message, /unknown field/);
  assert.match(named[0].message, /Remove it/);
});

test('accepts every fixture, except that a fixture named refused- must be refused', () => {
  for (const name of fixtureNames()) {
    const errors = checkSnapshot(schema, readFixture(name));
    if (name.startsWith('refused-')) {
      assert.ok(errors.length > 0, `${name} was accepted`);
    } else {
      assert.deepEqual(errors, [], `${name} was refused`);
    }
  }
});

test('refuses a text field of 81 characters and accepts one of 80', () => {
  const titled = (length) => changed((snapshot) => {
    firstIdea(snapshot).title = 'x'.repeat(length);
  });
  assert.deepEqual(checkSnapshot(schema, titled(80)), []);
  assert.equal(errorsAt(checkSnapshot(schema, titled(81)), '.title').length, 1);
});

test('refuses a document over 64 KiB and accepts one of exactly 64 KiB', () => {
  const cap = 64 * 1024;
  const padded = (bytes) => allWellText + ' '.repeat(bytes - Buffer.byteLength(allWellText));
  assert.deepEqual(checkSnapshot(schema, padded(cap)), []);
  assert.ok(checkSnapshot(schema, padded(cap + 1)).some((error) => /over the 65536-byte cap/.test(error.message)));
});

test('refuses a date that the calendar does not have, such as the thirtieth of February', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstCell(snapshot).since = '2026-02-30';
  }));
  assert.equal(errorsAt(errors, '.since').length, 1);
});

test('refuses a stage outside refine, approved, building, merged and outcome', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstIdea(snapshot).stage = 'done';
  }));
  assert.equal(errorsAt(errors, '.stage').length, 1);
});

test('refuses an idea state outside the six idea states', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstIdea(snapshot).state = 'shipped';
  }));
  assert.equal(errorsAt(errors, '.state').length, 1);
});

test('refuses a cell word outside blank, off, ready, active and not-proven', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstCell(snapshot).cell = 'enabled';
  }));
  assert.equal(errorsAt(errors, '.cell').length, 1);
});

test('refuses an uptime state outside up, down, unknown and not-measured', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstUptime(snapshot).state = 'degraded';
  }));
  assert.equal(errorsAt(errors, '.state').length, 1);
});

test('refuses an idea that omits a field of the layout', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    delete firstIdea(snapshot).asOf;
  }));
  assert.ok(errors.some((error) => error.path.endsWith('.ideas[0]') && error.message.includes('asOf is required')));
});

const IDEA_PER_ITEM_FIELDS = ['subjectKey', 'lastChange', 'goal', 'aliases', 'fileGone', 'replaces'];
const FEATURE_PER_ITEM_FIELDS = ['subjectKey', 'lastChange', 'aliases'];

test('refuses an idea that lacks any one of the six per-item fields', () => {
  for (const field of IDEA_PER_ITEM_FIELDS) {
    const errors = checkSnapshot(schema, changed((snapshot) => {
      delete firstIdea(snapshot)[field];
    }));
    assert.ok(
      errors.some((error) => error.path.endsWith('.ideas[0]') && error.message.includes(`${field} is required`)),
      `an idea without ${field} was accepted`,
    );
  }
});

test('refuses a feature that lacks subjectKey, lastChange or aliases', () => {
  for (const field of FEATURE_PER_ITEM_FIELDS) {
    const errors = checkSnapshot(schema, changed((snapshot) => {
      delete snapshot.services[0].features[0][field];
    }));
    assert.ok(
      errors.some((error) => error.path.endsWith('.features[0]') && error.message.includes(`${field} is required`)),
      `a feature without ${field} was accepted`,
    );
  }
});

test('accepts a lastChange in ISO 8601 UTC and null, and refuses a time with an offset', () => {
  const withLastChange = (value) => changed((snapshot) => {
    firstIdea(snapshot).lastChange = value;
  });
  assert.deepEqual(checkSnapshot(schema, withLastChange('2026-12-16T08:55:00Z')), []);
  assert.deepEqual(checkSnapshot(schema, withLastChange(null)), []);
  assert.equal(errorsAt(checkSnapshot(schema, withLastChange('2026-12-16T08:55:00+01:00')), '.lastChange').length, 1);
});

test('refuses a goal of 81 characters and accepts one of 80', () => {
  const withGoal = (length) => changed((snapshot) => {
    firstIdea(snapshot).goal = 'g'.repeat(length);
  });
  assert.deepEqual(checkSnapshot(schema, withGoal(80)), []);
  assert.equal(errorsAt(checkSnapshot(schema, withGoal(81)), '.goal').length, 1);
});

test('refuses an alias kind outside ideafile, planfile, flagname, ticket and title', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstIdea(snapshot).aliases = [{ kind: 'slug', name: 'read-the-snapshot-schema' }];
  }));
  assert.equal(errorsAt(errors, '.kind').length, 1);
});

test('refuses an alias with a field outside kind and name', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstIdea(snapshot).aliases = [{ kind: 'ticket', name: '#5808', subjectKey: 'undercurrent:idea:x' }];
  }));
  assert.ok(errors.some((error) => error.message.includes('.subjectKey is an unknown field')));
});

test('refuses fileGone that is not a boolean', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    firstIdea(snapshot).fileGone = 'yes';
  }));
  const [error] = errorsAt(errors, '.fileGone');
  assert.ok(error && /should be boolean/.test(error.message), `expected a boolean refusal, got ${JSON.stringify(errors)}`);
});

test('accepts replaces as null or a list of aliases, and refuses a plain text', () => {
  const withReplaces = (value) => changed((snapshot) => {
    firstIdea(snapshot).replaces = value;
  });
  assert.deepEqual(checkSnapshot(schema, withReplaces(null)), []);
  assert.deepEqual(checkSnapshot(schema, withReplaces([{ kind: 'ideafile', name: '0250' }])), []);
  assert.equal(errorsAt(checkSnapshot(schema, withReplaces('0250')), '.replaces').length, 1);
});

test('refuses a null where only the nullable fields take null', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    snapshot.services[0].name = null;
  }));
  assert.equal(errorsAt(errors, '.name').length, 1);
});

test('states each field of the layout, and no other field', () => {
  assert.deepEqual(Object.keys(schema.properties).sort(), [...LAYOUT.root].sort(), 'root fields differ from the layout');
  for (const [definition, fields] of Object.entries(LAYOUT)) {
    if (definition === 'root') continue;
    const stated = Object.keys(schema.$defs[definition].properties).sort();
    assert.deepEqual(stated, [...fields].sort(), `${definition} fields differ from the layout`);
  }
});

test('uses only the keywords that the checker reads', () => {
  assert.deepEqual(unsupportedKeywords(schema), []);
});

const STATE_FIXTURES = ['prod-down.json', 'stale-source.json', 'missing-data.json', 'not-measured.json'];
const PROMISED_MINUTES = { idea: 15, uptime: 3 };

function fixtureSnapshot(name) {
  return JSON.parse(readFixture(name));
}

function minutesBetween(later, earlier) {
  return (Date.parse(later) - Date.parse(earlier)) / 60_000;
}

test('has a fixture for prod down, a stale source, missing data and not measured', () => {
  const present = fixtureNames();
  for (const name of STATE_FIXTURES) {
    assert.ok(present.includes(name), `schema/fixtures/${name} does not exist`);
  }
});

test('accepts the prod-down, stale-source, missing-data and not-measured fixtures', () => {
  for (const name of STATE_FIXTURES) {
    assert.deepEqual(checkSnapshot(schema, readFixture(name)), [], `${name} was refused`);
  }
});

test('shows prod down now in the prod-down fixture, with a last record inside the uptime promise', () => {
  const snapshot = fixtureSnapshot('prod-down.json');
  const prod = snapshot.services[0].uptime['kore-prod'];
  assert.equal(prod.state, 'down');
  assert.notEqual(prod.lastRecord, null, 'prod is down with no last record, so the screen cannot say how fresh the reading is');
  assert.ok(
    minutesBetween(snapshot.generatedAt, prod.lastRecord) <= PROMISED_MINUTES.uptime,
    `the last record of prod is older than the ${PROMISED_MINUTES.uptime}-minute uptime promise`,
  );
});

test('shows a stale source in the stale-source fixture, with an idea asOf older than twice its promise', () => {
  const snapshot = fixtureSnapshot('stale-source.json');
  const ageMinutes = minutesBetween(snapshot.generatedAt, firstIdea(snapshot).asOf);
  assert.ok(
    ageMinutes > 2 * PROMISED_MINUTES.idea,
    `the idea asOf is ${ageMinutes} minutes old, which is not over twice the ${PROMISED_MINUTES.idea}-minute promise`,
  );
});

test('shows missing data as a null last record and an unknown state in the missing-data fixture', () => {
  const prod = fixtureSnapshot('missing-data.json').services[0].uptime['kore-prod'];
  assert.equal(prod.state, 'unknown');
  assert.equal(prod.lastRecord, null);
});

test('shows not measured with no last record and no strip in the not-measured fixture', () => {
  const nonprod = fixtureSnapshot('not-measured.json').services[0].uptime['kore-nonprod'];
  assert.equal(nonprod.state, 'not-measured');
  assert.equal(nonprod.lastRecord, null);
  assert.deepEqual(nonprod.strip, []);
});

test('documents each fixture by name, and says which are refused', () => {
  const readme = readFileSync(readmePath, 'utf8');
  for (const name of fixtureNames()) {
    assert.ok(readme.includes(name), `README does not name ${name}`);
  }
  assert.match(readme, /refused/);
});

const PLAN_FIXTURES = ['plan-undercurrent.json', 'plan-delivery-probe.json'];

test('has a plan fixture for undercurrent and one for delivery-probe', () => {
  const present = fixtureNames();
  for (const name of PLAN_FIXTURES) {
    assert.ok(present.includes(name), `schema/fixtures/${name} does not exist`);
  }
});

test('accepts the plan fixtures of undercurrent and delivery-probe', () => {
  for (const name of PLAN_FIXTURES) {
    assert.deepEqual(checkSnapshot(schema, readFixture(name)), [], `${name} was refused`);
  }
});

test('shows the undercurrent plan with eleven steps, step 0 now, step 1 next and the rest later', () => {
  const [plan] = fixtureSnapshot('plan-undercurrent.json').plans;
  assert.equal(plan.service, 'undercurrent');
  assert.equal(plan.steps.length, 11);
  assert.equal(plan.steps[0].state, 'now');
  assert.equal(plan.steps[1].state, 'next');
  for (const step of plan.steps.slice(2)) {
    assert.equal(step.state, 'later', `step ${step.alias} is ${step.state}, not later`);
  }
});

test('shows the delivery-probe plan with the probe added, the probe run now and the proof on prod next', () => {
  const [plan] = fixtureSnapshot('plan-delivery-probe.json').plans;
  assert.deepEqual(plan.steps.map((step) => [step.title, step.state]), [
    ['Add the probe', 'done'],
    ['Run the probe', 'now'],
    ['Prove it on prod', 'next'],
  ]);
});

test('gives each plan step a subject key of its service, the planstep kind and its step number', () => {
  for (const name of PLAN_FIXTURES) {
    const [plan] = fixtureSnapshot(name).plans;
    plan.steps.forEach((step, index) => {
      const number = String(index).padStart(2, '0');
      assert.equal(step.subjectKey, `${plan.service}:planstep:01HZZZZZZZZZZZZZZZZZZZZZ${number}`);
    });
  }
});

test('keeps lastChange null on every plan step, and blockedCause null on every step that is not blocked', () => {
  for (const name of PLAN_FIXTURES) {
    const [plan] = fixtureSnapshot(name).plans;
    for (const step of plan.steps) {
      assert.equal(step.lastChange, null, `${step.alias} has a lastChange`);
      if (step.state !== 'blocked') {
        assert.equal(step.blockedCause, null, `${step.alias} has a blockedCause but is not blocked`);
      }
    }
  }
});

function examplePlan() {
  return {
    service: 'undercurrent',
    purpose: 'Build the cockpit',
    source: { file: 'infra/plans/24-undercurrent-cockpit.md', version: '1' },
    steps: [
      {
        alias: '5820',
        title: 'Add the plans block to the snapshot schema',
        state: 'now',
        blockedCause: null,
        replaces: null,
        subjectKey: 'undercurrent:planstep:01JZ8Q3K5M7N9P2R4T6V8W0X5D',
        lastChange: null,
        link: null,
        proofLink: null,
      },
    ],
  };
}

function exampleChange(overrides = {}) {
  return {
    subjectKey: 'undercurrent:idea:01JZ8Q3K5M7N9P2R4T6V8W0X2A',
    kind: 'stateChanged',
    before: 'queued',
    after: 'building',
    observedAt: '2026-12-16T08:40:00Z',
    ...overrides,
  };
}

function withPlansAndChanges(mutate) {
  return changed((snapshot) => {
    snapshot.plans = [examplePlan()];
    snapshot.changes = [exampleChange()];
    mutate?.(snapshot);
  });
}

test('accepts a plan whose steps carry the nine step fields', () => {
  assert.deepEqual(checkSnapshot(schema, withPlansAndChanges()), []);
});

test('refuses a plan step that lacks one of its nine fields, including link and proofLink', () => {
  for (const field of LAYOUT.planStep) {
    const errors = checkSnapshot(schema, withPlansAndChanges((snapshot) => {
      delete snapshot.plans[0].steps[0][field];
    }));
    assert.ok(
      errors.some((error) => error.path.endsWith('.plans[0].steps[0]') && error.message.includes(`${field} is required`)),
      `a plan step without ${field} was accepted`,
    );
  }
});

test('refuses a plan step that keeps a dropped field such as asOf', () => {
  const errors = checkSnapshot(schema, withPlansAndChanges((snapshot) => {
    snapshot.plans[0].steps[0].asOf = '2026-12-16T08:55:00Z';
  }));
  assert.ok(errors.some((error) => error.path.endsWith('.steps[0].asOf') && /unknown field/.test(error.message)));
});

test('refuses a plan step state outside done, now, blocked, next and later', () => {
  const errors = checkSnapshot(schema, withPlansAndChanges((snapshot) => {
    snapshot.plans[0].steps[0].state = 'started';
  }));
  assert.equal(errorsAt(errors, '.state').length, 1);
});

test('accepts a change record of the five fields, with before and after null where nothing applies', () => {
  const changes = [
    exampleChange(),
    exampleChange({ kind: 'created', before: null, after: 'queued' }),
  ];
  assert.deepEqual(checkSnapshot(schema, changed((snapshot) => {
    snapshot.changes = changes;
  })), []);
});

test('refuses a change record that carries a field outside its five', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    snapshot.changes = [exampleChange({ note: 'moved' })];
  }));
  assert.ok(errors.some((error) => error.path.endsWith('.changes[0].note') && /unknown field/.test(error.message)));
});

test('refuses a change kind outside created, changed, stateChanged, dropped and replaced', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    snapshot.changes = [exampleChange({ kind: 'renamed' })];
  }));
  assert.equal(errorsAt(errors, '.kind').length, 1);
});

test('gives every fixture schemaVersion 1 and an observedAt equal to its generatedAt', () => {
  for (const name of fixtureNames()) {
    const snapshot = fixtureSnapshot(name);
    assert.equal(snapshot.schemaVersion, 1, `${name} does not have schemaVersion 1`);
    assert.equal(snapshot.observedAt, snapshot.generatedAt, `${name} has an observedAt that differs from its generatedAt`);
  }
});

test('leaves plans empty in every fixture except the two plan fixtures, and changes empty in every fixture', () => {
  for (const name of fixtureNames()) {
    const snapshot = fixtureSnapshot(name);
    if (!PLAN_FIXTURES.includes(name)) {
      assert.deepEqual(snapshot.plans, [], `${name} has plans`);
    }
    assert.deepEqual(snapshot.changes, [], `${name} has changes`);
  }
});

test('refuses a post that lacks schemaVersion or observedAt, and names the missing field', () => {
  for (const field of ['schemaVersion', 'observedAt']) {
    const errors = checkSnapshot(schema, changed((snapshot) => {
      delete snapshot[field];
    }));
    assert.ok(
      errors.some((error) => error.path === '$' && error.message.includes(`${field} is required`)),
      `a post without ${field} was accepted`,
    );
  }
});

test('refuses a post that lacks plans or changes, and names the missing field', () => {
  for (const field of ['plans', 'changes']) {
    const errors = checkSnapshot(schema, changed((snapshot) => {
      delete snapshot[field];
    }));
    assert.ok(
      errors.some((error) => error.path === '$' && error.message.includes(`${field} is required`)),
      `a post without ${field} was accepted`,
    );
  }
});

test('refuses a schemaVersion other than the integer 1', () => {
  const errors = checkSnapshot(schema, changed((snapshot) => {
    snapshot.schemaVersion = 2;
  }));
  assert.ok(errors.some((error) => error.path === '$.schemaVersion' && /not one of 1/.test(error.message)));
});

test('refuses an observedAt with an offset, and accepts one in UTC', () => {
  const withObservedAt = (value) => changed((snapshot) => {
    snapshot.observedAt = value;
  });
  assert.deepEqual(checkSnapshot(schema, withObservedAt('2026-12-16T09:00:00Z')), []);
  assert.ok(
    checkSnapshot(schema, withObservedAt('2026-12-16T10:00:00+01:00'))
      .some((error) => error.path === '$.observedAt' && /does not match/.test(error.message)),
  );
});

function withStepLinks(link, proofLink) {
  return withPlansAndChanges((snapshot) => {
    snapshot.plans[0].steps[0].link = link;
    snapshot.plans[0].steps[0].proofLink = proofLink;
  });
}

test('accepts a plan step whose link and proofLink are GitHub issue or pull URLs, or null', () => {
  const issue = 'https://github.com/corekraft/kore/issues/5820';
  const pull = 'https://github.com/corekraft/undercurrent/pull/65';
  assert.deepEqual(checkSnapshot(schema, withStepLinks(issue, pull)), []);
  assert.deepEqual(checkSnapshot(schema, withStepLinks(null, null)), []);
});

test('refuses a plan step link that is not a GitHub issue or pull URL, in link and in proofLink', () => {
  for (const field of ['link', 'proofLink']) {
    for (const value of ['https://example.com/corekraft/kore/issues/5820', 'https://github.com/corekraft/kore/tree/main']) {
      const errors = checkSnapshot(schema, withPlansAndChanges((snapshot) => {
        snapshot.plans[0].steps[0][field] = value;
      }));
      assert.ok(
        errors.some((error) => error.path.endsWith(`.steps[0].${field}`) && /does not match/.test(error.message)),
        `a plan step ${field} of ${value} was accepted`,
      );
    }
  }
});

test('refuses a plan step link or proofLink longer than 80 characters', () => {
  const long = `https://github.com/corekraft/kore/issues/${'1'.repeat(70)}`;
  assert.ok(long.length > 80);
  for (const field of ['link', 'proofLink']) {
    const errors = checkSnapshot(schema, withPlansAndChanges((snapshot) => {
      snapshot.plans[0].steps[0][field] = long;
    }));
    const overLimit = errorsAt(errors, `.steps[0].${field}`).filter((error) => /over the 80-character limit/.test(error.message));
    assert.equal(overLimit.length, 1, `a ${field} of ${long.length} characters was accepted`);
  }
});

function oneProduct(overrides = {}) {
  return {
    slug: 'flagger',
    name: 'Flagger',
    domains: ['app-flags'],
    lane: { working: 4, blocked: 1, spendTodayUsd: 12.4, asOf: '2026-12-16T08:55:00Z' },
    ...overrides,
  };
}

test('accepts products with a lane, with a null lane and with a null spend, and a service domain', () => {
  const text = changed((snapshot) => {
    snapshot.products = [
      oneProduct(),
      oneProduct({ slug: 'undercurrent', name: 'Undercurrent', lane: null }),
      oneProduct({ slug: 'delivery-probe', name: 'Delivery probe', lane: { working: 0, blocked: 0, spendTodayUsd: null, asOf: '2026-12-16T08:55:00Z' } }),
    ];
    snapshot.services[0].domain = 'undercurrent';
  });
  assert.deepEqual(checkSnapshot(schema, text), []);
});

test('refuses a product name that holds a slash', () => {
  const text = changed((snapshot) => {
    snapshot.products = [oneProduct({ name: '/home/agent' })];
  });
  const errors = errorsAt(checkSnapshot(schema, text), '.products[0].name');
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.match(errors[0].message, /does not match \^\[\^\/\]\+\$/);
});

test('refuses a service domain that is not a slug', () => {
  const text = changed((snapshot) => {
    snapshot.services[0].domain = 'Not A Slug';
  });
  const errors = errorsAt(checkSnapshot(schema, text), '.domain');
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.match(errors[0].message, /does not match/);
});

test('refuses a product field outside its four', () => {
  const text = changed((snapshot) => {
    snapshot.products = [oneProduct({ colour: 'red' })];
  });
  const errors = errorsAt(checkSnapshot(schema, text), '.products[0].colour');
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.match(errors[0].message, /unknown field/);
});

test('refuses a negative spend', () => {
  const text = changed((snapshot) => {
    snapshot.products = [oneProduct({ lane: { working: 4, blocked: 1, spendTodayUsd: -1, asOf: '2026-12-16T08:55:00Z' } })];
  });
  assert.equal(errorsAt(checkSnapshot(schema, text), '.spendTodayUsd').length, 1);
});
