import { card, field, link, html, select, stat, table, tag } from './html.js';
import { dateLabel, money } from './values.js';

export function registerView(result, categories, selected) {
  const { filters, totals, rows, current, pages } = result;
  const path = '/money/transactions';
  const controls = `<form method="get" action="${path}">
    <div class="form-grid">
      ${field('from', 'From date', filters.from, { type: 'date' })}
      ${field('to', 'Through date', filters.to, { type: 'date' })}
      ${select('kind', 'Transaction type', [['all', 'All types'], ['expense', 'Expenses'], ['payment', 'Bill payments']],
        filters.kind ?? 'all', { required: false })}
      ${select('category', 'Category', [['all', 'All categories'],
        ...categories.map(item => [item.id, item.name + (item.archived ? ' (archived)' : '')])],
        filters.category ?? 'all', { required: false })}
    </div>
    ${field('q', 'Search names and notes', filters.q, { required: false, maxLength: 80 })}
    <div class="button-row"><button>Apply filters</button>${link(path, 'Reset filters', { date: selected })}</div>
  </form>`;
  const transactionRows = rows.map(item => [
    item.kind === 'expense' ? link('/money/expenses/' + item.record_id, item.title) :
      link('/money/bills/' + item.record_id + '/payments/' + item.due_day, item.title),
    dateLabel(item.day), item.kind === 'expense' ? tag('Expense') : tag('Bill payment', 'done'),
    html(item.category), money(item.amount), html(item.notes || '—'),
  ]);
  const pagination = pages > 1 ? `<nav class="button-row quick" aria-label="Transaction pages">
    ${current > 1 ? link(path, 'Previous page', { ...filters, page: current - 1 }) : ''}
    <span>Page ${current} of ${pages}</span>
    ${current < pages ? link(path, 'Next page', { ...filters, page: current + 1 }) : ''}
  </nav>` : '';
  return `<p>${link('/money', 'Money overview', { date: selected })}</p>
    ${card('Filters', controls)}
    <section class="summary" aria-label="Matching totals">
      ${stat('Matching transactions', totals.count)}
      ${stat('Expenses', money(totals.expenses))}
      ${stat('Bill payments', money(totals.payments))}
      ${stat('Total spent', money(totals.total))}
    </section>
    ${card('Transaction results', table(['Transaction', 'Date', 'Type', 'Category', 'Amount', 'Notes'],
      transactionRows, 'No transactions match these filters.') + pagination)}`;
}
