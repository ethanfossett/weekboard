import assert from 'node:assert/strict';
import test from 'node:test';
import { billFields, calendarEntry, date, expenseFields, httpFixture, issue, mealsFixture, moneyFixture,
  plansFixture, schedule, storeFor, visible, workoutSet, workoutStep } from '../test-support/scenarios.js';

test('day detail uses the selected date for every source and shows workout log totals', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const { breakfast, snack } = mealsFixture(app);
  const { plan, squat, row } = plansFixture(app);
  const nextDay = '2030-05-16';
  const due = app.money.saveBill(billFields(home, { firstDue: date, cadence: 'once' }));
  const paid = app.money.saveBill(billFields(home, { firstDue: '2030-05-14', cadence: 'once', name: 'Demo earlier bill' }));
  app.money.pay(paid, { due: '2030-05-14', paid: date, version: 1 });
  const expense = app.money.saveExpense(expenseFields(home));
  const laterExpense = app.money.saveExpense(expenseFields(home, { day: nextDay }));
  const meal = calendarEntry(app, breakfast, { action: 'log' });
  const laterMeal = calendarEntry(app, snack, { day: nextDay });
  const workout = schedule(app, plan);
  const laterWorkout = schedule(app, plan, { day: nextDay });
  workoutStep(app, workout, 'start');
  workoutSet(app, workout, squat);
  workoutSet(app, workout, row, { load: 0, reps: 4 });
  workoutStep(app, workout, 'finish');
  const task = app.checklist.save({ day: date, title: 'Demo clean cup', area: 'home' });
  const laterTask = app.checklist.save({ day: nextDay, title: 'Demo unpack bag', area: 'personal' });
  const today = app.onDate(date);
  assert.equal(today.date, date);
  assert.deepEqual(today.finance.totals, { due: 1525, paid: 1525, expenses: 439 });
  assert.deepEqual(today.finance.due.map(item => item.bill_id), [due]);
  assert.deepEqual(today.finance.paid.map(item => item.bill_id), [paid]);
  assert.deepEqual(today.finance.spent.map(item => item.id), [expense]);
  assert.deepEqual(today.meals.map(item => item.id), [meal]);
  assert.equal(today.workouts[0].session.id, workout);
  assert.deepEqual(today.workouts[0].totals, { sets: 2, reps: 12, load: 10000 });
  assert.deepEqual(today.tasks.map(item => item.id), [task]);
  const tomorrow = app.onDate(nextDay);
  assert.equal(tomorrow.date, nextDay);
  assert.deepEqual(tomorrow.finance.spent.map(item => item.id), [laterExpense]);
  assert.deepEqual(tomorrow.meals.map(item => item.id), [laterMeal]);
  assert.equal(tomorrow.workouts[0].session.id, laterWorkout);
  assert.deepEqual(tomorrow.workouts[0].totals, { sets: 0, reps: 0, load: 0 });
  assert.deepEqual(tomorrow.tasks.map(item => item.id), [laterTask]);
});

test('the day page is reachable from each week heading and provides date-prefilled actions', async t => {
  const { request } = await httpFixture(t, { demo: true });
  visible(await request('/week'), 'href="/week/day?date=2030-05-15">Wed, May 15');
  const result = await request('/week/day?date=2030-05-15');
  visible(result, '<h1>Wed, May 15, 2030</h1>', 'Sample transit', 'Berry oat bowl', 'Full body B',
    'Refill the workout water bottle', 'href="/week?date=2030-05-15"',
    'href="/money/expenses/new?date=2030-05-15"', 'href="/meals/calendar/new?date=2030-05-15"',
    'href="/training/sessions/new?date=2030-05-15"', 'href="/checklist/new?date=2030-05-15"',
    'href="/week/day?date=2030-05-14"', 'href="/week/day?date=2030-05-16"');
  assert.doesNotMatch(result.body, /Demo internet|Pick meals for the weekend/);
  visible(await request('/week/day?date=2030-05-16'), 'Pick meals for the weekend');
  issue(await request('/week/day?date=noon'), 400, /date/);
});

test('day navigation stops at the date boundaries and default clean views are intelligible', async t => {
  const { request } = await httpFixture(t);
  visible(await request('/week/day'), 'Wed, May 15, 2030', 'No bills are due on this date.',
    'No payments or expenses recorded on this date.', 'No workouts on this date.');
  const first = await request('/week/day?date=1900-01-01');
  visible(first, 'Mon, Jan 1, 1900', 'Next day');
  assert.doesNotMatch(first.body, /Previous day/);
  const last = await request('/week/day?date=2100-12-31');
  visible(last, 'Fri, Dec 31, 2100', 'Previous day');
  assert.doesNotMatch(last.body, /Next day/);
});
