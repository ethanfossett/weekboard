import { dateLabel, day, shiftDay } from './values.js';

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => escapes[character]);
}

export function href(path, params = {}) {
  const query = new URLSearchParams(Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== ''));
  return html(path + (query.size ? '?' + query : ''));
}

const navigation = [
  ['/week', 'This week'], ['/money', 'Money'], ['/meals', 'Meals'], ['/training', 'Training'], ['/checklist', 'Checklist'],
];

export function page(title, content, { path = '', demo = false, notice, description } = {}) {
  const current = navigation.find(([url]) => path.startsWith(url))?.[0];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${html(title)} · Weekboard</title>
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="top"><div class="shell top-inner">
    <a class="brand" href="/week"><span aria-hidden="true">◫</span> Weekboard</a>
    <nav aria-label="Main">${navigation.map(([url, label]) =>
      `<a href="${url}"${current === url ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    ${demo ? '<span class="demo-label">Fictional demo</span>' : ''}
  </div></header>
  <main class="shell" id="main">
    <div class="page-title"><h1>${html(title)}</h1>${description ? `<p>${html(description)}</p>` : ''}</div>
    ${notice ? `<p class="notice" role="status">${html(notice)}</p>` : ''}
    ${content}
  </main>
</body>
</html>`;
}

export function card(title, content, extra = '') {
  return `<section class="card"><div class="card-heading"><h2>${html(title)}</h2>${extra}</div>${content}</section>`;
}

export function empty(message) {
  return `<p class="empty">${html(message)}</p>`;
}

export function tag(label, style = 'neutral') {
  return `<span class="tag tag-${style}">${html(label)}</span>`;
}

export function link(path, label, params, className) {
  return `<a href="${href(path, params)}"${className ? ` class="${className}"` : ''}>${html(label)}</a>`;
}

export function hidden(name, value) {
  return `<input type="hidden" name="${html(name)}" value="${html(value)}">`;
}

export function form(path, contents, label = 'Save', { fields = {}, className = '', danger = false } = {}) {
  const inputs = Object.entries(fields).map(([name, value]) => hidden(name, value)).join('');
  return `<form method="post" action="${html(path)}"${className ? ` class="${className}"` : ''}>
    ${inputs}${contents}
    <button type="submit"${danger ? ' class="danger"' : ''}>${html(label)}</button>
  </form>`;
}

export function field(name, label, value, options = {}) {
  const { type = 'text', required = true, maxLength, min, max, step, placeholder } = options;
  return `<label>${html(label)}
    <input name="${html(name)}" type="${type}" value="${html(value)}"${required ? ' required' : ''}
      ${maxLength ? ` maxlength="${maxLength}"` : ''}
      ${min !== undefined ? ` min="${min}"` : ''}
      ${max !== undefined ? ` max="${max}"` : ''}
      ${step !== undefined ? ` step="${step}"` : ''}
      ${placeholder ? ` placeholder="${html(placeholder)}"` : ''}>
  </label>`;
}

export function notes(name, label, value) {
  return `<label>${html(label)}<textarea name="${html(name)}" rows="3" maxlength="500">${html(value)}</textarea></label>`;
}

export function select(name, label, options, current, { required = true } = {}) {
  return `<label>${html(label)}<select name="${html(name)}"${required ? ' required' : ''}>
    ${options.map(([value, label]) => `<option value="${html(value)}"${String(value) === String(current) ? ' selected' : ''}>
      ${html(label)}</option>`).join('')}
  </select></label>`;
}

export function identifierOptions(records, exception) {
  return records.filter(item => !item.archived || item.id === exception)
    .map(item => [item.id, item.name + (item.archived ? ' (archived)' : '')]);
}

export function table(headers, rows, message) {
  if (!rows.length) return empty(message);
  return `<div class="table-wrap"><table>
    <thead><tr>${headers.map(header => `<th scope="col">${html(header)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map((cell, index) =>
      index ? `<td>${cell}</td>` : `<th scope="row">${cell}</th>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
}

export function weekPicker(path, selected, range, today) {
  const prev = shiftDay(range.from, -1);
  const next = shiftDay(range.to, 1);
  const valid = value => { try { day(value); return true; } catch { return false; } };
  return `<div class="week-picker">
    <div><p class="eyebrow">Week of</p><strong>${dateLabel(range.from)} – ${dateLabel(range.to)}</strong></div>
    <div class="button-row">
      ${valid(prev) ? link(path, 'Previous week', { date: prev }, 'button secondary') : ''}
      ${link(path, 'Current week', { date: today }, 'button secondary')}
      ${valid(next) ? link(path, 'Next week', { date: next }, 'button secondary') : ''}
    </div>
    <form method="get" action="${html(path)}" class="inline">
      ${field('date', 'Jump to date', selected, { type: 'date', min: '1900-01-01', max: '2100-12-31' })}
      <button>Go</button>
    </form>
  </div>`;
}

export function stat(name, value, detail = '') {
  return `<div class="stat"><span>${html(name)}</span><strong>${html(value)}</strong>
    ${detail ? `<small>${html(detail)}</small>` : ''}</div>`;
}

export function activeArchiveForm(path, record) {
  return form(path, '', record.archived ? 'Restore' : 'Archive', {
    fields: { version: record.version, archived: record.archived ? 0 : 1 }, className: 'inline',
  });
}

export function stateLabel(value) {
  return String(value).replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
}

export function recordLabel(name, record) {
  return html(name) + (record.archived ? ' ' + tag('Archived') : '');
}
