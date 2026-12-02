import { card, empty, html, link, stat, stateLabel, tag, weekPicker } from './html.js';
import { checklistLink } from './checklist-view.js';
import { dateLabel, money } from './values.js';

function billLink(item) {
  const state = item.paid_day ? tag('Paid', 'done') : tag('Due', 'money');
  return `<li>${state}${link('/money/bills/' + item.bill_id, item.name, { due: item.due_day })}
    <small>${money(item.amount)}</small></li>`;
}

function mealLink(item) {
  const source = item.eaten ?? item.planned;
  return `<li>${tag(stateLabel(item.slot), 'meal')}
    ${link('/meals/calendar/' + item.id, source.name)}
    <small>${stateLabel(item.status)}</small></li>`;
}

function workoutLink(item) {
  return `<li>${tag('Training', 'training')}${link('/training/sessions/' + item.id, item.title)}
    <small>${stateLabel(item.status)}</small></li>`;
}

function dailyCard(item, today) {
  const contents = [...item.bills.map(billLink), ...item.meals.map(mealLink), ...item.workouts.map(workoutLink),
    ...item.tasks.map(checklistLink)];
  return `<section class="day-card${item.day === today ? ' is-today' : ''}">
    <header><h2>${link('/week/day', dateLabel(item.day), { date: item.day })}</h2>${item.day === today ? tag('Today', 'done') : ''}</header>
    ${contents.length ? `<ul class="day-list">${contents.join('')}</ul>` : empty('Nothing scheduled.')}
  </section>`;
}

export function overviewView(board, selected, today) {
  const { range, finance, days } = board;
  const meals = days.flatMap(item => item.meals);
  const workouts = days.flatMap(item => item.workouts);
  const logged = meals.filter(item => item.eaten).length;
  const done = workouts.filter(item => item.status === 'completed').length;
  const open = finance.open.filter(item => item.due_day < today);
  return weekPicker('/week', selected, range, today) +
    `<section class="summary" aria-label="Weekly totals">
      ${stat('Bills still due', money(finance.totals.due), finance.open.length + ' open occurrences')}
      ${stat('Spent this week', money(finance.totals.expenses + finance.totals.paid), 'Expenses and recorded bill payments')}
      ${stat('Meals logged', logged, meals.filter(item => item.status === 'planned').length + ' planned')}
      ${stat('Workouts completed', done, workouts.filter(item => item.status === 'planned').length + ' scheduled')}
    </section>
    <div class="button-row quick">
      ${link('/money/expenses/new', 'Log an expense', { date: selected }, 'button')}
      ${link('/meals/calendar/new', 'Plan or log a meal', { date: selected }, 'button secondary')}
      ${link('/training/sessions/new', 'Schedule a workout', { date: selected }, 'button secondary')}
      ${link('/checklist/new', 'Add a checklist item', { date: selected }, 'button secondary')}
    </div>
    ${open.length ? card('Still due this week', `<ul class="day-list">${open.map(billLink).join('')}</ul>`) : ''}
    <div class="week-grid">${days.map(item => dailyCard(item, today)).join('')}</div>`;
}
