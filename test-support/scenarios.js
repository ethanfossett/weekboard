import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openWeekboard } from '../src/weekboard.js';
import { createWeekboardServer } from '../src/server.js';

export const date = '2030-05-15';

export function storeFor(t) {
  const app = openWeekboard();
  t.after(() => app.close());
  return app;
}

export function moneyFixture(app) {
  const home = app.money.saveCategory({ name: 'Demo Home' });
  const food = app.money.saveCategory({ name: 'Demo Food' });
  return { home, food };
}

export function billFields(category, overrides = {}) {
  return {
    category,
    name: 'Sample bill',
    amount: '15.25',
    firstDue: '2030-05-15',
    cadence: 'monthly',
    ...overrides,
  };
}

export function expenseFields(category, overrides = {}) {
  return {
    category,
    label: 'Sample expense',
    day: date,
    amount: '4.39',
    ...overrides,
  };
}

export function foodFields(overrides = {}) {
  return {
    name: 'Sample oats',
    serving: 'One sample cup',
    calories: '101',
    protein: '5.55',
    carbs: '24.36',
    fat: '2.18',
    ...overrides,
  };
}

export function mealsFixture(app) {
  const first = app.meals.saveFood(foodFields());
  const second = app.meals.saveFood(foodFields({
    name: 'Sample fruit',
    calories: '43',
    protein: '0.25',
    carbs: '9.50',
    fat: '0.01',
  }));
  const breakfast = app.meals.saveMeal({ name: 'Demo breakfast' });
  const snack = app.meals.saveMeal({ name: 'Demo snack' });
  app.meals.changeMeal(breakfast, { action: 'add', version: 1, food: first, quantity: '1.50' });
  app.meals.changeMeal(snack, { action: 'add', version: 1, food: second, quantity: '2.25' });
  return { first, second, breakfast, snack };
}

export function plansFixture(app) {
  const squat = app.training.saveExercise({ name: 'Demo squat', equipment: 'Dumbbell' });
  const row = app.training.saveExercise({ name: 'Demo row', equipment: 'Band' });
  const step = app.training.saveExercise({ name: 'Demo step-up' });
  const plan = app.training.saveRoutine({ name: 'Demo full body' });
  app.training.changeRoutine(plan, { action: 'add', version: 1, exercise: squat, sets: '3', reps: '8', load: '12.50' });
  app.training.changeRoutine(plan, { action: 'add', version: 2, exercise: row, sets: '3', reps: '10', load: '0' });
  return { squat, row, step, plan };
}

export function schedule(app, plan, overrides = {}) {
  return app.training.schedule({ day: date, routine: plan, ...overrides });
}

export function workoutStep(app, session, action, overrides = {}) {
  const version = app.training.session(session).version;
  return app.training.changeSession(session, { action, version, ...overrides });
}

export function workoutSet(app, session, exercise, overrides = {}) {
  const version = app.training.session(session).version;
  return app.training.addSet(session, { exercise, version, reps: '8', load: '12.50', ...overrides });
}

export function calendarEntry(app, meal, overrides = {}) {
  return app.meals.addEntry({ day: date, slot: 'breakfast', action: 'plan', source: 'meal', meal, ...overrides });
}

export function calendarStep(app, entry, action, overrides = {}) {
  const version = app.meals.getEntry(entry).version;
  return app.meals.updateEntry(entry, { action, version, ...overrides });
}

export async function httpFixture(t, options = {}) {
  const errors = [];
  const server = createWeekboardServer({
    clock: () => new Date(2030, 4, 15, 12),
    onError: error => errors.push(error),
    ...options,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const finished = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await finished;
    assert.deepEqual(errors, []);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function request(path, init = {}) {
    const response = await fetch(base + path, { redirect: 'manual', ...init });
    return {
      status: response.status,
      headers: response.headers,
      location: response.headers.get('location'),
      body: await response.text(),
    };
  }
  const submit = (path, fields, headers = {}) => request(path, {
    method: 'POST',
    headers: { Origin: base, ...headers },
    body: new URLSearchParams(fields),
  });
  return { base, request, submit };
}

export function redirected(result, path) {
  assert.equal(result.status, 303, result.body.slice(0, 300));
  assert.equal(result.location, path);
}

export function visible(result, ...needles) {
  assert.equal(result.status, 200, result.body.slice(0, 300));
  for (const needle of needles) assert.ok(result.body.includes(needle), 'Missing page content: ' + needle);
}

export function issue(result, code, message) {
  assert.equal(result.status, code, result.body.slice(0, 300));
  assert.match(result.body, message);
  assert.match(result.body, /role="alert"/);
}
