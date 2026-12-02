import { card, empty, html, link, stat, stateLabel, table, tag } from './html.js';
import { checklistLink } from './checklist-view.js';
import { dateLabel, money, shiftDay } from './values.js';

function navigation(date) {
  const previous = date > '1900-01-01' ? shiftDay(date, -1) : null;
  const next = date < '2100-12-31' ? shiftDay(date, 1) : null;
  return `<div class="button-row">
    ${link('/week', 'Back to week', { date }, 'button secondary')}
    ${previous ? link('/week/day', 'Previous day', { date: previous }, 'button secondary') : ''}
    ${next ? link('/week/day', 'Next day', { date: next }, 'button secondary') : ''}
  </div>`;
}

function financeSection(date, finance) {
  const scheduled = table(['Bill', 'Amount', 'Status'], finance.due.map(row => [
    link('/money/bills/' + row.bill_id, row.name, { due: row.due_day }),
    money(row.amount),
    row.paid_day ? tag('Paid', 'done') : tag('Unpaid', 'money'),
  ]), 'No bills are due on this date.');
  const payments = finance.paid.map(row => [
    link('/money/bills/' + row.bill_id + '/payments/' + row.due_day, row.name),
    'Bill payment', html(row.category), money(row.amount),
  ]);
  const expenses = finance.spent.map(row => [
    link('/money/expenses/' + row.id, row.label),
    'Expense', html(row.category), money(row.amount),
  ]);
  return `<div class="two-col">
    ${card('Bills due', scheduled)}
    ${card('Spending recorded', table(['Transaction', 'Type', 'Category', 'Amount'], [...payments, ...expenses],
      'No payments or expenses recorded on this date.'), link('/money/expenses/new', 'Log expense', { date }))}
  </div>`;
}

function mealsSection(date, meals) {
  const rows = meals.map(item => [
    link('/meals/calendar/' + item.id, (item.eaten ?? item.planned).name),
    stateLabel(item.slot),
    tag(stateLabel(item.status), item.eaten ? 'done' : 'meal'),
    item.eaten ? item.eaten.totals.calories.toLocaleString('en-US') + ' kcal' : '—',
  ]);
  return card('Meals', table(['Meal', 'Slot', 'Status', 'Logged calories'], rows, 'No meals recorded on this date.'),
    link('/meals/calendar/new', 'Plan or log meal', { date }));
}

function trainingSection(date, workouts) {
  const rows = workouts.map(({ session, totals }) => [
    link('/training/sessions/' + session.id, session.title),
    tag(stateLabel(session.status), session.status === 'completed' ? 'done' : 'training'),
    String(totals.sets),
    String(totals.reps),
  ]);
  return card('Training', table(['Workout', 'Status', 'Sets logged', 'Reps'], rows, 'No workouts on this date.'),
    link('/training/sessions/new', 'Schedule workout', { date }));
}

export function dayView(board) {
  const { date, finance, meals, workouts, tasks } = board;
  return navigation(date) + `
    <section class="summary quick" aria-label="Day totals">
      ${stat('Bills still due', money(finance.totals.due))}
      ${stat('Spent', money(finance.totals.paid + finance.totals.expenses))}
      ${stat('Meals logged', meals.filter(item => item.eaten).length)}
      ${stat('Checklist complete', tasks.filter(item => item.completed_day).length + ' of ' + tasks.length)}
    </section>
    ${financeSection(date, finance)}
    <div class="two-col">
      ${mealsSection(date, meals)}
      ${trainingSection(date, workouts)}
    </div>
    ${card('Checklist', tasks.length ? '<ul class="day-list">' + tasks.map(checklistLink).join('') + '</ul>' :
      empty('No checklist items on this date.'), link('/checklist/new', 'Add item', { date }))}
  `;
}

export function dayTitle(date) {
  return dateLabel(date) + ', ' + date.slice(0, 4);
}
