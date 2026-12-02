import assert from 'node:assert/strict';
import test from 'node:test';
import { demoToday, seedDemo } from '../src/demo.js';
import { Conflict, NotFound, ValidationError } from '../src/values.js';
import { billFields, calendarEntry, date, expenseFields, mealsFixture, moneyFixture, plansFixture, schedule,
  storeFor, workoutSet, workoutStep } from '../test-support/scenarios.js';

const newTask = overrides => ({ day: date, title: 'Demo label the food tubs', area: 'home', ...overrides });

test('weekly checklist sorts by date and leaves completed items on their scheduled day', t => {
  const { checklist } = storeFor(t);
  const z = checklist.save(newTask({ title: 'Demo Z item' }));
  const a = checklist.save(newTask({ title: 'Demo A item' }));
  const done = checklist.save(newTask({ title: 'Demo completed item' }));
  const monday = checklist.save(newTask({ title: 'Demo Monday item', day: '2030-05-13' }));
  const nextWeek = checklist.save(newTask({ title: 'Demo next week', day: '2030-05-20' }));
  checklist.change(done, { action: 'complete', version: 1 }, '2030-05-20');
  const selected = checklist.week(date);
  assert.deepEqual([...selected.groups.keys()], [
    '2030-05-13',
    '2030-05-14',
    '2030-05-15',
    '2030-05-16',
    '2030-05-17',
    '2030-05-18',
    '2030-05-19',
  ]);
  assert.deepEqual(selected.groups.get('2030-05-13').map(item => item.id), [monday]);
  assert.deepEqual(selected.groups.get(date).map(item => item.id), [a, z, done]);
  assert.equal(selected.completed, 1);
  assert.equal(selected.count, 4);
  assert.equal(checklist.find(done).completed_day, '2030-05-20');
  assert.deepEqual(checklist.week('2030-05-20').groups.get('2030-05-20').map(item => item.id), [nextWeek]);
});

test('completion requires reopen before edits or removal and refuses stale operations', t => {
  const { checklist } = storeFor(t);
  const task = checklist.save(newTask());
  assert.throws(() => checklist.change(task, { action: 'reopen', version: 1 }, date), Conflict);
  checklist.change(task, { action: 'complete', version: 1 }, date);
  assert.throws(() => checklist.change(task, { action: 'complete', version: 2 }, date), Conflict);
  assert.throws(() => checklist.change(task, { action: 'remove', version: 2 }, date), Conflict);
  assert.throws(() => checklist.save(newTask({ version: 2, title: 'Changed while done' }), task), Conflict);
  assert.throws(() => checklist.change(task, { action: 'reopen', version: 1 }, date), Conflict);
  checklist.change(task, { action: 'reopen', version: 2 }, date);
  checklist.save(newTask({ version: 3, title: ' Revised demo item ', notes: 'Line 1\nLine 2' }), task);
  assert.throws(() => checklist.save(newTask({ version: 3 }), task), Conflict);
  assert.equal(checklist.find(task).title, 'Revised demo item');
  assert.equal(checklist.find(task).notes, 'Line 1\nLine 2');
  assert.equal(checklist.find(task).completed_day, null);
  assert.equal(checklist.change(task, { action: 'remove', version: 4 }, date), date);
  assert.throws(() => checklist.find(task), NotFound);
  assert.equal(checklist.week(date).count, 0);
});

test('checklist input validation does not leave partially written items', t => {
  const { checklist } = storeFor(t);
  for (const override of [
    { day: '2030-02-29' },
    { title: '   ' },
    { title: 'a'.repeat(81) },
    { area: 'office' },
    { notes: 'foo\u0000bar' },
  ]) {
    assert.throws(() => checklist.save(newTask(override)), ValidationError);
  }
  assert.equal(checklist.week(date).count, 0);
  const task = checklist.save(newTask());
  assert.throws(() => checklist.change(task, { version: 1, action: 'other' }, date), ValidationError);
  assert.throws(() => checklist.change(task, { version: 1, action: 'complete' }, '2030-02-29'), ValidationError);
  assert.equal(checklist.find(task).version, 1);
});

test('overview displays items attached to the selected dates and records cross-week mutations', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const { breakfast } = mealsFixture(app);
  const { plan, row } = plansFixture(app);
  const bill = app.money.saveBill(billFields(home));
  const expense = app.money.saveExpense(expenseFields(home));
  const meal = calendarEntry(app, breakfast);
  const workout = schedule(app, plan);
  const task = app.checklist.save(newTask());
  const day = app.overview(date).days.find(item => item.day === date);
  assert.deepEqual(day.bills.map(item => item.bill_id), [bill]);
  assert.deepEqual(day.meals.map(item => item.id), [meal]);
  assert.deepEqual(day.workouts.map(item => item.id), [workout]);
  assert.deepEqual(day.tasks.map(item => item.id), [task]);
  assert.equal(app.overview(date).finance.spent[0].id, expense);
  const otherDate = '2030-05-21';
  app.meals.updateEntry(meal, { action: 'move', day: otherDate, slot: 'dinner', version: 1 });
  app.checklist.save(newTask({ day: otherDate, version: 1 }), task);
  workoutStep(app, workout, 'move', { day: otherDate });
  const previous = app.overview(date).days.find(item => item.day === date);
  assert.equal(previous.meals.length, 0);
  assert.equal(previous.workouts.length, 0);
  assert.equal(previous.tasks.length, 0);
  workoutStep(app, workout, 'start');
  workoutSet(app, workout, row);
  workoutStep(app, workout, 'finish');
  const updated = app.overview(otherDate).days.find(item => item.day === otherDate);
  assert.equal(updated.workouts[0].status, 'completed');
  assert.equal(updated.meals[0].slot, 'dinner');
  assert.equal(updated.tasks[0].id, task);
});

test('a clean repository exposes empty structures rather than requiring sample data', t => {
  const app = storeFor(t);
  const board = app.overview(date);
  assert.equal(board.days.length, 7);
  assert.equal(board.range.from, '2030-05-13');
  for (const item of board.days) {
    assert.deepEqual(item, { day: item.day, bills: [], meals: [], workouts: [], tasks: [] });
  }
  assert.deepEqual(board.finance, {
    due: [],
    paid: [],
    spent: [],
    open: [],
    categories: [],
    totals: { due: 0, paid: 0, expenses: 0 },
  });
  const journal = app.journal(date);
  assert.equal(journal.days.length, 7);
  for (const day of journal.days) assert.deepEqual(day.totals, { calories: 0, protein: 0, carbs: 0, fat: 0 });
});

test('demo starts with usable current and adjacent week fixtures', t => {
  const app = storeFor(t);
  seedDemo(app);
  const board = app.overview(demoToday);
  const current = board.days.find(item => item.day === demoToday);
  assert.equal(demoToday, date);
  assert.equal(board.range.from, '2030-05-13');
  assert.equal(board.days.length, 7);
  assert.equal(current.meals.length, 3);
  assert.equal(current.workouts[0].title, 'Full body B');
  assert.ok(board.days.some(day => day.bills.some(bill => bill.name === 'Demo internet')));
  assert.ok(board.days.some(day => day.tasks.some(task => task.completed_day)));
  assert.equal(app.budgets.month('2030-05').rows.filter(row => row.id !== null).length, 3);
  assert.ok(app.training.sessions('2030-05-06', '2030-05-12').every(session => session.status === 'completed'));
  assert.ok(app.overview('2030-05-22').days.some(day => day.workouts.length));
  assert.ok(app.register({ from: '2030-05-01' }, date).rows.some(row => row.kind === 'payment'));
});
