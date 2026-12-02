import assert from 'node:assert/strict';
import test from 'node:test';
import { nutritionTotal } from '../src/meals.js';
import { Conflict, NotFound, ValidationError } from '../src/values.js';
import { calendarEntry, calendarStep, date, foodFields, mealsFixture, storeFor } from '../test-support/scenarios.js';

test('nutrition uses selected serving sizes and rounds contributions consistently', () => {
  const sample = [
    { calories: 101, protein: 555, carbs: 2436, fat: 218, quantity: 150 },
    { calories: 43, protein: 25, carbs: 950, fat: 1, quantity: 225 },
  ];
  assert.deepEqual(nutritionTotal(sample), { calories: 249, protein: 889, carbs: 5792, fat: 329 });
  assert.deepEqual(nutritionTotal([]), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  assert.deepEqual(nutritionTotal([
    { calories: 100, protein: 1, carbs: 1, fat: 1, quantity: 50 },
    { calories: 100, protein: 1, carbs: 1, fat: 1, quantity: 50 },
  ]), { calories: 100, protein: 2, carbs: 2, fat: 2 });
});

test('food library validates units and does not partially save invalid changes', t => {
  const { meals } = storeFor(t);
  const number = meals.saveFood(foodFields({ name: ' Sample oats ' }));
  const registered = meals.getFood(number);
  assert.equal(registered.name, 'Sample oats');
  assert.equal(registered.calories, 101);
  assert.equal(registered.protein, 555);
  assert.equal(registered.carbs, 2436);
  assert.equal(registered.fat, 218);
  for (const overrides of [
    { serving: '' },
    { serving: 'x'.repeat(49) },
    { calories: '-1' },
    { calories: '1.5' },
    { calories: '10001' },
    { protein: '-0.2' },
    { carbs: '0.002' },
    { carbs: '1000.01' },
    { fat: 'not measured' },
  ]) {
    assert.throws(() => meals.saveFood(foodFields({ version: 1, ...overrides }), number), ValidationError);
    assert.deepEqual(meals.getFood(number), registered);
  }
});

test('food and meal names are unique within each library and separate between libraries', t => {
  const { meals } = storeFor(t);
  const food = meals.saveFood(foodFields({ name: 'Sample bowl' }));
  const meal = meals.saveMeal({ name: 'Sample bowl' });
  assert.throws(() => meals.saveFood(foodFields({ name: 'SAMPLE BOWL' })), Conflict);
  assert.throws(() => meals.saveMeal({ name: 'sample bowl' }), Conflict);
  meals.saveFood(foodFields({ name: 'SAMPLE BOWL', version: 1 }), food);
  meals.saveMeal({ name: 'SAMPLE BOWL', notes: 'Demo name update', version: 1 }, meal);
  assert.equal(meals.getFood(food).name, 'SAMPLE BOWL');
  assert.equal(meals.getMeal(meal).notes, 'Demo name update');
  assert.throws(() => meals.saveMeal({ name: 'Demo stale', version: 1 }, meal), Conflict);
});

test('recipe ingredients have independent serving sizes and reject duplicates and stale edits', t => {
  const app = storeFor(t);
  const { first, second, breakfast } = mealsFixture(app);
  const { meals } = app;
  const original = meals.mealItems(breakfast);
  assert.equal(original.length, 1);
  assert.equal(original[0].quantity, 150);
  assert.throws(() => meals.changeMeal(breakfast, {
    action: 'add', version: 2, food: first, quantity: '1',
  }), /already in the meal/);
  assert.throws(() => meals.changeMeal(breakfast, {
    action: 'add', version: 1, food: second, quantity: '1',
  }), Conflict);
  meals.changeMeal(breakfast, { action: 'add', version: 2, food: second, quantity: '0.25' });
  const added = meals.mealItems(breakfast);
  assert.deepEqual(added.map(item => [item.food_id, item.quantity]), [[first, 150], [second, 25]]);
  meals.changeMeal(breakfast, { action: 'update', version: 3, member: added[1].id, quantity: '0.75' });
  assert.equal(meals.mealItems(breakfast)[1].quantity, 75);
  meals.changeMeal(breakfast, { action: 'remove', version: 4, member: added[0].id });
  assert.deepEqual(meals.mealItems(breakfast).map(item => item.food_id), [second]);
});

test('an ingredient id from a different saved meal cannot be changed', t => {
  const app = storeFor(t);
  const { breakfast, snack } = mealsFixture(app);
  const member = app.meals.mealItems(snack)[0].id;
  for (const action of ['update', 'remove']) {
    assert.throws(() => app.meals.changeMeal(breakfast, { action, member, version: 2, quantity: 4 }), NotFound);
  }
  assert.equal(app.meals.getMeal(breakfast).version, 2);
  assert.equal(app.meals.mealItems(snack)[0].quantity, 225);
});

test('logged and planned meals preserve their original portions and nutrient values', t => {
  const app = storeFor(t);
  const { first, breakfast } = mealsFixture(app);
  const planned = calendarEntry(app, breakfast);
  const old = calendarEntry(app, breakfast, { action: 'log' });
  const firstMember = app.meals.mealItems(breakfast)[0].id;
  app.meals.saveFood(foodFields({ name: 'Demo revised oats', calories: '80', version: 1 }), first);
  app.meals.changeMeal(breakfast, { action: 'update', version: 2, member: firstMember, quantity: '1.25' });
  app.meals.saveMeal({ name: 'Updated breakfast', version: 3 }, breakfast);
  calendarStep(app, planned, 'log-plan');
  const recent = calendarEntry(app, breakfast, { action: 'log' });
  const existing = app.meals.getEntry(old);
  const matching = app.meals.getEntry(planned);
  const latest = app.meals.getEntry(recent);
  assert.equal(existing.eaten.name, 'Demo breakfast');
  assert.equal(existing.eaten.items[0].name, 'Sample oats');
  assert.deepEqual(matching.eaten, matching.planned);
  assert.deepEqual(existing.eaten.totals, matching.eaten.totals);
  assert.equal(existing.eaten.totals.calories, 152);
  assert.equal(latest.eaten.name, 'Updated breakfast');
  assert.equal(latest.eaten.items[0].name, 'Demo revised oats');
  assert.equal(latest.eaten.totals.calories, 100);
});

test('the actual meal can differ from the plan and journal totals sum only logged food', t => {
  const app = storeFor(t);
  const { first, breakfast, snack } = mealsFixture(app);
  const replaced = calendarEntry(app, breakfast);
  calendarStep(app, replaced, 'log-other', { meal: snack });
  const planned = calendarEntry(app, breakfast, { slot: 'lunch' });
  const skipped = calendarEntry(app, breakfast, { slot: 'dinner' });
  calendarStep(app, skipped, 'skip');
  const food = calendarEntry(app, undefined, {
    slot: 'snack', action: 'log', source: 'food', food: first, quantity: '0.5',
  });
  const actual = app.meals.getEntry(replaced);
  assert.equal(actual.status, 'logged');
  assert.equal(actual.planned.name, 'Demo breakfast');
  assert.equal(actual.eaten.name, 'Demo snack');
  assert.equal(actual.eaten.totals.calories, 97);
  assert.equal(app.meals.getEntry(food).eaten.totals.calories, 51);
  assert.equal(app.meals.getEntry(planned).eaten, null);
  assert.equal(app.meals.getEntry(skipped).eaten, null);
  const entry = app.journal(date).days.find(item => item.date === date);
  assert.equal(entry.rows.length, 4);
  assert.deepEqual(entry.totals, { calories: 148, protein: 334, carbs: 3356, fat: 111 });
});

test('meal plans can be moved, skipped and restored without changing logged entries', t => {
  const app = storeFor(t);
  const { breakfast } = mealsFixture(app);
  const record = calendarEntry(app, breakfast);
  calendarStep(app, record, 'move', { day: '2030-05-20', slot: 'snack' });
  assert.deepEqual(app.meals.calendar('2030-05-13', '2030-05-19'), []);
  const moved = app.meals.getEntry(record);
  assert.equal(moved.day, '2030-05-20');
  assert.equal(moved.slot, 'snack');
  calendarStep(app, record, 'skip');
  assert.throws(() => calendarStep(app, record, 'log-plan'), Conflict);
  calendarStep(app, record, 'restore');
  calendarStep(app, record, 'log-plan');
  assert.throws(() => calendarStep(app, record, 'skip'), Conflict);
  assert.throws(() => calendarStep(app, record, 'move', { day: date, slot: 'lunch' }), Conflict);
  calendarStep(app, record, 'notes', { notes: 'Demo logged observation' });
  assert.equal(app.meals.getEntry(record).notes, 'Demo logged observation');
});

test('calendar ordering keeps meal times consistent and retains same-slot entries', t => {
  const app = storeFor(t);
  const { breakfast } = mealsFixture(app);
  const records = {};
  for (const slot of ['dinner', 'snack', 'breakfast', 'lunch']) {
    records[slot] = calendarEntry(app, breakfast, { slot });
  }
  const secondBreakfast = calendarEntry(app, breakfast, { slot: 'breakfast' });
  assert.deepEqual(app.meals.calendar(date, date).map(row => row.id), [
    records.breakfast,
    secondBreakfast,
    records.lunch,
    records.dinner,
    records.snack,
  ]);
});

test('archive prevents new entries and still allows logging a previously scheduled meal', t => {
  const app = storeFor(t);
  const { first, breakfast } = mealsFixture(app);
  const prior = calendarEntry(app, breakfast);
  app.meals.archiveFood(first, { archived: '1', version: 1 });
  assert.throws(() => calendarEntry(app, breakfast), /archived foods/);
  assert.throws(() => calendarEntry(app, undefined, {
    source: 'food', food: first, action: 'log', quantity: '1',
  }), /active food/);
  app.meals.changeMeal(breakfast, { action: 'archive', version: 2 });
  assert.throws(() => calendarEntry(app, breakfast), /active saved meal/);
  assert.throws(() => app.meals.changeMeal(breakfast, {
    action: 'add', version: 3, food: first, quantity: '1',
  }), /Restore this meal/);
  calendarStep(app, prior, 'log-plan');
  assert.equal(app.meals.getEntry(prior).eaten.totals.calories, 152);
  app.meals.archiveFood(first, { archived: '0', version: 2 });
  app.meals.changeMeal(breakfast, { action: 'restore', version: 3 });
  assert.ok(calendarEntry(app, breakfast));
});

test('invalid meal creation choices leave no new calendar entries', t => {
  const app = storeFor(t);
  const { first, breakfast } = mealsFixture(app);
  const emptyMeal = app.meals.saveMeal({ name: 'Empty demo plate' });
  const checks = [
    [{ day: '2030-05-32' }, ValidationError],
    [{ slot: 'brunch' }, ValidationError],
    [{ action: 'delete' }, ValidationError],
    [{ source: 'other' }, ValidationError],
    [{ source: 'food', food: first, quantity: '1' }, /saved meal to plan/],
    [{ source: 'food', food: first, action: 'log', quantity: '0' }, ValidationError],
    [{ source: 'food', food: first, action: 'log', quantity: '101' }, ValidationError],
    [{ meal: emptyMeal }, /at least one food/],
    [{ meal: 999 }, NotFound],
  ];
  for (const [overrides, error] of checks) {
    assert.throws(() => calendarEntry(app, breakfast, overrides), error);
    assert.deepEqual(app.meals.calendar(date, date), []);
  }
});

test('meal journal respects week boundaries and returns zero for days with no recorded servings', t => {
  const app = storeFor(t);
  const { breakfast } = mealsFixture(app);
  const first = calendarEntry(app, breakfast, { day: '2030-05-13', action: 'log' });
  const last = calendarEntry(app, breakfast, { day: '2030-05-19', action: 'log' });
  const next = calendarEntry(app, breakfast, { day: '2030-05-20', action: 'log' });
  const week = app.journal(date);
  assert.equal(week.days[0].rows[0].id, first);
  assert.equal(week.days[6].rows[0].id, last);
  assert.equal(week.days[6].totals.calories, 152);
  assert.deepEqual(week.days[4].totals, { calories: 0, protein: 0, carbs: 0, fat: 0 });
  assert.equal(app.journal('2030-05-20').days[0].rows[0].id, next);
});

test('a failed meal replacement keeps the planned record available for a retry', t => {
  const app = storeFor(t);
  const { breakfast, snack, second } = mealsFixture(app);
  const entry = calendarEntry(app, breakfast);
  app.meals.archiveFood(second, { archived: '1', version: 1 });
  assert.throws(() => calendarStep(app, entry, 'log-other', { meal: snack }), Conflict);
  const pending = app.meals.getEntry(entry);
  assert.equal(pending.status, 'planned');
  assert.equal(pending.version, 1);
  assert.equal(pending.eaten, null);
  calendarStep(app, entry, 'log-plan');
  assert.throws(() => app.meals.updateEntry(entry, { action: 'notes', version: 1, notes: 'Stale note' }), Conflict);
});
