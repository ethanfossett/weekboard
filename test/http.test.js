import assert from 'node:assert/strict';
import { request as rawRequest } from 'node:http';
import test from 'node:test';
import { date, foodFields, httpFixture, issue, redirected, visible } from '../test-support/scenarios.js';

test('home redirects to the week and all main pages work in an empty app', async t => {
  const { request } = await httpFixture(t);
  redirected(await request('/'), '/week');
  for (const [path, heading, emptyMessage] of [
    ['/week', 'This week', 'Nothing scheduled.'],
    ['/money', 'Money', 'No bills due this week.'],
    ['/money/bills', 'Bills', 'No bills saved yet.'],
    ['/money/budgets', 'Monthly budgets', 'No activity or limits this month.'],
    ['/money/transactions', 'Transactions', 'No transactions match these filters.'],
    ['/meals', 'Meals', 'No meals recorded.'],
    ['/meals/foods', 'Food library', 'Add a food with its serving'],
    ['/meals/recipes', 'Saved meals', 'Create a combination of foods'],
    ['/training', 'Training', 'No workouts scheduled.'],
    ['/training/exercises', 'Exercise library', 'Nothing saved yet.'],
    ['/training/routines', 'Workout plans', 'Nothing saved yet.'],
    ['/checklist', 'Checklist', 'No checklist items.'],
  ]) {
    const result = await request(path);
    visible(result, '<h1>' + heading + '</h1>', emptyMessage);
    assert.equal(result.headers.get('cache-control'), 'no-store');
  }
});

test('clean install forms explain their prerequisites with navigation to relevant pages', async t => {
  const { request } = await httpFixture(t);
  visible(await request('/money/bills/new'), 'Create an active category', 'href="/money/categories"');
  visible(await request('/money/expenses/new'), 'Add an active category', 'href="/money/categories"');
  visible(await request('/meals/calendar/new'), 'Create a saved meal first.', 'Add a food to your library first.');
  visible(await request('/training/sessions/new'), 'Create a workout plan with at least one exercise first.');
  visible(await request('/training/routines/new'), 'Workout plan name', 'Save plan');
  visible(await request('/checklist/new'), 'Item name', 'Create item');
});

test('demo landing offers seeded cross-domain navigation and no network dependencies', async t => {
  const { request } = await httpFixture(t, { demo: true });
  const result = await request('/week');
  visible(result, 'Fictional demo', 'May 13', 'May 19', 'Wed, May 15', 'Demo internet',
    'Berry oat bowl', 'Full body B', 'Pick meals for the weekend', 'aria-current="page"',
    'href="/assets/app.css"', 'href="#main"');
  assert.doesNotMatch(result.body, /(?:src|href)="https?:/);
  assert.doesNotMatch(result.body, /<script/);
  const css = await request('/assets/app.css');
  assert.equal(css.status, 200);
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal(css.headers.get('x-content-type-options'), 'nosniff');
  assert.match(css.body, /prefers-reduced-motion|@media/);
});

test('previous, current, and next week navigation retains section and supports edge weeks', async t => {
  const { request } = await httpFixture(t, { demo: true });
  for (const path of ['/week', '/money', '/meals', '/training', '/checklist']) {
    const standard = await request(path + '?date=2030-05-17');
    visible(standard, 'May 13', 'May 19', 'Jump to date',
      'href="' + path + '?date=2030-05-12"',
      'href="' + path + '?date=2030-05-15"',
      'href="' + path + '?date=2030-05-20"');
    const first = await request(path + '?date=1900-01-01');
    visible(first, 'Jan 1', 'Jan 7');
    assert.doesNotMatch(first.body, /Previous week/);
    const last = await request(path + '?date=2100-12-31');
    visible(last, 'Dec 27', 'Dec 31');
    assert.doesNotMatch(last.body, /Next week/);
  }
});

test('404 and bad date pages report the problem and offer working navigation', async t => {
  const { request, submit } = await httpFixture(t);
  for (const path of [
    '/missing',
    '/money/bills/42',
    '/meals/foods/42',
    '/training/sessions/42',
    '/checklist/42',
  ]) {
    issue(await request(path), 404, /not found|unavailable/i);
  }
  for (const path of [
    '/week?date=2030-02-29',
    '/meals?date=',
    '/training?date=yesterday',
    '/money/bills/0',
    '/money/transactions?from=2030-05-20&to=2030-05-19',
    '/money/budgets?month=2030-13',
  ]) {
    issue(await request(path), 400, /date|Record ID|month/i);
  }
  issue(await submit('/week', { title: 'Wrong route' }), 404, /unavailable/);
});

test('escaping prevents user markup from becoming document structure or field attributes', async t => {
  const { request, submit } = await httpFixture(t);
  const payload = '<Sample "bowl" & person\'s meal>';
  const value = '&lt;Sample &quot;bowl&quot; &amp; person&#39;s meal&gt;';
  const note = '</textarea><strong>Demo text</strong>';
  redirected(await submit('/checklist/new', { title: payload, area: 'meals', day: date, notes: note }),
    '/checklist/1?done=created');
  const detail = await request('/checklist/1');
  visible(detail, '<h1>' + value + '</h1>', 'value="' + value + '"',
    '&lt;/textarea&gt;&lt;strong&gt;Demo text&lt;/strong&gt;');
  assert.doesNotMatch(detail.body, /<Sample|<strong>Demo text/);
  visible(await request('/week'), value);
  assert.match(detail.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(detail.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('writes require a local origin and a valid form without repeated fields', async t => {
  const { request, submit, base } = await httpFixture(t);
  const fields = { title: 'Demo intended write', area: 'home', day: date };
  issue(await submit('/checklist/new', fields, { Origin: 'http://example.invalid' }), 403, /local Weekboard page/);
  issue(await request('/checklist/new', { method: 'POST', body: new URLSearchParams(fields) }),
    403, /local Weekboard page/);
  issue(await request('/checklist/new', {
    method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
  }), 400, /Weekboard form/);
  const duplicated = new URLSearchParams(fields);
  duplicated.append('day', date);
  issue(await request('/checklist/new', { method: 'POST', headers: { Origin: base }, body: duplicated }),
    400, /submitted twice/);
  const large = new URLSearchParams({ ...fields, notes: 'a'.repeat(9000) });
  issue(await request('/checklist/new', { method: 'POST', headers: { Origin: base }, body: large }),
    400, /form is too large/);
  assert.doesNotMatch((await request('/checklist')).body, /Demo intended write/);
  redirected(await submit('/checklist/new', fields), '/checklist/1?done=created');
  visible(await request('/checklist'), 'Demo intended write');
});

test('the server rejects unrecognized Host headers and absolute external request targets', async t => {
  const { request, base } = await httpFixture(t);
  async function sendRaw(path, headers) {
    return new Promise((resolve, reject) => {
      const req = rawRequest(new URL(base), { path, headers }, response => {
        response.setEncoding('utf8');
        let body = '';
        response.on('data', part => { body += part; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      });
      req.on('error', reject);
      req.end();
    });
  }
  issue(await sendRaw('/week', { host: 'example.invalid' }), 400, /local Weekboard address/);
  issue(await sendRaw('http://example.invalid/week', {}), 400, /local Weekboard address/);
  visible(await request('/week'), 'Nothing scheduled.');
});

test('a browser can record and edit an expense and see the transaction move between budget categories', async t => {
  const { request, submit } = await httpFixture(t);
  redirected(await submit('/money/categories', { name: 'Demo pantry' }), '/money/categories/1?done=created');
  redirected(await submit('/money/categories', { name: 'Demo fixtures' }), '/money/categories/2?done=created');
  redirected(await submit('/money/budgets', {
    month: '2030-05', category: '1', amount: '50.00', notes: 'Fictional pantry allowance',
  }), '/money/budgets/1?done=created');
  const fields = { category: '1', label: 'Demo beans', day: date, amount: '13.45', notes: 'Demo receipt' };
  redirected(await submit('/money/expenses/new', fields), '/money/expenses/1?done=created');
  visible(await request('/money'), 'Demo beans', '$13.45', 'Demo pantry');
  visible(await request('/money/budgets'), 'Demo pantry', '$50.00', '$36.55');
  const matching = await request('/money/transactions?kind=expense&category=1&q=receipt');
  visible(matching, 'Demo beans', 'Demo receipt', '$13.45', 'href="/money/expenses/1"');
  redirected(await submit('/money/expenses/1', { ...fields, category: '2', amount: '24.80', version: '1' }),
    '/money/expenses/1?done=saved');
  issue(await submit('/money/expenses/1', { ...fields, version: '1' }), 409, /record changed/);
  visible(await request('/money/budgets'), 'Demo fixtures', '$24.80', 'Spending without a limit', '$50.00');
  visible(await request('/money/transactions?kind=all&category=all&q=RECEIPT'), 'Demo fixtures', '$24.80');
  visible(await request('/money/transactions?category=1'), 'No transactions match these filters.');
  redirected(await submit('/money/expenses/1/remove', { version: '2' }), '/money?date=2030-05-15&done=removed');
  visible(await request('/money?date=2030-05-15&done=removed'), 'Expense removed.', 'No expenses logged this week.');
  issue(await request('/money/expenses/1'), 404, /Expense not found/);
});

test('budget routes support editing, month pickers, duplicate protection and removal', async t => {
  const { request, submit } = await httpFixture(t, { demo: true });
  const may = await request('/money/budgets?month=2030-05');
  visible(may, 'Spending by category', 'Groceries', 'Utilities', '$1,160.00');
  visible(await request('/money/budgets?month=2030-06'), 'No activity or limits this month.');
  redirected(await submit('/money/budgets', { month: '2030-06', category: 1, amount: '900' }),
    '/money/budgets/4?done=created');
  issue(await submit('/money/budgets', { month: '2030-06', category: 1, amount: '300' }), 409, /already has/);
  visible(await request('/money/budgets/4'), 'Edit limit for Home', '900.00');
  redirected(await submit('/money/budgets/4', { amount: '950.50', version: 1 }), '/money/budgets/4?done=saved');
  issue(await submit('/money/budgets/4/remove', { version: 1 }), 409, /record changed/);
  visible(await request('/money/budgets?month=2030-06'), '$950.50');
  redirected(await submit('/money/budgets/4/remove', { version: 2 }), '/money/budgets?month=2030-06');
  visible(await request('/money/budgets?month=2030-06'), 'No activity or limits this month.');
  visible(await request('/money/budgets?month=2030-05'), '$1,160.00');
});

test('bill payment form records one occurrence and the register keeps the originally paid amount', async t => {
  const { request, submit } = await httpFixture(t);
  redirected(await submit('/money/categories', { name: 'Demo housing' }), '/money/categories/1?done=created');
  const fields = { category: 1, name: 'Demo fee', firstDue: '2030-05-19', cadence: 'monthly', amount: '32.05' };
  redirected(await submit('/money/bills/new', fields), '/money/bills/1?done=created');
  visible(await request('/week'), 'Demo fee', '$32.05', 'due=2030-05-19');
  const paid = { version: 1, due: '2030-05-19', paid: '2030-05-20', notes: 'Demo payment' };
  redirected(await submit('/money/bills/1/pay', paid), '/money/bills/1?due=2030-05-19&done=paid');
  redirected(await submit('/money/bills/1/pay', paid), '/money/bills/1?due=2030-05-19&done=paid');
  visible(await request('/money/bills/1?due=2030-05-19'), 'This occurrence was paid on Mon, May 20.',
    'Payment history', 'Demo payment');
  issue(await submit('/money/bills/1/pay', { ...paid, paid: '2030-05-21' }), 409, /already paid/);
  redirected(await submit('/money/bills/1', { ...fields, version: 1, amount: '38.15' }),
    '/money/bills/1?done=saved');
  visible(await request('/money/transactions?date=2030-05-20&kind=payment'), 'Demo fee', '$32.05', 'Demo payment');
  visible(await request('/money?date=2030-06-19'), 'Demo fee', '$38.15');
  redirected(await submit('/money/bills/1/archive', { version: 2, archived: '1' }), '/money/bills/1?done=saved');
  visible(await request('/money?date=2030-06-19'), 'No bills due this week.');
  visible(await request('/money/bills'), 'Demo fee', 'Archived');
});

test('application can create a food and a meal and log a planned portion through HTML routes', async t => {
  const { request, submit } = await httpFixture(t);
  redirected(await submit('/meals/foods/new', foodFields()), '/meals/foods/1?done=created');
  visible(await request('/meals/foods'), 'Sample oats', '5.55 g', '24.36 g');
  redirected(await submit('/meals/recipes/new', { name: 'Demo breakfast', notes: 'Sample recipe notes' }),
    '/meals/recipes/1?done=created');
  const editor = await request('/meals/recipes/1');
  visible(editor, 'Sample recipe notes', 'Sample oats', 'No foods in this meal yet.');
  redirected(await submit('/meals/recipes/1/change', { action: 'add', version: 1, food: 1, quantity: '1.50' }),
    '/meals/recipes/1?done=saved');
  visible(await request('/meals/recipes/1'), '152 kcal', 'Protein 8.33 g', 'Carbs 36.54 g');
  const plan = { day: date, slot: 'breakfast', source: 'meal', action: 'plan', meal: '1' };
  redirected(await submit('/meals/calendar/new', plan), '/meals/calendar/1?done=created');
  visible(await request('/week'), 'Demo breakfast', 'Planned');
  visible(await request('/meals/calendar/1'), 'Log the planned meal', 'Sample oats', '152 kcal');
  redirected(await submit('/meals/calendar/1', { action: 'log-plan', version: 1 }), '/meals/calendar/1?done=saved');
  visible(await request('/meals'), 'Logged: 152 kcal', 'Demo breakfast');
  const logged = await request('/meals/calendar/1');
  visible(logged, 'Correct this log', 'Undo meal log');
  assert.doesNotMatch(logged.body, /Log the planned meal/);
});

test('meal forms can move and correct logs and the journal recalculates affected dates', async t => {
  const { request, submit } = await httpFixture(t);
  redirected(await submit('/meals/foods/new', foodFields()), '/meals/foods/1?done=created');
  const entry = { day: date, slot: 'snack', source: 'food', action: 'log', food: 1, quantity: '1' };
  redirected(await submit('/meals/calendar/new', entry), '/meals/calendar/1?done=created');
  visible(await request('/meals'), 'Logged: 101 kcal', 'Sample oats');
  issue(await submit('/meals/calendar/1', {
    action: 'correct', version: 1, day: '2030-05-20', slot: 'breakfast', source: 'food', food: 1, quantity: '0',
  }), 400, /Servings/);
  redirected(await submit('/meals/calendar/1', {
    action: 'correct', version: 1, day: '2030-05-20', slot: 'breakfast', source: 'food', food: 1, quantity: '2.5',
  }), '/meals/calendar/1?done=saved');
  assert.doesNotMatch((await request('/meals')).body, /Sample oats/);
  visible(await request('/meals?date=2030-05-20'), 'Logged: 253 kcal', 'Sample oats', 'Breakfast');
  redirected(await submit('/meals/calendar/1', { action: 'undo-log', version: 2 }),
    '/meals?date=2030-05-20&done=mealRemoved');
  issue(await request('/meals/calendar/1'), 404, /Meal entry not found/);
});

test('workout screens allow scheduling, logging, completing, reopening and correcting a set', async t => {
  const { request, submit } = await httpFixture(t);
  redirected(await submit('/training/exercises/new', { name: 'Demo row', equipment: 'Dumbbell' }),
    '/training/exercises/1?done=created');
  redirected(await submit('/training/routines/new', { name: 'Demo lifting' }), '/training/routines/1?done=created');
  redirected(await submit('/training/routines/1/change', {
    action: 'add', version: 1, exercise: 1, sets: '3', reps: '8', load: '6.25',
  }), '/training/routines/1?done=saved');
  visible(await request('/training/routines/1'), '3 × 8 · 6.25 kg', 'Demo row');
  redirected(await submit('/training/sessions/new', { routine: 1, day: date }), '/training/sessions/1?done=scheduled');
  visible(await request('/week'), 'Demo lifting', 'Planned');
  issue(await submit('/training/sessions/1/sets', { version: 1, exercise: 1, reps: 8, load: '6.25' }),
    409, /Start or reopen/);
  redirected(await submit('/training/sessions/1', { action: 'start', version: 1 }), '/training/sessions/1?done=saved');
  visible(await request('/training/sessions/1'), 'In progress', 'Add set');
  redirected(await submit('/training/sessions/1/sets', { version: 2, exercise: 1, reps: 8, load: '6.25' }),
    '/training/sessions/1?done=saved');
  visible(await request('/training/sessions/1'), '1 set · 8 reps · 50.00 kg × reps');
  redirected(await submit('/training/sessions/1', { action: 'finish', version: 3 }), '/training/sessions/1?done=saved');
  visible(await request('/training'), 'Completed', 'Demo lifting');
  issue(await submit('/training/sessions/1/sets/1', { action: 'remove', version: 1 }), 409, /Start or reopen/);
  redirected(await submit('/training/sessions/1', { action: 'reopen', version: 4 }), '/training/sessions/1?done=saved');
  redirected(await submit('/training/sessions/1/sets/1', {
    action: 'edit', version: 1, reps: 9, load: '6.50', notes: 'Demo set adjusted',
  }), '/training/sessions/1?done=saved');
  visible(await request('/training/sessions/1'), '1 set · 9 reps · 58.50 kg × reps', 'Demo set adjusted');
});

test('checklist screens reflect move, complete, reopen and remove in the week board', async t => {
  const { request, submit } = await httpFixture(t, { demo: true });
  const data = { day: date, title: 'Demo wipe down the counter', area: 'home', notes: 'Fake task' };
  redirected(await submit('/checklist/new', data), '/checklist/5?done=created');
  visible(await request('/week'), 'Demo wipe down the counter', 'To do');
  redirected(await submit('/checklist/5', { ...data, day: '2030-05-20', version: 1 }), '/checklist/5?done=saved');
  assert.doesNotMatch((await request('/week')).body, /wipe down the counter/);
  visible(await request('/checklist?date=2030-05-20'), 'Demo wipe down the counter');
  redirected(await submit('/checklist/5/change', { version: 2, action: 'complete' }), '/checklist/5?done=saved');
  visible(await request('/checklist/5'), 'Reopen item', 'Mon, May 20', 'Wed, May 15', 'Fake task');
  issue(await submit('/checklist/5', { ...data, version: 3 }), 409, /Reopen/);
  redirected(await submit('/checklist/5/change', { version: 3, action: 'reopen' }), '/checklist/5?done=saved');
  redirected(await submit('/checklist/5/change', { version: 4, action: 'remove' }),
    '/checklist?date=2030-05-20&done=itemRemoved');
  visible(await request('/checklist?date=2030-05-20&done=itemRemoved'), 'Checklist item removed.');
  issue(await request('/checklist/5'), 404, /Checklist item not found/);
});
