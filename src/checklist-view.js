import { checklistAreas } from './checklist.js';
import { card, empty, field, form, html, link, notes, select, stat, stateLabel, tag, weekPicker } from './html.js';
import { dateLabel } from './values.js';

export function checklistLink(item) {
  return `<li>${tag(item.completed_day ? 'Done' : 'To do', item.completed_day ? 'done' : 'neutral')}
    ${link('/checklist/' + item.id, item.title)} <small>${stateLabel(item.area)}</small></li>`;
}

export function checklistView(board, selected, today) {
  return weekPicker('/checklist', selected, board.range, today) + `
    <section class="summary" aria-label="Checklist totals">
      ${stat('Open', board.count - board.completed)}
      ${stat('Completed', board.completed)}
    </section>
    <div class="button-row quick">${link('/checklist/new', 'Add checklist item', { date: selected }, 'button')}</div>
    <div class="week-grid">${[...board.groups].map(([date, items]) => `<section class="day-card">
      <header><h2>${dateLabel(date)}</h2></header>
      ${items.length ? `<ul class="day-list">${items.map(checklistLink).join('')}</ul>` : empty('No checklist items.')}
    </section>`).join('')}</div>`;
}

export function checklistEditor(item, selected) {
  const path = item ? '/checklist/' + item.id : '/checklist/new';
  const editable = !item?.completed_day;
  const edit = editable ? form(path,
    field('title', 'Item name', item?.title, { maxLength: 80 }) +
    '<div class="form-grid">' +
    field('day', 'Planned date', item?.day ?? selected, { type: 'date' }) +
    select('area', 'Area', checklistAreas.map(value => [value, stateLabel(value)]), item?.area) + '</div>' +
    notes('notes', 'Notes', item?.notes), item ? 'Save item' : 'Create item',
    { fields: item ? { version: item.version } : {} }) :
    `<dl class="details">
      <div><dt>Planned</dt><dd>${dateLabel(item.day)}</dd></div>
      <div><dt>Completed</dt><dd>${dateLabel(item.completed_day)}</dd></div>
      <div><dt>Area</dt><dd>${stateLabel(item.area)}</dd></div>
    </dl>${item.notes ? `<p class="preserve-lines">${html(item.notes)}</p>` : ''}`;
  const actions = item ? `<div class="button-row">${form(path + '/change', '',
    editable ? 'Mark done' : 'Reopen item', {
      fields: { version: item.version, action: editable ? 'complete' : 'reopen' }, className: 'inline',
    })}
    ${editable ? form(path + '/change', '', 'Remove item', {
      fields: { version: item.version, action: 'remove' }, className: 'inline', danger: true,
    }) : ''}</div>` : '';
  return `<p>${link('/checklist', 'Back to checklist', { date: item?.day ?? selected })}</p>` +
    card('Item details', edit) + actions;
}
