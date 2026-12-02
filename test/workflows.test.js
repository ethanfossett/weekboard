import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openWeekboard } from '../src/weekboard.js';
import { Conflict, ValidationError } from '../src/values.js';
import { calendarEntry, date, foodFields, httpFixture, issue, plansFixture, redirected, schedule, storeFor,
  visible, workoutSet, workoutStep } from '../test-support/scenarios.js';

test('monthly budget results respect leap days and a bill paid in a different year', t => {
  const app = storeFor(t);
  const category = app.money.saveCategory({ name: 'Demo utilities' });
  app.budgets.save({ month: '2032-02', category, amount: '120.00' });
  app.budgets.save({ month: '2032-03', category, amount: '100.00' });
  app.money.saveExpense({ category, day: '2032-02-29', label: 'Demo leap day expense', amount: '2.11' });
  app.money.saveExpense({ category, day: '2032-03-01', label: 'Demo first of month', amount: '2.20' });
  const payment = app.money.saveBill({
    category,
    firstDue: '2031-12-31',
    cadence: 'once',
    name: 'Fictional annual fee',
    amount: '14.24',
  });
  app.money.pay(payment, { due: '2031-12-31', paid: '2032-02-29', version: 1 });
  const february = app.budgets.month('2032-02');
  assert.equal(february.range.last, '2032-02-29');
  assert.deepEqual(february.totals, {
    spending: 1635,
    planned: 12000,
    unbudgeted: 0,
    budgetedSpending: 1635,
  });
  assert.equal(app.budgets.month('2032-03').totals.spending, 220);
  assert.equal(app.budgets.month('2031-12').totals.spending, 0);
  assert.equal(app.register({ from: '2032-02-01', to: '2032-02-29' }, '2032-02-29').totals.total, 1635);
  assert.equal(app.onDate('2032-02-29').finance.due.length, 0);
  assert.equal(app.onDate('2031-12-31').finance.due[0].paid_day, '2032-02-29');
});

test('recipe capacity guards leave a full meal editable and allow adding after removal', t => {
  const app = storeFor(t);
  const recipe = app.meals.saveMeal({ name: 'Demo tasting meal' });
  const foods = Array.from({ length: 41 }, (_, index) =>
    app.meals.saveFood(foodFields({ name: 'Sample food ' + (index + 1) })));
  const memberChange = (action, fields) => app.meals.changeMeal(recipe, {
    action,
    version: app.meals.getMeal(recipe).version,
    ...fields,
  });
  for (const food of foods.slice(0, 40)) {
    memberChange('add', { food, quantity: '0.50' });
  }
  const version = app.meals.getMeal(recipe).version;
  assert.throws(() => memberChange('add', { food: foods[40], quantity: '1' }), /up to 40 foods/);
  assert.equal(app.meals.getMeal(recipe).version, version);
  const full = app.meals.mealItems(recipe);
  assert.equal(full.length, 40);
  assert.equal(full.at(-1).food_id, foods[39]);
  memberChange('update', { member: full[0].id, quantity: '1.25' });
  assert.equal(app.meals.mealItems(recipe)[0].quantity, 125);
  memberChange('remove', { member: full[1].id });
  memberChange('add', { food: foods[40], quantity: '1' });
  assert.equal(app.meals.mealItems(recipe).length, 40);
  const logged = calendarEntry(app, recipe, { action: 'log' });
  assert.equal(app.meals.getEntry(logged).eaten.items.length, 40);
  assert.equal(app.meals.getEntry(logged).eaten.items.at(-1).name, 'Sample food 41');
});

test('a full workout plan can be scheduled and edited without changing its snapshot', t => {
  const app = storeFor(t);
  const { training } = app;
  const plan = training.saveRoutine({ name: 'Demo exercise catalog circuit' });
  const exercises = Array.from({ length: 31 }, (_, index) =>
    training.saveExercise({ name: 'Sample exercise ' + (index + 1) }));
  const change = (action, fields) => training.changeRoutine(plan, {
    action,
    version: training.routine(plan).version,
    sets: 2,
    reps: 4,
    load: '0.50',
    ...fields,
  });
  for (const exercise of exercises.slice(0, 30)) change('add', { exercise });
  assert.throws(() => change('add', { exercise: exercises[30] }), /up to 30 exercises/);
  const planned = schedule(app, plan);
  const full = training.routineItems(plan);
  assert.equal(full.length, 30);
  change('remove', { member: full[0].id });
  change('add', { exercise: exercises[30] });
  const next = schedule(app, plan, { day: '2030-05-16' });
  assert.equal(training.session(planned).planned[0].exercise_id, exercises[0]);
  assert.equal(training.session(next).planned.at(-1).exercise_id, exercises[30]);
  assert.equal(training.session(next).planned.length, 30);
  assert.equal(training.session(planned).planned.length, 30);
});

test('set capacity prevents excessively large sessions without changing their state on failure', t => {
  const app = storeFor(t);
  const { plan, squat } = plansFixture(app);
  const id = schedule(app, plan);
  workoutStep(app, id, 'start');
  for (let index = 0; index < 200; index++) {
    workoutSet(app, id, squat, { reps: 2, load: '0.25' });
  }
  const { version } = app.training.session(id);
  assert.throws(() => workoutSet(app, id, squat), /up to 200 sets/);
  assert.equal(app.training.session(id).version, version);
  const rows = app.training.sets(id);
  assert.equal(rows.length, 200);
  app.training.editSet(id, rows[0].id, { version: 1, action: 'remove' });
  assert.equal(app.training.sets(id).length, 199);
  workoutSet(app, id, squat, { reps: 4, load: '0.50' });
  workoutStep(app, id, 'finish');
  const totals = app.onDate(date).workouts[0].totals;
  assert.deepEqual(totals, {
    sets: 200,
    reps: 402,
    load: 10150,
  });
});

test('literal search can find punctuation, preserve filtered page links and limit displayed record counts', async t => {
  const { submit, request } = await httpFixture(t);
  redirected(await submit('/money/categories', { name: 'Demo recurring errands' }), '/money/categories/1?done=created');
  for (let index = 1; index <= 21; index++) {
    const target = await submit('/money/expenses/new', {
      day: date,
      amount: '0.01',
      category: 1,
      label: 'Demo receipt & ' + String(index).padStart(2, '0'),
    });
    redirected(target, '/money/expenses/' + index + '?done=created');
  }
  redirected(await submit('/money/expenses/new', {
    day: date, amount: '1', category: 1, label: 'Ordinary sample entry',
  }), '/money/expenses/22?done=created');
  const filtered = '/money/transactions?from=2030-05-13&to=2030-05-19&kind=expense&category=1&q=%26';
  const first = await request(filtered);
  visible(first, 'Page 1 of 2', 'Demo receipt &amp; 21', 'Demo receipt &amp; 02', '$0.21',
    'href="/money/transactions?from=2030-05-13&amp;to=2030-05-19&amp;category=1&amp;kind=expense&amp;q=%26&amp;page=2"');
  assert.doesNotMatch(first.body, /Demo receipt &amp; 01|Ordinary sample entry|Previous page/);
  const last = await request(filtered + '&page=2');
  visible(last, 'Page 2 of 2', 'Demo receipt &amp; 01', '$0.21', 'Previous page');
  assert.doesNotMatch(last.body, /Demo receipt &amp; 21|Next page/);
});

test('app read and write routes recover an existing database after restarting the server', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'weekboard-http-restart-'));
  const filename = join(directory, 'workbench.sqlite');
  try {
    await t.test('first launch writes every domain', async t => {
      const { submit, request } = await httpFixture(t, { filename });
      redirected(await submit('/money/categories', { name: 'Demo shared fixture category' }), '/money/categories/1?done=created');
      redirected(await submit('/money/expenses/new', {
        day: date, amount: '12.10', category: 1, label: 'Demo saved restock',
      }), '/money/expenses/1?done=created');
      redirected(await submit('/meals/foods/new', foodFields()), '/meals/foods/1?done=created');
      redirected(await submit('/meals/calendar/new', {
        day: date, slot: 'snack', source: 'food', action: 'log', food: 1, quantity: '1',
      }), '/meals/calendar/1?done=created');
      redirected(await submit('/training/exercises/new', { name: 'Demo saved plank' }), '/training/exercises/1?done=created');
      redirected(await submit('/training/sessions/quick', { day: date, title: 'Demo saved training' }),
        '/training/sessions/1?done=workoutStarted');
      redirected(await submit('/training/sessions/1/sets', { version: 1, exercise: 1, reps: 1, load: 0 }),
        '/training/sessions/1?done=saved');
      redirected(await submit('/training/sessions/1', { version: 2, action: 'finish' }),
        '/training/sessions/1?done=saved');
      redirected(await submit('/checklist/new', { day: date, title: 'Demo saved checklist', area: 'training' }),
        '/checklist/1?done=created');
      visible(await request('/week/day'), 'Demo saved restock', 'Sample oats', 'Demo saved training', 'Demo saved checklist');
    });
    await t.test('fresh server reads stored data and can write a newer version', async t => {
      const { request, submit } = await httpFixture(t, { filename });
      const day = await request('/week/day');
      visible(day, 'Demo saved restock', '$12.10', 'Sample oats', '101 kcal',
        'Demo saved training', 'Completed', 'Demo saved checklist');
      redirected(await submit('/checklist/1/change', { version: 1, action: 'complete' }), '/checklist/1?done=saved');
      visible(await request('/week/day'), '1 of 1');
    });
    const inspection = openWeekboard(filename);
    try {
      assert.equal(inspection.checklist.find(1).version, 2);
      assert.equal(inspection.checklist.find(1).completed_day, date);
    } finally {
      inspection.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('stale form responses surface the problem without duplicating edits on other domain pages', async t => {
  const { submit, request } = await httpFixture(t, { demo: true });
  const cases = [
    {
      action: '/checklist/2',
      data: { day: date, title: 'Demo renamed bottle task', area: 'training', version: 1 },
      verify: 'Demo renamed bottle task',
      redirect: '/checklist/2?done=saved',
    },
    {
      action: '/meals/foods/1',
      data: foodFields({ name: 'Demo revised oats', version: 1 }),
      verify: 'Demo revised oats',
      redirect: '/meals/foods/1?done=saved',
    },
    {
      action: '/training/exercises/1',
      data: { name: 'Demo renamed squat', equipment: 'Kettlebell', version: 1 },
      verify: 'Demo renamed squat',
      redirect: '/training/exercises/1?done=saved',
    },
    {
      action: '/money/categories/1',
      data: { name: 'Demo renamed home category', version: 1 },
      verify: 'Demo renamed home category',
      redirect: '/money/categories/1?done=saved',
    },
  ];
  for (const { action, data, verify, redirect } of cases) {
    redirected(await submit(action, data), redirect);
    issue(await submit(action, data), 409, /record changed/);
    visible(await request(action), verify);
  }
  visible(await request('/week'), 'Berry oat bowl', 'Full body B');
});

test('bad action choices do not move or mark unrelated records across a weekly boundary', t => {
  const app = storeFor(t);
  const { plan } = plansFixture(app);
  const dates = [date, '2030-05-20'];
  const workouts = dates.map(day => schedule(app, plan, { day }));
  const tasks = dates.map(day => app.checklist.save({ day, area: 'training', title: 'Fictional training follow-up' }));
  assert.throws(() => workoutStep(app, workouts[0], 'move', { day: '2030-05-50' }), ValidationError);
  assert.throws(() => workoutStep(app, workouts[0], 'skip-all'), ValidationError);
  assert.throws(() => app.checklist.change(tasks[0], { action: 'approve', version: 1 }, date), ValidationError);
  assert.throws(() => app.checklist.change(tasks[1], { action: 'reopen', version: 1 }, date), Conflict);
  for (const [index, day] of dates.entries()) {
    const selected = app.onDate(day);
    assert.deepEqual(selected.workouts.map(item => item.session.id), [workouts[index]]);
    assert.deepEqual(selected.tasks.map(task => task.id), [tasks[index]]);
    assert.equal(selected.tasks[0].completed_day, null);
    assert.equal(selected.workouts[0].session.status, 'planned');
    assert.equal(selected.workouts[0].session.version, 1);
  }
});

test('shared list controls only apply their own filters and clear them when requested', async t => {
  const { request } = await httpFixture(t, { demo: true });
  const all = await request('/money/transactions?from=2030-05-01&to=2030-05-15');
  visible(all, 'Matching transactions', 'Sample apartment rent', 'Sample transit', 'Reset filters');
  const onlyPayments = await request('/money/transactions?from=2030-05-01&to=2030-05-15&kind=payment&q=rent');
  visible(onlyPayments, 'Sample apartment rent', '$820.00', 'value="rent"', 'value="payment" selected');
  assert.doesNotMatch(onlyPayments.body, /Sample transit/);
  const onlyExpenses = await request('/money/transactions?from=2030-05-01&to=2030-05-15&kind=expense');
  visible(onlyExpenses, 'Sample transit', 'value="expense" selected');
  assert.doesNotMatch(onlyExpenses.body, /Sample apartment rent/);
  visible(await request('/money/transactions?date=2030-05-15'), 'value="2030-05-13"', 'value="2030-05-19"');
});

test('archive links and list views preserve records when libraries are edited from the browser', async t => {
  const { request, submit } = await httpFixture(t);
  redirected(await submit('/meals/foods/new', foodFields()), '/meals/foods/1?done=created');
  redirected(await submit('/meals/foods/1/archive', { version: 1, archived: '1' }), '/meals/foods/1?done=saved');
  visible(await request('/meals/foods'), 'Sample oats', 'Archived');
  visible(await request('/meals/calendar/new'), 'Add a food to your library first.');
  redirected(await submit('/meals/foods/1/archive', { version: 2, archived: '0' }), '/meals/foods/1?done=saved');
  visible(await request('/meals/calendar/new'), 'Sample oats', 'Log food');
  redirected(await submit('/training/exercises/new', { name: 'Demo loaded step' }), '/training/exercises/1?done=created');
  redirected(await submit('/training/exercises/1/archive', { version: 1, archived: '1' }),
    '/training/exercises/1?done=saved');
  visible(await request('/training/exercises'), 'Demo loaded step', 'Archived');
  visible(await request('/training/sessions/quick'), 'Add an active exercise to your library first.');
  redirected(await submit('/training/exercises/1/archive', { version: 2, archived: '0' }),
    '/training/exercises/1?done=saved');
  visible(await request('/training/sessions/quick'), 'Workout title', 'Start workout');
  redirected(await submit('/money/categories', { name: 'Demo phone bill category' }), '/money/categories/1?done=created');
  redirected(await submit('/money/categories/1/archive', { version: 1, archived: '1' }),
    '/money/categories/1?done=saved');
  visible(await request('/money/categories'), 'Demo phone bill category', 'Archived');
  visible(await request('/money/bills/new'), 'Create an active category');
  redirected(await submit('/money/categories/1/archive', { version: 2, archived: '0' }),
    '/money/categories/1?done=saved');
  visible(await request('/money/bills/new'), 'Demo phone bill category', 'Create bill');
});

test('escaping is consistent between separate domain views that share data', async t => {
  const { request, submit } = await httpFixture(t);
  const name = 'Demo <snacks> & “drinks”';
  const escaped = 'Demo &lt;snacks&gt; &amp; “drinks”';
  redirected(await submit('/money/categories', { name }), '/money/categories/1?done=created');
  redirected(await submit('/money/expenses/new', {
    day: date, amount: '7.10', label: name, category: 1,
  }), '/money/expenses/1?done=created');
  const rendered = await Promise.all([
    request('/money'),
    request('/money/transactions'),
    request('/money/budgets'),
    request('/week/day'),
    request('/money/expenses/1'),
  ]);
  for (const page of rendered) {
    visible(page, escaped);
    assert.doesNotMatch(page.body, /<snacks>/);
  }
});
