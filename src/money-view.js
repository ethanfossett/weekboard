import { activeArchiveForm, card, empty, field, form, html, identifierOptions, link, notes,
  recordLabel, select, stat, stateLabel, table, tag, weekPicker } from './html.js';
import { cadences } from './money.js';
import { dateLabel, money, scaledText } from './values.js';

const amountField = (value, label = 'Amount ($)') => field('amount', label, value,
  { type: 'number', min: '.01', step: '.01', max: '9999999.99' });

export function financeView(finance, { selected, range, today }) {
  const { totals, due, paid, spent, categories } = finance;
  return weekPicker('/money', selected, range, today) + `
    <section class="summary" aria-label="Money totals">
      ${stat('Unpaid bills due', money(totals.due), 'Due during the selected week')}
      ${stat('Recorded bill payments', money(totals.paid), 'Paid during the selected week')}
      ${stat('Other expenses', money(totals.expenses), 'Logged during the selected week')}
      ${stat('Total spent', money(totals.paid + totals.expenses), 'Payments and other expenses')}
    </section>
    <div class="button-row quick">
      ${link('/money/expenses/new', 'Log expense', { date: selected }, 'button')}
      ${link('/money/bills', 'Manage bills', {}, 'button secondary')}
      ${link('/money/categories', 'Manage categories', {}, 'button secondary')}
      ${link('/money/budgets', 'Monthly budgets', { date: selected }, 'button secondary')}
      ${link('/money/transactions', 'Browse transactions', { date: selected }, 'button secondary')}
    </div>
    ${card('Bill occurrences', table(['Bill', 'Due', 'Category', 'Amount', 'Status'], due.map(item => [
      link('/money/bills/' + item.bill_id, item.name, { due: item.due_day }), dateLabel(item.due_day),
      html(item.category), money(item.amount), item.paid_day ? tag('Paid', 'done') : tag('Unpaid', 'money'),
    ]), 'No bills due this week.'))}
    ${card('Paid this week', table(['Bill', 'Paid on', 'Originally due', 'Amount'], paid.map(item => [
      link('/money/bills/' + item.bill_id, item.name), dateLabel(item.paid_day), dateLabel(item.due_day), money(item.amount),
    ]), 'No bill payments recorded this week.'))}
    <div class="two-col">
      ${card('Expense log', table(['Expense', 'Day', 'Category', 'Amount'], spent.map(item => [
        link('/money/expenses/' + item.id, item.label), dateLabel(item.day), html(item.category), money(item.amount),
      ]), 'No expenses logged this week.'))}
      ${card('Spending by category', table(['Category', 'Spent'], categories.map(([name, cents]) => [
        html(name), money(cents),
      ]), 'No spending to group this week.'))}
    </div>`;
}

export function billListView(bills) {
  return `<div class="button-row">${link('/money', 'Money overview')}${link('/money/bills/new', 'Add bill', {}, 'button')}</div>
    ${card('Saved bills', table(['Bill', 'Amount', 'First due', 'Cadence', 'Category'], bills.map(item => [
      link('/money/bills/' + item.id, item.name) + (item.archived ? ' ' + tag('Archived') : ''),
      money(item.amount), dateLabel(item.first_due), stateLabel(item.cadence), html(item.category),
    ]), 'No bills saved yet.'))}`;
}

export function billEditor(item, categories, history, due, today) {
  const path = item ? '/money/bills/' + item.id : '/money/bills/new';
  const choices = identifierOptions(categories, item?.category_id);
  const billForm = choices.length ? form(path,
    field('name', 'Bill name', item?.name, { maxLength: 80 }) +
    select('category', 'Category', choices, item?.category_id) +
    '<div class="form-grid">' + amountField(item ? scaledText(item.amount) : '') +
    field('firstDue', 'First due date', item?.first_due ?? today, { type: 'date' }) +
    select('cadence', 'Cadence', cadences.map(item => [item, stateLabel(item)]), item?.cadence) + '</div>' +
    notes('notes', 'Notes', item?.notes), item ? 'Save bill' : 'Create bill',
    { fields: item ? { version: item.version } : {} }) : empty('Create an active category before adding a bill.');
  const paid = history.find(item => item.due_day === due);
  const payment = paid ? card('Payment recorded',
    `<p>This occurrence was paid on ${dateLabel(paid.paid_day)}.</p>
       <p>${link(path + '/payments/' + paid.due_day, 'View or correct payment')}</p>`) :
    item && !item.archived ? card('Record a payment', form(path + '/pay',
      '<div class="form-grid">' +
      field('due', 'Occurrence due date', due ?? item.first_due, { type: 'date' }) +
      field('paid', 'Paid on', today, { type: 'date' }) +
      amountField(scaledText(item.amount), 'Amount paid ($)') + '</div>' +
      notes('notes', 'Payment notes', ''), 'Mark occurrence paid', { fields: { version: item.version } })) : '';
  return `<p>${link('/money/bills', 'Back to bills')} · ${link('/money/categories', 'Manage categories')}</p>
    ${card(item ? 'Bill details' : 'Bill setup', billForm + (item ? activeArchiveForm(path + '/archive', item) : ''))}
    ${payment}
    ${item ? card('Payment history', table(['Originally due', 'Paid on', 'Amount', 'Notes'], history.map(row => [
      link(path + '/payments/' + row.due_day, dateLabel(row.due_day)),
      dateLabel(row.paid_day), money(row.amount), html(row.notes || '—'),
    ]), 'No payments recorded.')) : ''}`;
}

export function categoryView(categories, current) {
  return `<p>${link('/money', 'Money overview')}</p><div class="two-col">
    ${card('Categories', categories.length ? `<ul class="record-list">${categories.map(item => `<li>
      ${link('/money/categories/' + item.id, item.name)} ${item.archived ? tag('Archived') : ''}
    </li>`).join('')}</ul>` : empty('Add a category to start organizing spending.'))}
    ${card(current ? 'Edit category' : 'Add a category', form(current ? '/money/categories/' + current.id : '/money/categories',
      field('name', 'Category name', current?.name, { maxLength: 80 }), 'Save category',
      { fields: current ? { version: current.version } : {} })) }
    ${current ? `<div>${activeArchiveForm('/money/categories/' + current.id + '/archive', current)}
      ${link('/money/categories', 'Add another category')}</div>` : ''}
    </div>`;
}

export function expenseEditor(item, categories, selected) {
  const choices = identifierOptions(categories, item?.category_id);
  const path = item ? '/money/expenses/' + item.id : '/money/expenses/new';
  const editor = choices.length ? form(path,
    field('label', 'Expense name', item?.label, { maxLength: 80 }) +
    select('category', 'Category', choices, item?.category_id) +
    '<div class="form-grid">' + field('day', 'Date', item?.day ?? selected, { type: 'date' }) +
    amountField(item ? scaledText(item.amount) : '') + '</div>' +
    notes('notes', 'Notes', item?.notes), 'Save expense',
    { fields: item ? { version: item.version } : {} }) : empty('Add an active category before logging an expense.');
  return `<p>${link('/money', 'Money overview', { date: item?.day ?? selected })} ·
    ${link('/money/categories', 'Manage categories')}</p>
    ${card('Expense details', editor)}
    ${item ? card('Remove expense', '<p>This removes the expense from your totals.</p>' +
      form(path + '/remove', '', 'Remove expense', { fields: { version: item.version }, danger: true })) : ''}`;
}

export function paymentEditor(item, payment) {
  const billPath = '/money/bills/' + item.id;
  const editPath = billPath + '/payments/' + payment.due_day;
  const fields = '<div class="form-grid">' +
    field('paid', 'Paid on', payment.paid_day, { type: 'date' }) +
    amountField(scaledText(payment.amount), 'Amount paid ($)') + '</div>' +
    notes('notes', 'Payment notes', payment.notes);
  const about = `<p>The bill was due ${dateLabel(payment.due_day)}. Changes update spending totals on the paid date.</p>`;
  return `<p>${link(billPath, 'Back to bill', { due: payment.due_day })} ·
    ${link('/money/transactions', 'Transactions', { date: payment.paid_day, kind: 'payment' })}</p>` +
    card(payment.name, about + form(editPath, fields, 'Save payment correction',
      { fields: { version: payment.version } }));
}
