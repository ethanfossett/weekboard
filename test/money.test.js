import assert from 'node:assert/strict';
import test from 'node:test';
import { Conflict, NotFound, ValidationError } from '../src/values.js';
import { billFields, date, expenseFields, moneyFixture, storeFor } from '../test-support/scenarios.js';

test('categories trim names, disallow duplicate spelling, and order active items first', t => {
  const { money } = storeFor(t);
  const groceries = money.saveCategory({ name: '  Demo groceries  ' });
  const transport = money.saveCategory({ name: 'Demo transport' });
  const home = money.saveCategory({ name: 'Demo home' });
  assert.equal(money.getCategory(groceries).name, 'Demo groceries');
  assert.throws(() => money.saveCategory({ name: 'demo groceries' }), Conflict);
  assert.throws(() => money.saveCategory({ name: '' }), ValidationError);
  money.archiveCategory(home, { version: 1, archived: '1' });
  assert.deepEqual(money.categories().map(item => item.id), [groceries, transport, home]);
  money.archiveCategory(home, { version: 2, archived: '0' });
  assert.deepEqual(money.categories().map(item => item.id), [groceries, home, transport]);
});

test('changing a category rejects stale edits and preserves its existing id', t => {
  const { money } = storeFor(t);
  const category = money.saveCategory({ name: 'Demo food' });
  money.saveCategory({ name: 'Demo pantry', version: 1 }, category);
  assert.throws(() => money.saveCategory({ name: 'Stale name', version: 1 }, category), Conflict);
  assert.throws(() => money.archiveCategory(category, { version: 1, archived: '1' }), Conflict);
  const row = money.getCategory(category);
  assert.equal(row.id, category);
  assert.equal(row.name, 'Demo pantry');
  assert.equal(row.archived, 0);
  assert.equal(row.version, 2);
});

test('referenced archived categories stay visible on existing records and cannot be selected for new ones', t => {
  const app = storeFor(t);
  const { home, food } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  const expense = app.money.saveExpense(expenseFields(home));
  app.money.archiveCategory(home, { archived: '1', version: 1 });
  assert.throws(() => app.money.saveBill(billFields(home)), /archived/);
  assert.throws(() => app.money.saveExpense(expenseFields(home)), /archived/);
  assert.throws(() => app.money.saveExpense(expenseFields(129)), NotFound);
  app.money.saveBill(billFields(home, { amount: '16.00', version: 1 }), bill);
  app.money.saveExpense(expenseFields(home, { amount: '4.40', version: 1 }), expense);
  const board = app.money.overview(date, date);
  assert.equal(board.totals.due, 1600);
  assert.equal(board.totals.expenses, 440);
  assert.equal(board.spent[0].category, 'Demo Home');
  app.money.saveExpense(expenseFields(food, { amount: '4.40', version: 2 }), expense);
  assert.throws(() => app.money.saveExpense(expenseFields(home, { version: 3 }), expense), Conflict);
});

test('upcoming items have stable order and month-end anchors after short months', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const z = app.money.saveBill(billFields(home, { name: 'Z demo', firstDue: '2030-01-31' }));
  const a = app.money.saveBill(billFields(home, { name: 'A demo', firstDue: '2030-02-28', cadence: 'once' }));
  const c = app.money.saveBill(billFields(home, { name: 'C demo', firstDue: '2030-02-21', cadence: 'weekly' }));
  const result = app.money.occurrences('2030-02-28', '2030-03-31');
  assert.deepEqual(result.map(item => [item.due_day, item.bill_id]), [
    ['2030-02-28', a],
    ['2030-02-28', c],
    ['2030-02-28', z],
    ['2030-03-07', c],
    ['2030-03-14', c],
    ['2030-03-21', c],
    ['2030-03-28', c],
    ['2030-03-31', z],
  ]);
  assert.ok(result.every(row => row.paid_day === null));
});

test('reports reject reversed weeks and excessive ranges rather than truncating them', t => {
  const { money } = storeFor(t);
  assert.throws(() => money.occurrences('2030-05-16', '2030-05-15'), ValidationError);
  assert.throws(() => money.occurrences('2030-05-15', '2031-05-16'), ValidationError);
  assert.throws(() => money.occurrences('2030-05-99', '2030-05-31'), ValidationError);
  assert.deepEqual(money.occurrences('2030-05-15', '2031-05-15'), []);
});

test('paid bills show in their due week but spending follows the recorded payment date', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home, { firstDue: '2030-05-19' }));
  app.money.pay(bill, { due: '2030-05-19', paid: '2030-05-20', version: 1, notes: 'Demo paid next week' });
  const due = app.money.overview('2030-05-13', '2030-05-19');
  const paid = app.money.overview('2030-05-20', '2030-05-26');
  assert.deepEqual(due.totals, { due: 0, paid: 0, expenses: 0 });
  assert.equal(due.due.length, 1);
  assert.equal(due.due[0].paid_day, '2030-05-20');
  assert.equal(due.open.length, 0);
  assert.deepEqual(paid.totals, { due: 0, paid: 1525, expenses: 0 });
  assert.equal(paid.paid[0].notes, 'Demo paid next week');
  assert.deepEqual(paid.categories, [['Demo Home', 1525]]);
});

test('a duplicate retry does not add a second payment or overwrite its history', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  app.money.pay(bill, { due: date, paid: date, version: 1, notes: 'First record' });
  app.money.pay(bill, { due: date, paid: date, version: 1, notes: 'Retry' });
  assert.throws(() => app.money.pay(bill, { due: date, paid: '2030-05-16', version: 1 }), /already paid/);
  const rows = app.money.billHistory(bill);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].notes, 'First record');
  assert.equal(rows[0].amount, 1525);
});

test('changing a bill preserves its paid amount and title but updates future occurrences', t => {
  const app = storeFor(t);
  const { home, food } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  app.money.pay(bill, { due: date, paid: date, version: 1 });
  assert.throws(() => app.money.saveBill(billFields(food, { cadence: 'once', version: 1 }), bill),
    /paid occurrences/);
  assert.throws(() => app.money.saveBill(billFields(food, { firstDue: '2030-05-16', version: 1 }), bill),
    /paid occurrences/);
  app.money.saveBill(billFields(food, { name: 'Revised sample bill', amount: '20.60', version: 1 }), bill);
  const rows = app.money.occurrences(date, '2030-06-15');
  assert.deepEqual(rows.map(row => [row.name, row.amount, row.category]), [
    ['Sample bill', 1525, 'Demo Home'],
    ['Revised sample bill', 2060, 'Demo Food'],
  ]);
});

test('archiving leaves recorded history readable and stops unpaid occurrences until restored', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  app.money.pay(bill, { due: date, paid: date, version: 1 });
  app.money.archiveBill(bill, { archived: '1', version: 1 });
  assert.equal(app.money.billHistory(bill).length, 1);
  assert.deepEqual(app.money.occurrences(date, '2030-06-16').map(row => row.due_day), [date]);
  assert.throws(() => app.money.pay(bill, { due: '2030-06-15', paid: '2030-06-15', version: 2 }), Conflict);
  app.money.archiveBill(bill, { archived: '0', version: 2 });
  assert.deepEqual(app.money.occurrences(date, '2030-06-16').map(row => row.due_day), [date, '2030-06-15']);
});

test('a bill payment must use an existing payable due date and current bill version', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  assert.throws(() => app.money.pay(bill, { due: '2030-05-14', paid: date, version: 1 }), Conflict);
  assert.throws(() => app.money.pay(bill, { due: date, paid: '2030-05-32', version: 1 }), ValidationError);
  app.money.saveBill(billFields(home, { amount: '20.20', version: 1 }), bill);
  assert.throws(() => app.money.pay(bill, { due: date, paid: date, version: 1 }), Conflict);
  assert.deepEqual(app.money.billHistory(bill), []);
});

test('expense edits move the amount between chosen weeks and category totals', t => {
  const app = storeFor(t);
  const { home, food } = moneyFixture(app);
  const expense = app.money.saveExpense(expenseFields(home));
  app.money.saveExpense(expenseFields(food, { day: '2030-05-13', amount: '9.21' }));
  assert.deepEqual(app.money.overview('2030-05-13', '2030-05-19').categories, [
    ['Demo Food', 921],
    ['Demo Home', 439],
  ]);
  app.money.saveExpense(expenseFields(food, {
    day: '2030-05-20', version: 1, label: 'Renamed expense', amount: '10.40',
  }), expense);
  assert.equal(app.money.overview('2030-05-13', '2030-05-19').totals.expenses, 921);
  assert.equal(app.money.overview('2030-05-20', '2030-05-26').totals.expenses, 1040);
  assert.equal(app.money.getExpense(expense).label, 'Renamed expense');
});

test('invalid or stale expense mutations leave previously recorded totals intact', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const expense = app.money.saveExpense(expenseFields(home));
  for (const [field, value] of [
    ['label', ''],
    ['amount', '0'],
    ['amount', '-14.00'],
    ['amount', '1.000'],
    ['amount', '99999999'],
    ['day', '2030-04-31'],
    ['notes', 'a'.repeat(501)],
  ]) {
    assert.throws(() => app.money.saveExpense(expenseFields(home, { [field]: value, version: 1 }), expense),
      ValidationError, field);
    assert.equal(app.money.getExpense(expense).version, 1);
  }
  assert.throws(() => app.money.removeExpense(expense, { version: 2 }), Conflict);
  assert.equal(app.money.overview(date, date).totals.expenses, 439);
  app.money.removeExpense(expense, { version: 1 });
  assert.equal(app.money.overview(date, date).totals.expenses, 0);
  assert.throws(() => app.money.getExpense(expense), NotFound);
});

test('transaction register combines expenses and payments and filters by date, type and category', t => {
  const app = storeFor(t);
  const { home, food } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home, { notes: 'Schedule notes never appear in register' }));
  app.money.pay(bill, { due: date, paid: '2030-05-20', version: 1, notes: 'Found in statement' });
  app.money.saveExpense(expenseFields(food, { day: '2030-05-20', amount: '3.55', label: 'Demo Market' }));
  app.money.saveExpense(expenseFields(home, { day: '2030-05-13', amount: '2.10', notes: 'sample supplies' }));
  const originalWeek = app.register({}, date);
  assert.deepEqual(originalWeek.totals, { count: 1, expenses: 210, payments: 0, total: 210 });
  const filters = { from: '2030-05-13', to: '2030-05-20' };
  assert.deepEqual(app.register(filters, date).totals, { count: 3, expenses: 565, payments: 1525, total: 2090 });
  assert.deepEqual(app.register({ ...filters, kind: 'payment', category: String(home) }, date).rows.map(row => [
    row.kind, row.due_day, row.day,
  ]), [['payment', date, '2030-05-20']]);
  assert.equal(app.register({ ...filters, kind: 'payment', category: String(food) }, date).totals.count, 0);
  assert.equal(app.register({ ...filters, q: 'MARKET' }, date).rows[0].title, 'Demo Market');
  assert.equal(app.register({ ...filters, q: 'statement' }, date).rows[0].kind, 'payment');
  assert.equal(app.register({ ...filters, q: 'Schedule notes' }, date).totals.count, 0);
  assert.equal(app.register({ ...filters, q: '%_' }, date).totals.count, 0);
});

test('transaction pagination preserves exact totals and deterministic ordering on the same day', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  for (let index = 1; index <= 43; index++) {
    app.money.saveExpense(expenseFields(home, { label: 'Demo receipt ' + index, amount: '0.01' }));
  }
  const first = app.register({}, date);
  const second = app.register({ page: '2' }, date);
  const last = app.register({ page: '999' }, date);
  assert.equal(first.pages, 3);
  assert.equal(first.rows[0].title, 'Demo receipt 43');
  assert.equal(first.rows.at(-1).title, 'Demo receipt 24');
  assert.equal(second.current, 2);
  assert.equal(second.rows[0].title, 'Demo receipt 23');
  assert.equal(second.rows.at(-1).title, 'Demo receipt 4');
  assert.equal(last.current, 3);
  assert.deepEqual(last.rows.map(item => item.title), ['Demo receipt 3', 'Demo receipt 2', 'Demo receipt 1']);
  assert.deepEqual(first.totals, second.totals);
  assert.deepEqual(second.totals, last.totals);
  assert.equal(last.totals.total, 43);
});

test('invalid register filters produce a user-facing error and empty valid filters show zero totals', t => {
  const app = storeFor(t);
  for (const filters of [
    { from: '2030-05-20', to: '2030-05-19' },
    { from: 'invalid' },
    { category: '0' },
    { category: 'name' },
    { kind: 'refund' },
    { page: '2.5' },
    { page: '0' },
    { q: 'x'.repeat(81) },
  ]) {
    assert.throws(() => app.register(filters, date), ValidationError, JSON.stringify(filters));
  }
  const empty = app.register({ page: '3' }, date);
  assert.equal(empty.current, 1);
  assert.equal(empty.pages, 1);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.totals, { count: 0, total: 0, expenses: 0, payments: 0 });
});

test('monthly budgets track actual cash spending with separate unbudgeted expenses', t => {
  const app = storeFor(t);
  const { home, food } = moneyFixture(app);
  const may = app.budgets.save({ month: '2030-05', category: home, amount: '20.00' });
  const june = app.budgets.save({ month: '2030-06', category: home, amount: '30.00' });
  const bill = app.money.saveBill(billFields(home, { firstDue: '2030-05-31', cadence: 'once' }));
  app.money.pay(bill, { due: '2030-05-31', paid: '2030-06-01', version: 1 });
  app.money.saveExpense(expenseFields(home, { day: '2030-05-31', amount: '25.00' }));
  app.money.saveExpense(expenseFields(food, { amount: '7.25' }));
  const report = app.budgets.month('2030-05');
  assert.deepEqual(report.totals, { spending: 3225, planned: 2000, unbudgeted: 725, budgetedSpending: 2500 });
  assert.deepEqual(report.rows.map(row => [row.id, row.spent]), [[null, 725], [may, 2500]]);
  const later = app.budgets.month('2030-06');
  assert.deepEqual(later.totals, { spending: 1525, planned: 3000, unbudgeted: 0, budgetedSpending: 1525 });
  assert.equal(later.rows[0].id, june);
});

test('limit changes and removal preserve the underlying activity and archived history', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const limit = app.budgets.save({ month: '2030-05', category: home, amount: '20.00' });
  app.money.saveExpense(expenseFields(home));
  assert.throws(() => app.budgets.save({ month: '2030-05', category: home, amount: '23.00' }), Conflict);
  app.money.archiveCategory(home, { version: 1, archived: '1' });
  assert.throws(() => app.budgets.save({ month: '2030-06', category: home, amount: '23.00' }), Conflict);
  app.budgets.save({ amount: '40.01', version: 1, notes: 'New demo limit' }, limit);
  assert.equal(app.budgets.limit(limit).notes, 'New demo limit');
  assert.equal(app.budgets.month('2030-05').rows[0].archived, 1);
  assert.equal(app.budgets.month('2030-05').totals.planned, 4001);
  assert.throws(() => app.budgets.remove(limit, { version: 1 }), Conflict);
  assert.equal(app.budgets.remove(limit, { version: 2 }), '2030-05');
  assert.equal(app.budgets.month('2030-05').totals.unbudgeted, 439);
  assert.equal(app.register({ q: 'Sample expense' }, date).totals.count, 1);
});
