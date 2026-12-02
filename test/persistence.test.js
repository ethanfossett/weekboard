import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase, schema, transaction } from '../src/database.js';
import { openWeekboard } from '../src/weekboard.js';
import { Conflict } from '../src/values.js';
import { billFields, calendarEntry, calendarStep, date, expenseFields, mealsFixture, moneyFixture,
  plansFixture, schedule, workoutSet, workoutStep } from '../test-support/scenarios.js';

function temporaryDatabase(t) {
  const location = mkdtempSync(join(tmpdir(), 'weekboard-tests-'));
  t.after(() => rmSync(location, { recursive: true, force: true }));
  return join(location, 'subfolder', 'weekboard.sqlite');
}

test('opening a database creates its parent and enables foreign key enforcement on each connection', t => {
  const filename = temporaryDatabase(t);
  assert.equal(existsSync(filename), false);
  const db = openDatabase(filename);
  try {
    assert.equal(existsSync(filename), true);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 3000);
    schema(db);
    schema(db);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

test('SQLite rejects invalid foreign keys and impossible meal statuses', t => {
  const db = openDatabase(temporaryDatabase(t));
  try {
    schema(db);
    assert.throws(() => db.prepare(`INSERT INTO expenses(category_id, day, label, amount, notes)
      VALUES (?, ?, ?, ?, ?)`).run(500, date, 'Demo invalid expense', 34, ''), /FOREIGN KEY/);
    assert.throws(() => db.prepare(`INSERT INTO meal_calendar(day, slot, planned, eaten, notes, status)
      VALUES (?, ?, ?, ?, ?, ?)`).run(date, 'lunch', '{}', null, '', 'logged'), /CHECK constraint/);
    assert.throws(() => db.prepare(`INSERT INTO training_sessions(day, title, planned, status, notes)
      VALUES (?, ?, ?, ?, ?)`).run(date, 'Demo invalid workout', 'malformed', 'planned', ''), /CHECK constraint/);
  } finally {
    db.close();
  }
});

test('failed multi-record changes are rolled back and a subsequent write can succeed', t => {
  const db = openDatabase(temporaryDatabase(t));
  try {
    schema(db);
    const category = db.prepare('INSERT INTO categories(name) VALUES (?)');
    assert.throws(() => transaction(db, () => {
      category.run('Demo One');
      category.run('DEMO ONE');
    }), /UNIQUE constraint/);
    assert.deepEqual(db.prepare('SELECT name FROM categories').all(), []);
    const count = transaction(db, () => {
      category.run('Demo one');
      category.run('Demo two');
      return db.prepare('SELECT count(*) AS count FROM categories').get().count;
    });
    assert.equal(count, 2);
  } finally {
    db.close();
  }
});

test('version checks protect changes made from two independent database connections', t => {
  const filename = temporaryDatabase(t);
  const first = openWeekboard(filename);
  const second = openWeekboard(filename);
  try {
    const { home } = moneyFixture(first);
    const id = first.money.saveExpense(expenseFields(home));
    const initial = second.money.getExpense(id);
    first.money.saveExpense(expenseFields(home, { amount: '16.01', version: initial.version }), id);
    assert.throws(() => second.money.removeExpense(id, { version: initial.version }), Conflict);
    const actual = second.money.getExpense(id);
    assert.equal(actual.amount, 1601);
    assert.equal(actual.version, 2);
    second.money.removeExpense(id, { version: actual.version });
    assert.equal(first.money.overview(date, date).totals.expenses, 0);
  } finally {
    second.close();
    first.close();
  }
});

test('all editable record types survive close and reopen without needing demo fixtures', t => {
  const filename = temporaryDatabase(t);
  const first = openWeekboard(filename);
  let expected;
  try {
    const { home } = moneyFixture(first);
    const expense = first.money.saveExpense(expenseFields(home, { label: 'Demo cash expense', amount: '2.17' }));
    const bill = first.money.saveBill(billFields(home, { name: 'Demo saved payment' }));
    first.money.pay(bill, { due: date, paid: date, version: 1, notes: 'Demo paid' });
    const budget = first.budgets.save({ month: '2030-05', category: home, amount: '30' });
    const { breakfast } = mealsFixture(first);
    const meal = calendarEntry(first, breakfast);
    calendarStep(first, meal, 'log-plan');
    const { plan, squat } = plansFixture(first);
    const workout = schedule(first, plan);
    workoutStep(first, workout, 'start');
    workoutSet(first, workout, squat);
    workoutStep(first, workout, 'finish');
    const item = first.checklist.save({ day: date, title: 'Demo finished item', area: 'personal' });
    first.checklist.change(item, { version: 1, action: 'complete' }, date);
    expected = { expense, bill, budget, meal, workout, item, overview: first.overview(date) };
  } finally {
    first.close();
  }
  const reopened = openWeekboard(filename);
  try {
    assert.deepEqual(reopened.overview(date), expected.overview);
    assert.equal(reopened.money.getExpense(expected.expense).amount, 217);
    assert.equal(reopened.money.billHistory(expected.bill)[0].notes, 'Demo paid');
    assert.equal(reopened.budgets.limit(expected.budget).amount, 3000);
    assert.equal(reopened.meals.getEntry(expected.meal).eaten.totals.calories, 152);
    assert.equal(reopened.training.session(expected.workout).status, 'completed');
    assert.equal(reopened.training.sets(expected.workout)[0].load, 1250);
    assert.equal(reopened.checklist.find(expected.item).completed_day, date);
    assert.equal(reopened.register({}, date).totals.total, 1742);
  } finally {
    reopened.close();
  }
});

test('an unrelated table in an existing local database is preserved on initialization', t => {
  const filename = temporaryDatabase(t);
  const original = openDatabase(filename);
  original.exec('CREATE TABLE sample_existing (name TEXT NOT NULL)');
  original.prepare('INSERT INTO sample_existing(name) VALUES (?)').run('Demo saved value');
  original.close();
  const app = openWeekboard(filename);
  try {
    assert.equal(app.overview(date).days.length, 7);
    app.money.saveCategory({ name: 'Demo new value' });
  } finally {
    app.close();
  }
  const inspected = new DatabaseSync(filename, { readOnly: true });
  try {
    assert.equal(inspected.prepare('SELECT name FROM sample_existing').get().name, 'Demo saved value');
    assert.equal(inspected.prepare('SELECT name FROM categories').get().name, 'Demo new value');
  } finally {
    inspected.close();
  }
});
