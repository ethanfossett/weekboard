import { card, field, form, html, link, notes, stateLabel, table, tag } from './html.js';
import { dateLabel, grams, scaledText } from './values.js';

function title(record) {
  return dateLabel(record.start_day) + ', ' + record.start_day.slice(0, 4);
}

function calories(number) {
  return new Intl.NumberFormat('en-US').format(number) + ' kcal';
}

function nutrientAmount(key, value) {
  return key === 'calories' ? calories(value) : grams(value);
}

const nutrients = ['calories', 'protein', 'carbs', 'fat'];

export function goalComparison(actual, goal) {
  return `<dl class="targets">${nutrients.map(key => {
    const value = actual[key];
    const target = goal[key];
    const difference = value - target;
    const detail = difference === 0 ? 'At target' :
      nutrientAmount(key, Math.abs(difference)) + (difference > 0 ? ' above' : ' remaining');
    return `<div><dt>${stateLabel(key)}</dt><dd>${nutrientAmount(key, value)} / ${nutrientAmount(key, target)}
      <small>${detail}</small></dd></div>`;
  }).join('')}</dl>`;
}

export function goalsPage(records, current, date) {
  return `<div class="button-row">
    ${link('/meals', 'Meal calendar', { date })}
    ${link('/meals/targets/new', 'Add nutrition target', { date }, 'button')}
  </div>` + card('Daily targets by start date', '<p>Each target applies from its start date until the next one.</p>' +
    table(['From', 'Calories', 'Protein', 'Carbs', 'Fat', 'Notes'], records.map(item => [
      link('/meals/targets/' + item.id, title(item)) + (item.id === current?.id ? ' ' + tag('Current', 'done') : ''),
      calories(item.calories), grams(item.protein), grams(item.carbs), grams(item.fat), html(item.notes || '—'),
    ]), 'No daily targets saved.'));
}

export function editGoal(record, date) {
  const path = '/meals/targets/' + (record?.id ?? 'new');
  const formFields = '<div class="form-grid">' +
    field('start', 'Start date', record?.start_day ?? date, { type: 'date' }) +
    field('calories', 'Calories (kcal)', record?.calories ?? '', { type: 'number', min: 1, max: 10000 }) +
    nutrients.slice(1).map(key => field(key, stateLabel(key) + ' (g)', scaledText(record?.[key] ?? 0),
      { type: 'number', min: 0, max: 1000, step: '0.01' })).join('') +
    '</div>' + notes('notes', 'Notes', record?.notes);
  const remove = record ? card('Remove this target',
    '<p>Days will use the previous target, when one exists. Meal logs stay intact.</p>' +
    form(path + '/remove', '', 'Remove target', { fields: { version: record.version }, danger: true })) : '';
  return `<p>${link('/meals/targets', 'Back to nutrition targets')}</p>` +
    card('Set your own daily amounts', form(path, formFields, 'Save target', {
      fields: record ? { version: record.version } : {},
    })) + remove;
}
