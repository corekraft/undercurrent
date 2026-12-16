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
  root: ['generatedAt', 'services'],
  service: ['name', 'ideas', 'features', 'uptime'],
  idea: ['title', 'flag', 'stage', 'state', 'blocked', 'moneyAsk', 'asOf'],
  blocked: ['cause', 'sinceHours'],
  feature: ['name', 'group', 'cells', 'asOf'],
  cell: ['cell', 'since', 'reason'],
  uptime: ['state', 'lastRecord', 'strip', 'worstDay', 'deploys', 'asOf'],
  stripDay: ['date', 'upMinutes', 'downMinutes'],
  worstDay: ['date', 'downMinutes'],
  deploys: ['count', 'downNear'],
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

test('documents each fixture by name, and says which are refused', () => {
  const readme = readFileSync(readmePath, 'utf8');
  for (const name of fixtureNames()) {
    assert.ok(readme.includes(name), `README does not name ${name}`);
  }
  assert.match(readme, /refused/);
});
