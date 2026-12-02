import assert from 'node:assert/strict';
import test from 'node:test';
import { Conflict, NotFound, ValidationError } from '../src/values.js';
import { calendarEntry, date, foodFields, httpFixture, issue, mealsFixture, redirected, storeFor, visible } from '../test-support/scenarios.js';

const fields = overrides => ({
  start: date,
  calories: '2000',
  protein: '120.55',
  carbs: '240.15',
  fat: '60.05',
  notes: 'Fictional personal targets',
  ...overrides,
});

test('targets accept distinct daily effective dates and return their fixed precision values', t => {
  const { goals } = storeFor(t);
  const launch = goals.save(fields());
  const future = goals.save(fields({ start: '2030-05-18', calories: '2100' }));
  assert.equal(goals.active('2030-05-14'), null);
  assert.equal(goals.active(date).id, launch);
  assert.equal(goals.active('2030-05-17').id, launch);
  assert.equal(goals.active('2030-05-18').id, future);
  assert.equal(goals.active('2030-06-15').id, future);
  assert.equal(goals.get(launch).calories, 2000);
  assert.equal(goals.get(launch).protein, 12055);
  assert.equal(goals.get(launch).carbs, 24015);
  assert.equal(goals.get(launch).fat, 6005);
  assert.equal(goals.get(launch).notes, 'Fictional personal targets');
  assert.deepEqual(goals.list().map(item => item.id), [future, launch]);
});

test('the meal journal applies midweek changes without modifying recorded meals', t => {
  const app = storeFor(t);
  const { breakfast } = mealsFixture(app);
  const morning = calendarEntry(app, breakfast, { day: '2030-05-13', action: 'log' });
  const later = calendarEntry(app, breakfast, { day: '2030-05-18', action: 'log' });
  const first = app.goals.save(fields({ start: '2030-05-11', calories: '1700' }));
  const second = app.goals.save(fields({ start: '2030-05-16', calories: '1800' }));
  const third = app.goals.save(fields({ start: '2030-05-19', calories: '1900' }));
  const journal = app.journal(date);
  assert.deepEqual(journal.days.map(row => [row.date, row.goal.id, row.totals.calories]), [
    ['2030-05-13', first, 152],
    ['2030-05-14', first, 0],
    ['2030-05-15', first, 0],
    ['2030-05-16', second, 0],
    ['2030-05-17', second, 0],
    ['2030-05-18', second, 152],
    ['2030-05-19', third, 0],
  ]);
  assert.equal(journal.days[0].rows[0].id, morning);
  assert.equal(journal.days[5].rows[0].id, later);
  assert.equal(app.journal('2030-05-20').days[0].goal.id, third);
  app.goals.remove(second, { version: 1 });
  assert.equal(app.journal(date).days[5].goal.id, first);
  assert.equal(app.meals.getEntry(later).eaten.totals.calories, 152);
});

test('target edits update effective dates and safely reject collisions and stale forms', t => {
  const { goals } = storeFor(t);
  const prior = goals.save(fields({ start: '2030-05-10' }));
  const current = goals.save(fields({ start: '2030-05-12' }));
  assert.throws(() => goals.save(fields({ start: '2030-05-10' })), Conflict);
  assert.throws(() => goals.save(fields({ start: '2030-05-10', version: 1 }), current), Conflict);
  goals.save(fields({ start: '2030-05-20', version: 1 }), current);
  assert.throws(() => goals.save(fields({ version: 1 }), current), Conflict);
  assert.throws(() => goals.remove(current, { version: 1 }), Conflict);
  assert.equal(goals.active(date).id, prior);
  assert.equal(goals.active('2030-05-20').id, current);
  goals.remove(current, { version: 2 });
  assert.throws(() => goals.get(current), NotFound);
  assert.equal(goals.active('2030-05-20').id, prior);
});

test('numerical targets reject invalid forms and keep earlier records', t => {
  const { goals } = storeFor(t);
  const target = goals.save(fields({ protein: '0', carbs: '0', fat: '0' }));
  assert.equal(goals.get(target).fat, 0);
  for (const input of [
    { calories: '0' },
    { calories: '10001' },
    { calories: '1200.1' },
    { protein: '-0.1' },
    { carbs: '12.888' },
    { fat: '1000.01' },
    { start: '2030-02-29' },
    { notes: 'x'.repeat(501) },
  ]) {
    assert.throws(() => goals.save(fields({ version: 1, ...input }), target), ValidationError);
    assert.equal(goals.get(target).version, 1);
  }
  assert.equal(goals.byDay([]).size, 0);
});

test('nutrition screen shows logged amounts against saved targets and supports editing and removal', async t => {
  const { request, submit } = await httpFixture(t);
  visible(await request('/meals/targets'), 'No daily targets saved.');
  visible(await request('/meals/targets/new?date=2030-05-16'), 'value="2030-05-16"', 'Set your own daily amounts');
  redirected(await submit('/meals/targets/new', fields({ calories: 100, protein: '5.00', fat: '2.18' })),
    '/meals/targets/1?done=created');
  redirected(await submit('/meals/foods/new', foodFields()), '/meals/foods/1?done=created');
  redirected(await submit('/meals/calendar/new', {
    day: date, slot: 'snack', source: 'food', action: 'log', food: 1, quantity: 1,
  }), '/meals/calendar/1?done=created');
  visible(await request('/meals'), '101 kcal / 100 kcal', '1 kcal above', '0.55 g above', 'At target');
  visible(await request('/meals/targets'), 'Fictional personal targets', 'Current', 'Wed, May 15, 2030');
  issue(await submit('/meals/targets/new', fields()), 409, /already starts/);
  redirected(await submit('/meals/targets/1', fields({ calories: 200, version: 1 })),
    '/meals/targets/1?done=saved');
  visible(await request('/meals'), '101 kcal / 200 kcal', '99 kcal remaining');
  issue(await submit('/meals/targets/1/remove', { version: 1 }), 409, /record changed/);
  redirected(await submit('/meals/targets/1/remove', { version: 2 }), '/meals/targets?done=targetRemoved');
  visible(await request('/meals'), 'Logged: 101 kcal');
  visible(await request('/meals/targets?done=targetRemoved'), 'Nutrition target removed.');
});
