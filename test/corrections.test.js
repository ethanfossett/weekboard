import assert from 'node:assert/strict';
import test from 'node:test';
import { Conflict, NotFound, ValidationError } from '../src/values.js';
import { billFields, calendarEntry, calendarStep, date, expenseFields, httpFixture, issue, mealsFixture,
  moneyFixture, plansFixture, redirected, schedule, storeFor, visible, workoutSet, workoutStep } from '../test-support/scenarios.js';

test('correcting a payment moves cash spending while the expected bill schedule remains fixed', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home, { firstDue: '2030-05-31', amount: '20.00' }));
  app.money.pay(bill, { due: '2030-05-31', paid: '2030-05-31', amount: '18.00', version: 1 });
  app.budgets.save({ month: '2030-05', category: home, amount: '30.00' });
  app.budgets.save({ month: '2030-06', category: home, amount: '25.00' });
  app.money.saveExpense(expenseFields(home, { day: '2030-05-31', amount: '10.00' }));
  assert.equal(app.money.getPayment(bill, '2030-05-31').amount, 1800);
  assert.equal(app.budgets.month('2030-05').totals.budgetedSpending, 2800);
  app.money.correctPayment(bill, '2030-05-31', {
    version: 1,
    paid: '2030-06-01',
    amount: '18.50',
    notes: 'Fictional correction to amount posted',
  });
  const expected = app.money.occurrences('2030-05-31', '2030-06-30');
  assert.deepEqual(expected.map(item => [item.due_day, item.paid_day, item.amount]), [
    ['2030-05-31', '2030-06-01', 1850],
    ['2030-06-30', null, 2000],
  ]);
  assert.equal(app.budgets.month('2030-05').totals.budgetedSpending, 1000);
  assert.equal(app.budgets.month('2030-06').totals.budgetedSpending, 1850);
  const payments = app.register({ from: '2030-05-01', to: '2030-06-30', kind: 'payment' }, date);
  assert.equal(payments.rows[0].notes, 'Fictional correction to amount posted');
  assert.equal(payments.totals.total, 1850);
});

test('payment corrections are isolated per occurrence and work for an archived bill', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  for (const due of [date, '2030-06-15']) {
    app.money.pay(bill, { due, paid: due, version: 1 });
  }
  app.money.archiveBill(bill, { archived: '1', version: 1 });
  const original = app.money.getPayment(bill, '2030-06-15');
  const fields = { version: 1, paid: '2030-05-16', amount: '10.20', notes: 'Demo reconciled' };
  app.money.correctPayment(bill, date, fields);
  assert.throws(() => app.money.correctPayment(bill, date, fields), Conflict);
  assert.throws(() => app.money.correctPayment(bill, '2030-07-15', fields), NotFound);
  assert.throws(() => app.money.correctPayment(bill, '2030-05-40', fields), ValidationError);
  const edited = app.money.getPayment(bill, date);
  assert.equal(edited.version, 2);
  assert.equal(edited.amount, 1020);
  assert.equal(edited.paid_day, '2030-05-16');
  assert.deepEqual(app.money.getPayment(bill, '2030-06-15'), original);
  assert.deepEqual(app.money.billHistory(bill).map(item => item.due_day), ['2030-06-15', date]);
});

test('explicit paid amounts are validated and payment retries avoid treating a changed amount as a correction', t => {
  const app = storeFor(t);
  const { home } = moneyFixture(app);
  const bill = app.money.saveBill(billFields(home));
  const fields = { due: date, paid: date, version: 1 };
  assert.throws(() => app.money.pay(bill, { ...fields, amount: '0' }), ValidationError);
  assert.throws(() => app.money.pay(bill, { ...fields, amount: '1.123' }), ValidationError);
  assert.equal(app.money.billHistory(bill).length, 0);
  app.money.pay(bill, { ...fields, amount: '2.50' });
  app.money.pay(bill, { ...fields, amount: '2.50' });
  assert.throws(() => app.money.pay(bill, { ...fields, amount: '10.00' }), Conflict);
  assert.throws(() => app.money.correctPayment(bill, date, {
    ...fields, amount: '0', paid: '2030-05-16',
  }), ValidationError);
  assert.equal(app.money.getPayment(bill, date).amount, 250);
  assert.equal(app.money.getPayment(bill, date).paid_day, date);
  assert.equal(app.money.billHistory(bill).length, 1);
});

test('payment correction page is linked from the bill and register and recalculates budget results', async t => {
  const { request, submit } = await httpFixture(t, { demo: true });
  const payment = '/money/bills/1/payments/2030-05-01';
  visible(await request('/money/bills/1?due=2030-05-01'), 'View or correct payment', 'href="' + payment + '"');
  visible(await request('/money/transactions?from=2030-05-01&kind=payment'), 'href="' + payment + '"', '$820.00');
  visible(await request(payment), 'Bill payment', 'Sample apartment rent', '820.00');
  issue(await request('/money/bills/1/payments/2030-05-31'), 404, /Bill payment not found/);
  issue(await request('/money/bills/1/payments/2030-05-99'), 400, /valid calendar date/);
  redirected(await submit(payment, { paid: '2030-05-16', amount: '800.25', notes: 'Demo bank entry', version: 1 }),
    payment + '?done=saved');
  visible(await request('/money/transactions?kind=payment'), '$800.25', 'Demo bank entry');
  visible(await request('/money/budgets'), 'Home', '$812.75', '$87.25');
  issue(await submit(payment, { paid: date, amount: '10.05', version: 1 }), 409, /record changed/);
});

test('a log correction can retain the old snapshot or replace it with a saved meal', t => {
  const app = storeFor(t);
  const { breakfast, snack } = mealsFixture(app);
  const entry = calendarEntry(app, breakfast);
  calendarStep(app, entry, 'log-plan');
  const old = app.meals.getEntry(entry);
  calendarStep(app, entry, 'correct', { source: 'original', day: date, slot: 'lunch' });
  const changed = app.meals.getEntry(entry);
  assert.equal(changed.slot, 'lunch');
  assert.deepEqual(changed.eaten, old.eaten);
  assert.deepEqual(changed.planned, old.planned);
  calendarStep(app, entry, 'correct', { source: 'meal', meal: snack, day: date, slot: 'lunch' });
  const latest = app.meals.getEntry(entry);
  assert.equal(latest.eaten.name, 'Demo snack');
  assert.equal(latest.eaten.totals.calories, 97);
  assert.deepEqual(latest.planned, old.planned);
  assert.equal(app.journal(date).days.find(day => day.date === date).totals.calories, 97);
});

test('undoing a logged plan preserves the original plan and keeps totals accurate after relogging', t => {
  const app = storeFor(t);
  const { breakfast, snack, second } = mealsFixture(app);
  const entry = calendarEntry(app, breakfast, { notes: 'Demo plan note' });
  assert.throws(() => calendarStep(app, entry, 'undo-log'), Conflict);
  calendarStep(app, entry, 'log-other', { meal: snack });
  calendarStep(app, entry, 'correct', { day: date, slot: 'lunch', source: 'food', food: second, quantity: '1.5' });
  assert.equal(app.meals.getEntry(entry).eaten.name, 'Sample fruit');
  const result = calendarStep(app, entry, 'undo-log');
  assert.deepEqual(result, { removed: false, date });
  const restored = app.meals.getEntry(entry);
  assert.equal(restored.status, 'planned');
  assert.equal(restored.eaten, null);
  assert.equal(restored.planned.name, 'Demo breakfast');
  assert.equal(restored.notes, 'Demo plan note');
  assert.equal(app.journal(date).days.find(day => day.date === date).totals.calories, 0);
  calendarStep(app, entry, 'log-plan');
  assert.equal(app.meals.getEntry(entry).eaten.totals.calories, 152);
});

test('failed corrections keep the correct log date, snapshot, and version', t => {
  const app = storeFor(t);
  const { first, breakfast } = mealsFixture(app);
  const entry = calendarEntry(app, breakfast, { action: 'log' });
  const before = app.meals.getEntry(entry);
  app.meals.archiveFood(first, { version: 1, archived: '1' });
  const form = { day: '2030-05-16', slot: 'snack', source: 'food', food: first, quantity: '1' };
  assert.throws(() => calendarStep(app, entry, 'correct', form), Conflict);
  assert.throws(() => calendarStep(app, entry, 'correct', { ...form, source: 'noise' }), ValidationError);
  assert.throws(() => calendarStep(app, entry, 'correct', { ...form, source: 'original', slot: 'brunch' }), ValidationError);
  assert.throws(() => calendarStep(app, entry, 'correct', { ...form, source: 'original', day: '2030-05-32' }), ValidationError);
  assert.deepEqual(app.meals.getEntry(entry), before);
  calendarStep(app, entry, 'correct', { ...form, source: 'original' });
  assert.equal(app.meals.getEntry(entry).day, '2030-05-16');
  assert.equal(app.meals.getEntry(entry).eaten.name, 'Demo breakfast');
});

test('unplanned workouts are immediately usable and cannot start with no active exercises', t => {
  const app = storeFor(t);
  const { training } = app;
  const form = { day: date, title: 'Demo park session', notes: 'Fictional log' };
  assert.throws(() => training.startUnplanned(form), /active exercise/);
  const { squat, row, step } = plansFixture(app);
  training.archiveExercise(step, { archived: '1', version: 1 });
  assert.throws(() => training.startUnplanned({ ...form, title: '' }), ValidationError);
  assert.throws(() => training.startUnplanned({ ...form, day: '2030-04-31' }), ValidationError);
  assert.equal(training.sessions(date, date).length, 0);
  const workout = training.startUnplanned(form);
  const started = training.session(workout);
  assert.equal(started.routine_id, null);
  assert.equal(started.status, 'in_progress');
  assert.equal(started.notes, 'Fictional log');
  assert.deepEqual(started.planned, []);
  assert.deepEqual(training.sessionExercises(workout).map(item => item.exercise_id), [row, squat]);
  assert.throws(() => workoutSet(app, workout, step), ValidationError);
  workoutSet(app, workout, squat, { reps: '3', load: '6' });
  workoutStep(app, workout, 'finish');
  assert.equal(training.session(workout).status, 'completed');
  assert.equal(training.sets(workout)[0].exercise_name, 'Demo squat');
});

test('exercise renames and archiving retain prior unplanned set labels and respect planned workout boundaries', t => {
  const app = storeFor(t);
  const { training } = app;
  const { squat, step, plan } = plansFixture(app);
  const unplanned = training.startUnplanned({ day: date, title: 'Demo freestyle' });
  const planned = schedule(app, plan);
  workoutStep(app, planned, 'start');
  assert.throws(() => workoutSet(app, planned, step), ValidationError);
  workoutSet(app, unplanned, step);
  training.saveExercise({ name: 'Demo high step', version: 1 }, step);
  workoutSet(app, unplanned, step);
  training.archiveExercise(step, { version: 2, archived: '1' });
  assert.throws(() => workoutSet(app, unplanned, step), ValidationError);
  assert.deepEqual(training.sets(unplanned).map(item => item.exercise_name), ['Demo step-up', 'Demo high step']);
  workoutSet(app, unplanned, squat);
  workoutStep(app, unplanned, 'finish');
  assert.equal(training.sets(unplanned).length, 3);
});

test('unplanned workout browser workflow starts fast and renders completed entries in the current week', async t => {
  const { request, submit } = await httpFixture(t);
  const fields = { title: 'Demo stairs', day: date, notes: 'Fictional quick workout' };
  visible(await request('/training/sessions/quick'), 'Add an active exercise to your library first.');
  issue(await submit('/training/sessions/quick', fields), 409, /active exercise/);
  redirected(await submit('/training/exercises/new', { name: 'Demo step-ups' }), '/training/exercises/1?done=created');
  visible(await request('/training/sessions/quick'), 'Workout title', 'Workout date', 'Start workout');
  redirected(await submit('/training/sessions/quick', fields), '/training/sessions/1?done=workoutStarted');
  const workout = await request('/training/sessions/1');
  visible(workout, 'Demo stairs', 'Demo step-ups', 'In progress', 'Add set');
  assert.doesNotMatch(workout.body, /Saved plan/);
  redirected(await submit('/training/sessions/1/sets', { version: 1, exercise: 1, reps: 1, load: 0 }),
    '/training/sessions/1?done=saved');
  visible(await request('/training/sessions/1'), '1 set · 1 rep · 0.00 kg × reps');
  redirected(await submit('/training/sessions/1', { version: 2, action: 'finish' }), '/training/sessions/1?done=saved');
  visible(await request('/week'), 'Demo stairs', 'Completed');
});
