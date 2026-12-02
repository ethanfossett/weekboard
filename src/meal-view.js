import { activeArchiveForm, card, empty, field, form, html, identifierOptions, link, notes, select,
  stateLabel, stat, table, tag, weekPicker } from './html.js';
import { goalComparison } from './nutrition-goal-view.js';
import { mealSlots, nutritionTotal } from './meals.js';
import { dateLabel, grams, scaledText } from './values.js';

function macros(total) {
  return `${total.calories.toLocaleString('en-US')} kcal · Protein ${grams(total.protein)}
    · Carbs ${grams(total.carbs)} · Fat ${grams(total.fat)}`;
}

const slotPicker = current => select('slot', 'Meal slot', mealSlots.map(key => [key, stateLabel(key)]), current);
const quantityField = value => field('quantity', 'Servings', value, { type: 'number', min: '.01', max: 100, step: '.01' });

export function mealsView(journal, selected, today) {
  return weekPicker('/meals', selected, journal.range, today) + `
    <div class="button-row quick">
      ${link('/meals/calendar/new', 'Plan or log meal', { date: selected }, 'button')}
      ${link('/meals/recipes', 'Saved meals', {}, 'button secondary')}
      ${link('/meals/foods', 'Food library', {}, 'button secondary')}
      ${link('/meals/targets', 'Nutrition targets', { date: selected }, 'button secondary')}
    </div>
    <div class="week-grid">${journal.days.map(item => `<section class="day-card">
      <header><h2>${dateLabel(item.date)}</h2>
        ${link('/meals/calendar/new', 'Add meal', { date: item.date })}</header>
      ${item.rows.length ? `<ul class="day-list">${item.rows.map(row => `<li>
        ${tag(stateLabel(row.slot), 'meal')}
        ${link('/meals/calendar/' + row.id, (row.eaten ?? row.planned).name)}
        <small>${stateLabel(row.status)}</small>
      </li>`).join('')}</ul>` : empty('No meals recorded.')}
      ${item.goal ? goalComparison(item.totals, item.goal) :
        item.rows.some(row => row.eaten) ? `<p class="subtle">Logged: ${macros(item.totals)}</p>` : ''}
    </section>`).join('')}</div>`;
}

export function foodListView(foods) {
  return `<div class="button-row">${link('/meals', 'Meal calendar')}
    ${link('/meals/foods/new', 'Add food', {}, 'button')}</div>
    ${card('Saved foods', table(['Food', 'Serving', 'Calories', 'Protein', 'Carbs', 'Fat'], foods.map(item => [
      link('/meals/foods/' + item.id, item.name) + (item.archived ? ' ' + tag('Archived') : ''),
      html(item.serving), String(item.calories), grams(item.protein), grams(item.carbs), grams(item.fat),
    ]), 'Add a food with its serving and nutrition values.'))}`;
}

export function foodEditor(item) {
  const path = item ? '/meals/foods/' + item.id : '/meals/foods/new';
  return `<p>${link('/meals/foods', 'Food library')}</p>` +
    card('Values per serving', form(path,
      field('name', 'Food name', item?.name, { maxLength: 80 }) +
      field('serving', 'Serving label', item?.serving, { maxLength: 48, placeholder: 'One cup' }) +
      '<div class="form-grid">' +
      field('calories', 'Calories', item?.calories ?? 0, { type: 'number', min: 0, max: 10000 }) +
      ['protein', 'carbs', 'fat'].map(key => field(key, stateLabel(key) + ' (g)', scaledText(item?.[key] ?? 0),
        { type: 'number', min: 0, max: 1000, step: '.01' })).join('') + '</div>', 'Save food',
      { fields: item ? { version: item.version } : {} }) +
      (item ? activeArchiveForm(path + '/archive', item) : ''));
}

export function recipeListView(recipes) {
  return `<div class="button-row">${link('/meals', 'Meal calendar')}
    ${link('/meals/recipes/new', 'New saved meal', {}, 'button')}</div>` +
    card('Saved meals', recipes.length ? `<ul class="record-list">${recipes.map(item => `<li>
      ${link('/meals/recipes/' + item.id, item.name)}
      ${item.archived ? tag('Archived') : ''}
      ${item.notes ? `<p>${html(item.notes)}</p>` : ''}
    </li>`).join('')}</ul>` : empty('Create a combination of foods you eat together.'));
}

export function recipeEditor(item, members, foods) {
  const path = item ? '/meals/recipes/' + item.id : '/meals/recipes/new';
  const heading = form(path, field('name', 'Meal name', item?.name, { maxLength: 80 }) +
    notes('notes', 'Notes', item?.notes), 'Save meal', { fields: item ? { version: item.version } : {} });
  if (!item) return `<p>${link('/meals/recipes', 'Saved meals')}</p>` + card('Create a saved meal', heading);
  const choices = identifierOptions(foods).filter(([id]) => !members.some(member => member.food_id === id));
  const action = (name, button) => form(path + '/change', '', button, {
    fields: { action: name, version: item.version }, className: 'inline',
  });
  const list = table(['Food', 'Serving', 'Servings', 'Change'], members.map(member => [
    link('/meals/foods/' + member.food_id, member.name) + (member.archived ? ' ' + tag('Archived') : ''),
    html(member.serving), scaledText(member.quantity),
    item.archived ? '—' : form(path + '/change', quantityField(scaledText(member.quantity)), 'Update', {
      fields: { action: 'update', version: item.version, member: member.id }, className: 'inline',
    }) + form(path + '/change', '', 'Remove', {
      fields: { action: 'remove', version: item.version, member: member.id }, className: 'inline', danger: true,
    }),
  ]), 'No foods in this meal yet.');
  const add = choices.length && !item.archived ?
    form(path + '/change', select('food', 'Food', choices) + quantityField('1.00'), 'Add food',
      { fields: { action: 'add', version: item.version } }) :
    empty(item.archived ? 'Restore this meal to edit its foods.' : 'Add another food in the library first.');
  return `<p>${link('/meals/recipes', 'Saved meals')} · ${link('/meals/foods', 'Food library')}</p>` +
    card('Meal details', heading + (item.archived ? action('restore', 'Restore') : action('archive', 'Archive'))) +
    card('Meal foods', list + (members.length ? `<p>${macros(nutritionTotal(members))}</p>` : '')) +
    card('Add food', add);
}

export function newMealEntryView(date, recipes, foods) {
  const baseFields = field('day', 'Date', date, { type: 'date' }) + slotPicker();
  const meals = identifierOptions(recipes);
  const ingredients = identifierOptions(foods);
  const path = '/meals/calendar/new';
  const useMeal = (action, button) => meals.length ? form(path,
    baseFields + select('meal', 'Saved meal', meals) + notes('notes', 'Notes', ''), button,
    { fields: { source: 'meal', action } }) : empty('Create a saved meal first.');
  return `<p>${link('/meals', 'Meal calendar', { date })} · ${link('/meals/recipes', 'Saved meals')}
    · ${link('/meals/foods', 'Food library')}</p><div class="three-col">
    ${card('Plan a saved meal', useMeal('plan', 'Plan meal'))}
    ${card('Log a saved meal', useMeal('log', 'Log meal'))}
    ${card('Log an individual food', ingredients.length ? form(path,
      baseFields + select('food', 'Food', ingredients) + quantityField('1.00') + notes('notes', 'Notes', ''),
      'Log food', { fields: { source: 'food', action: 'log' } }) : empty('Add a food to your library first.'))}
    </div>`;
}

function mealSnapshot(record) {
  if (!record) return empty('No entry.');
  return `<h3>${html(record.name)}</h3><p>${macros(record.totals)}</p>` +
    table(['Food', 'Serving', 'Servings'], record.items.map(item => [
      html(item.name), html(item.serving), scaledText(item.quantity),
    ]), 'No foods recorded.');
}

function loggedMealActions(entry, change, recipes, foods) {
  const values = () => '<div class="form-grid">' + field('day', 'Date eaten', entry.day, { type: 'date' }) +
    slotPicker(entry.slot) + '</div>';
  const path = '/meals/calendar/' + entry.id;
  const correct = (source, content, label) => form(path, values() + content, label, {
    fields: { version: entry.version, action: 'correct', source },
  });
  const dateAndSlot = correct('original', '', 'Save date and slot');
  const mealChoices = identifierOptions(recipes);
  const foodChoices = identifierOptions(foods);
  const replaceMeal = mealChoices.length ? correct('meal',
    select('meal', 'Replacement meal', mealChoices), 'Replace with saved meal') : '';
  const replaceFood = foodChoices.length ? correct('food',
    select('food', 'Replacement food', foodChoices) + quantityField('1.00'), 'Replace with individual food') : '';
  return `<details class="card"><summary>Correct this log</summary><div class="form-grid quick">
    ${dateAndSlot}${replaceMeal}${replaceFood}</div></details>` +
    card('Undo meal log', '<p>' + (entry.planned ? 'This returns the entry to your plan.' :
      'This removes the journal entry.') + '</p>' + change('undo-log', 'Undo log'));
}

export function mealEntryView(entry, recipes, foods) {
  const path = '/meals/calendar/' + entry.id;
  const change = (action, label, contents = '') => form(path, contents, label,
    { fields: { action, version: entry.version } });
  const options = identifierOptions(recipes);
  let actions = '';
  if (entry.status === 'planned') {
    actions = card('Update this plan',
      change('move', 'Move meal', field('day', 'New date', entry.day, { type: 'date' }) + slotPicker(entry.slot)) +
      '<div class="button-row">' + change('log-plan', 'Log the planned meal') +
      change('skip', 'Mark skipped') + '</div>' +
      (options.length ? change('log-other', 'Log a different meal', select('meal', 'Actual meal', options)) : ''));
  }
  if (entry.status === 'skipped') actions = card('Restore this plan', change('restore', 'Restore meal'));
  if (entry.status === 'logged') actions = loggedMealActions(entry, change, recipes, foods);
  return `<p>${link('/meals', 'Meal calendar', { date: entry.day })} · ${dateLabel(entry.day)}
    · ${tag(stateLabel(entry.slot), 'meal')} · ${tag(stateLabel(entry.status))}</p>
    <div class="two-col">${card('Planned', mealSnapshot(entry.planned))}
    ${card('Logged', mealSnapshot(entry.eaten))}</div>
    ${actions}${card('Meal notes', change('notes', 'Save notes', notes('notes', 'Notes', entry.notes)))}`;
}
