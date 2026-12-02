import { day, id, week } from './values.js';
import { page, html, href } from './html.js';
import { checklistEditor, checklistView } from './checklist-view.js';
import { editGoal, goalsPage } from './nutrition-goal-view.js';
import { selectedMonth } from './budgets.js';
import { budgetEditor, budgetView } from './budget-view.js';
import { registerView } from './register-view.js';
import { dayTitle, dayView } from './day-view.js';
import { overviewView } from './overview-view.js';
import { billEditor, billListView, categoryView, expenseEditor, financeView, paymentEditor } from './money-view.js';
import { foodEditor, foodListView, mealEntryView, mealsView, newMealEntryView, recipeEditor,
  recipeListView } from './meal-view.js';
import { exerciseEditor, newSessionView, quickWorkoutView, routineEditor, sessionView, trainingLibraryView,
  trainingView } from './training-view.js';

const notices = {
  saved: 'Changes saved.',
  created: 'Record created.',
  paid: 'Payment recorded.',
  removed: 'Expense removed.',
  itemRemoved: 'Checklist item removed.',
  mealRemoved: 'Meal log removed.',
  targetRemoved: 'Nutrition target removed.',
  scheduled: 'Workout scheduled.',
  workoutStarted: 'Workout started.',
};

function added(path) {
  return { location: path + '?done=created' };
}

function saved(path) {
  return { location: path + '?done=saved' };
}

export function routes(app) {
  const definitions = [];
  const get = (pattern, action) => definitions.push({ method: 'GET', pattern, action });
  const post = (pattern, action) => definitions.push({ method: 'POST', pattern, action });
  const numeric = match => id(match[1]);

  get(/^\/$/, () => ({ location: '/week' }));
  get(/^\/week$/, c => c.render('This week', overviewView(app.overview(c.selected), c.selected, c.today), {
    description: 'Bills, meals, and training in one place.',
  }));
  get(/^\/week\/day$/, c => c.render(dayTitle(c.selected), dayView(app.onDate(c.selected))));
  get(/^\/checklist$/, c =>
    c.render('Checklist', checklistView(app.checklist.week(c.selected), c.selected, c.today)));
  get(/^\/checklist\/new$/, c => c.render('Add checklist item', checklistEditor(null, c.selected)));
  post(/^\/checklist\/new$/, c => added('/checklist/' + app.checklist.save(c.fields)));
  get(/^\/checklist\/(\d+)$/, (c, m) => {
    const item = app.checklist.find(numeric(m));
    return c.render(item.title, checklistEditor(item, item.day));
  });
  post(/^\/checklist\/(\d+)$/, (c, m) => saved('/checklist/' + app.checklist.save(c.fields, numeric(m))));
  post(/^\/checklist\/(\d+)\/change$/, (c, m) => {
    const item = numeric(m);
    const date = app.checklist.change(item, c.fields, c.today);
    return c.fields.action === 'remove' ? {
      location: '/checklist?' + new URLSearchParams({ date, done: 'itemRemoved' }).toString(),
    } : saved('/checklist/' + item);
  });

  get(/^\/money$/, c => {
    const range = week(c.selected);
    return c.render('Money', financeView(app.money.overview(range.from, range.to), { ...c, range }));
  });

  get(/^\/money\/transactions$/, c => {
    const filters = Object.fromEntries(c.params);
    for (const key of ['kind', 'category']) {
      if (filters[key] === 'all') delete filters[key];
    }
    return c.render('Transactions', registerView(app.register(filters, c.selected), app.money.categories(), c.selected));
  });

  get(/^\/money\/budgets$/, c => {
    const month = selectedMonth(c.params.get('month'), c.selected);
    return c.render('Monthly budgets', budgetView(app.budgets.month(month), app.money.categories()));
  });
  post(/^\/money\/budgets$/, c => added('/money/budgets/' + app.budgets.save(c.fields)));
  get(/^\/money\/budgets\/(\d+)$/, (c, m) => {
    const limit = app.budgets.limit(numeric(m));
    return c.render('Category limit', budgetEditor(limit, app.money.getCategory(limit.category_id)));
  });
  post(/^\/money\/budgets\/(\d+)$/, (c, m) => saved('/money/budgets/' + app.budgets.save(c.fields, numeric(m))));
  post(/^\/money\/budgets\/(\d+)\/remove$/, (c, m) => {
    const month = app.budgets.remove(numeric(m), c.fields);
    return { location: '/money/budgets?' + new URLSearchParams({ month }).toString() };
  });

  get(/^\/money\/bills$/, c => c.render('Bills', billListView(app.money.bills())));
  get(/^\/money\/bills\/new$/, c =>
    c.render('Add bill', billEditor(null, app.money.categories(), [], null, c.today)));
  post(/^\/money\/bills\/new$/, c => added('/money/bills/' + app.money.saveBill(c.fields)));
  get(/^\/money\/bills\/(\d+)$/, (c, m) => {
    const billId = numeric(m);
    const bill = app.money.getBill(billId);
    const history = app.money.billHistory(billId);
    const due = c.params.has('due') ? day(c.params.get('due')) : null;
    return c.render(bill.name, billEditor(bill, app.money.categories(), history, due, c.today));
  });
  post(/^\/money\/bills\/(\d+)$/, (c, m) => {
    const bill = app.money.saveBill(c.fields, numeric(m));
    return saved('/money/bills/' + bill);
  });
  post(/^\/money\/bills\/(\d+)\/archive$/, (c, m) => {
    app.money.archiveBill(numeric(m), c.fields);
    return saved('/money/bills/' + numeric(m));
  });
  post(/^\/money\/bills\/(\d+)\/pay$/, (c, m) => {
    const bill = numeric(m);
    app.money.pay(bill, c.fields);
    return { location: '/money/bills/' + bill + '?' +
      new URLSearchParams({ due: c.fields.due, done: 'paid' }).toString() };
  });
  const paymentPath = /^\/money\/bills\/(\d+)\/payments\/(\d{4}-\d{2}-\d{2})$/;
  get(paymentPath, (c, m) => {
    const bill = numeric(m);
    return c.render('Bill payment', paymentEditor(app.money.getBill(bill), app.money.getPayment(bill, m[2])));
  });
  post(paymentPath, (c, m) => {
    const bill = numeric(m);
    app.money.correctPayment(bill, m[2], c.fields);
    return saved('/money/bills/' + bill + '/payments/' + m[2]);
  });
  get(/^\/money\/categories$/, c => c.render('Categories', categoryView(app.money.categories())));
  post(/^\/money\/categories$/, c =>
    added('/money/categories/' + app.money.saveCategory(c.fields)));
  get(/^\/money\/categories\/(\d+)$/, (c, m) =>
    c.render('Edit category', categoryView(app.money.categories(), app.money.getCategory(numeric(m)))));
  post(/^\/money\/categories\/(\d+)$/, (c, m) => {
    app.money.saveCategory(c.fields, numeric(m));
    return saved('/money/categories/' + numeric(m));
  });
  post(/^\/money\/categories\/(\d+)\/archive$/, (c, m) => {
    app.money.archiveCategory(numeric(m), c.fields);
    return saved('/money/categories/' + numeric(m));
  });

  get(/^\/money\/expenses\/new$/, c =>
    c.render('Log expense', expenseEditor(null, app.money.categories(), c.selected)));
  post(/^\/money\/expenses\/new$/, c =>
    added('/money/expenses/' + app.money.saveExpense(c.fields)));
  get(/^\/money\/expenses\/(\d+)$/, (c, m) => {
    const item = app.money.getExpense(numeric(m));
    return c.render('Edit expense', expenseEditor(item, app.money.categories(), c.selected));
  });
  post(/^\/money\/expenses\/(\d+)$/, (c, m) => {
    app.money.saveExpense(c.fields, numeric(m));
    return saved('/money/expenses/' + numeric(m));
  });
  post(/^\/money\/expenses\/(\d+)\/remove$/, (c, m) => {
    const current = app.money.getExpense(numeric(m));
    app.money.removeExpense(numeric(m), c.fields);
    return { location: '/money?' + new URLSearchParams({ date: current.day, done: 'removed' }).toString() };
  });

  get(/^\/meals$/, c => c.render('Meals', mealsView(app.journal(c.selected), c.selected, c.today)));
  get(/^\/meals\/targets$/, c =>
    c.render('Nutrition targets', goalsPage(app.goals.list(), app.goals.active(c.today), c.selected)));
  get(/^\/meals\/targets\/new$/, c => c.render('Add nutrition target', editGoal(null, c.selected)));
  post(/^\/meals\/targets\/new$/, c => added('/meals/targets/' + app.goals.save(c.fields)));
  get(/^\/meals\/targets\/(\d+)$/, (c, m) =>
    c.render('Edit nutrition target', editGoal(app.goals.get(numeric(m)), c.selected)));
  post(/^\/meals\/targets\/(\d+)$/, (c, m) =>
    saved('/meals/targets/' + app.goals.save(c.fields, numeric(m))));
  post(/^\/meals\/targets\/(\d+)\/remove$/, (c, m) => {
    app.goals.remove(numeric(m), c.fields);
    return { location: '/meals/targets?done=targetRemoved' };
  });
  get(/^\/meals\/foods$/, c => c.render('Food library', foodListView(app.meals.foods())));
  get(/^\/meals\/foods\/new$/, c => c.render('Add food', foodEditor()));
  post(/^\/meals\/foods\/new$/, c => added('/meals/foods/' + app.meals.saveFood(c.fields)));
  get(/^\/meals\/foods\/(\d+)$/, (c, m) => {
    const record = app.meals.getFood(numeric(m));
    return c.render(record.name, foodEditor(record));
  });
  post(/^\/meals\/foods\/(\d+)$/, (c, m) => {
    app.meals.saveFood(c.fields, numeric(m));
    return saved('/meals/foods/' + numeric(m));
  });
  post(/^\/meals\/foods\/(\d+)\/archive$/, (c, m) => {
    app.meals.archiveFood(numeric(m), c.fields);
    return saved('/meals/foods/' + numeric(m));
  });
  get(/^\/meals\/recipes$/, c => c.render('Saved meals', recipeListView(app.meals.meals())));
  get(/^\/meals\/recipes\/new$/, c => c.render('New saved meal', recipeEditor()));
  post(/^\/meals\/recipes\/new$/, c => added('/meals/recipes/' + app.meals.saveMeal(c.fields)));
  get(/^\/meals\/recipes\/(\d+)$/, (c, m) => {
    const meal = app.meals.getMeal(numeric(m));
    return c.render(meal.name, recipeEditor(meal, app.meals.mealItems(meal.id), app.meals.foods()));
  });
  post(/^\/meals\/recipes\/(\d+)$/, (c, m) => {
    app.meals.saveMeal(c.fields, numeric(m));
    return saved('/meals/recipes/' + numeric(m));
  });
  post(/^\/meals\/recipes\/(\d+)\/change$/, (c, m) => {
    app.meals.changeMeal(numeric(m), c.fields);
    return saved('/meals/recipes/' + numeric(m));
  });
  get(/^\/meals\/calendar\/new$/, c =>
    c.render('Plan or log meal', newMealEntryView(c.selected, app.meals.meals(), app.meals.foods())));
  post(/^\/meals\/calendar\/new$/, c => added('/meals/calendar/' + app.meals.addEntry(c.fields)));
  get(/^\/meals\/calendar\/(\d+)$/, (c, m) => {
    const entry = app.meals.getEntry(numeric(m));
    return c.render((entry.planned ?? entry.eaten).name, mealEntryView(entry, app.meals.meals(), app.meals.foods()));
  });
  post(/^\/meals\/calendar\/(\d+)$/, (c, m) => {
    const result = app.meals.updateEntry(numeric(m), c.fields);
    return result.removed ? {
      location: '/meals?' + new URLSearchParams({ date: result.date, done: 'mealRemoved' }).toString(),
    } : saved('/meals/calendar/' + numeric(m));
  });

  get(/^\/training$/, c => {
    const range = week(c.selected);
    return c.render('Training', trainingView(app.training.sessions(range.from, range.to), c.selected, range, c.today));
  });
  get(/^\/training\/exercises$/, c => c.render('Exercise library',
    trainingLibraryView('Saved exercises', '/training/exercises', app.training.exercises(), item => item.equipment)));
  get(/^\/training\/exercises\/new$/, c => c.render('Add exercise', exerciseEditor()));
  post(/^\/training\/exercises\/new$/, c =>
    added('/training/exercises/' + app.training.saveExercise(c.fields)));
  get(/^\/training\/exercises\/(\d+)$/, (c, m) => {
    const item = app.training.exercise(numeric(m));
    return c.render(item.name, exerciseEditor(item));
  });
  post(/^\/training\/exercises\/(\d+)$/, (c, m) => {
    app.training.saveExercise(c.fields, numeric(m));
    return saved('/training/exercises/' + numeric(m));
  });
  post(/^\/training\/exercises\/(\d+)\/archive$/, (c, m) => {
    app.training.archiveExercise(numeric(m), c.fields);
    return saved('/training/exercises/' + numeric(m));
  });
  get(/^\/training\/routines$/, c => c.render('Workout plans',
    trainingLibraryView('Saved plans', '/training/routines', app.training.routines(), item => item.notes)));
  get(/^\/training\/routines\/new$/, c => c.render('New workout plan', routineEditor()));
  post(/^\/training\/routines\/new$/, c =>
    added('/training/routines/' + app.training.saveRoutine(c.fields)));
  get(/^\/training\/routines\/(\d+)$/, (c, m) => {
    const item = app.training.routine(numeric(m));
    return c.render(item.name, routineEditor(item, app.training.routineItems(item.id), app.training.exercises()));
  });
  post(/^\/training\/routines\/(\d+)$/, (c, m) => {
    app.training.saveRoutine(c.fields, numeric(m));
    return saved('/training/routines/' + numeric(m));
  });
  post(/^\/training\/routines\/(\d+)\/change$/, (c, m) => {
    app.training.changeRoutine(numeric(m), c.fields);
    return saved('/training/routines/' + numeric(m));
  });
  get(/^\/training\/sessions\/quick$/, c =>
    c.render('Start a workout', quickWorkoutView(c.selected, app.training.exercises())));
  post(/^\/training\/sessions\/quick$/, c => ({
    location: '/training/sessions/' + app.training.startUnplanned(c.fields) + '?done=workoutStarted',
  }));
  get(/^\/training\/sessions\/new$/, c =>
    c.render('Schedule workout', newSessionView(c.selected, app.training.routines())));
  post(/^\/training\/sessions\/new$/, c => ({
    location: '/training/sessions/' + app.training.schedule(c.fields) + '?done=scheduled',
  }));
  get(/^\/training\/sessions\/(\d+)$/, (c, m) => {
    const item = app.training.session(numeric(m));
    return c.render(item.title, sessionView(item, app.training.sets(item.id), app.training.sessionExercises(item.id)));
  });
  post(/^\/training\/sessions\/(\d+)$/, (c, m) => {
    app.training.changeSession(numeric(m), c.fields);
    return saved('/training/sessions/' + numeric(m));
  });
  post(/^\/training\/sessions\/(\d+)\/sets$/, (c, m) => {
    app.training.addSet(numeric(m), c.fields);
    return saved('/training/sessions/' + numeric(m));
  });
  post(/^\/training\/sessions\/(\d+)\/sets\/(\d+)$/, (c, m) => {
    app.training.editSet(numeric(m), id(m[2]), c.fields);
    return saved('/training/sessions/' + numeric(m));
  });

  return function matchRoute(method, path) {
    for (const route of definitions) {
      const match = route.pattern.exec(path);
      if (match && method === route.method) return ctx => route.action(ctx, match);
    }
    return null;
  };
}

export function context(url, today, demo, fields = {}) {
  const path = url.pathname;
  return {
    params: url.searchParams,
    today,
    fields,
    get selected() { return url.searchParams.has('date') ? day(url.searchParams.get('date')) : today; },
    render(title, content, options = {}) {
      const notice = url.searchParams.get('done');
      return { content: page(title, content, { path, demo,
        notice: Object.hasOwn(notices, notice) ? notices[notice] : undefined, ...options }) };
    },
  };
}

export function errorView(path, demo, status, message) {
  const root = ['/money', '/meals', '/training', '/checklist', '/week'].find(value => path === value || path.startsWith(value + '/')) ?? '/week';
  const title = status === 404 ? 'Page not found' : status === 409 ? 'Changes could not be saved' : 'Request could not be completed';
  return page(title, `<p class="notice" role="alert">${html(message)}</p>
    <p>Use your browser’s Back button to review the form or <a href="${href(root)}">return to the overview</a>.</p>`,
  { path, demo });
}
