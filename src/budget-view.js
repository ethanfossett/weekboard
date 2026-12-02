import { card, empty, field, form, html, identifierOptions, link, notes, select, stat, table, tag } from './html.js';
import { money, scaledText } from './values.js';

const amountField = value => field('amount', 'Monthly limit ($)', value, { type: 'number', min: '0.01', step: '0.01' });

export function budgetView(board, categories) {
  const { range, rows, totals } = board;
  const existing = new Set(rows.filter(row => row.id).map(row => row.category_id));
  const available = identifierOptions(categories.filter(item => !existing.has(item.id)));
  const filters = `<form method="get" action="/money/budgets" class="inline">
    ${field('month', 'Budget month (YYYY-MM)', range.month, { maxLength: 7, placeholder: '2030-05' })}
    <button>Show month</button>
  </form>`;
  const create = available.length ? form('/money/budgets',
    select('category', 'Category', available) + amountField('') + notes('notes', 'Notes', ''),
    'Set monthly limit', { fields: { month: range.month } }) :
    empty('Every active category has a limit for this month, or no active categories exist.');
  return `<p>${link('/money', 'Money overview', { date: range.first })} · ${link('/money/categories', 'Manage categories')}</p>
    ${filters}
    <section class="summary" aria-label="Budget totals">
      ${stat('Planned limits', money(totals.planned))}
      ${stat('Actual spending', money(totals.spending))}
      ${stat('Spending without a limit', money(totals.unbudgeted))}
      ${stat('Remaining across budgeted categories', money(totals.planned - totals.budgetedSpending))}
    </section>
    <div class="two-col">
      ${card('Spending by category', table(['Category', 'Limit', 'Spent', 'Remaining'], rows.map(row => [
        (row.id ? link('/money/budgets/' + row.id, row.name) : html(row.name)) +
          (row.archived ? ' ' + tag('Archived') : ''),
        row.id ? money(row.amount) : '—', money(row.spent),
        row.id ? (row.spent > row.amount ? tag(money(row.amount - row.spent), 'money') : money(row.amount - row.spent)) : '—',
      ]), 'No activity or limits this month.'))}
      ${card('Add a category limit', create)}
    </div>`;
}

export function budgetEditor(record, category) {
  const path = '/money/budgets/' + record.id;
  return `<p>${link('/money/budgets', 'Back to monthly budgets', { month: record.month })}</p>` +
    card('Edit limit for ' + category.name + ' · ' + record.month, form(path,
      amountField(scaledText(record.amount)) + notes('notes', 'Notes', record.notes), 'Save limit',
      { fields: { version: record.version } })) +
    card('Remove limit', '<p>Expenses and payments stay in the transaction register.</p>' +
      form(path + '/remove', '', 'Remove limit', { fields: { version: record.version }, danger: true }));
}
