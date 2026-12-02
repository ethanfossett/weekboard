import { activeArchiveForm, card, empty, field, form, html, identifierOptions, link, notes,
  select, stateLabel, table, tag, weekPicker } from './html.js';
import { trainingTotals } from './training.js';
import { dateLabel, scaledText } from './values.js';

const loadField = value => field('load', 'Load (kg)', value, { type: 'number', min: 0, max: 1000, step: '.01' });
const repField = value => field('reps', 'Reps', value, { type: 'number', min: 1, max: 1000 });

function workoutBadge(status) {
  return tag(stateLabel(status), status === 'completed' ? 'done' : 'training');
}

export function trainingView(sessions, selected, range, today) {
  const inDay = new Map(range.days.map(date => [date, []]));
  for (const item of sessions) inDay.get(item.day).push(item);
  return weekPicker('/training', selected, range, today) + `
    <div class="button-row quick">
      ${link('/training/sessions/new', 'Schedule a workout', { date: selected }, 'button')}
      ${link('/training/sessions/quick', 'Start without a plan', { date: selected }, 'button secondary')}
      ${link('/training/routines', 'Workout plans', {}, 'button secondary')}
      ${link('/training/exercises', 'Exercise library', {}, 'button secondary')}
    </div>
    <div class="week-grid">${[...inDay.entries()].map(([date, rows]) => `<section class="day-card">
      <header><h2>${dateLabel(date)}</h2>${link('/training/sessions/new', 'Add workout', { date })}</header>
      ${rows.length ? `<ul class="day-list">${rows.map(row => `<li>${workoutBadge(row.status)}
        ${link('/training/sessions/' + row.id, row.title)}<small>${row.routine_id ? row.planned.length + (row.planned.length === 1 ? ' exercise' : ' exercises') : 'Unplanned'}</small>
      </li>`).join('')}</ul>` : empty('No workouts scheduled.')}</section>`).join('')}</div>`;
}

export function trainingLibraryView(title, path, records, more) {
  return `<div class="button-row">${link('/training', 'Training calendar')}
    ${link(path + '/new', 'Add ' + (path.endsWith('routines') ? 'workout plan' : 'exercise'), {}, 'button')}</div>` +
    card(title, records.length ? `<ul class="record-list">${records.map(item => `<li>
      ${link(path + '/' + item.id, item.name)} ${item.archived ? tag('Archived') : ''}
      ${more(item) ? `<p>${html(more(item))}</p>` : ''}
    </li>`).join('')}</ul>` : empty('Nothing saved yet.'));
}

export function exerciseEditor(record) {
  const path = record ? '/training/exercises/' + record.id : '/training/exercises/new';
  return `<p>${link('/training/exercises', 'Exercise library')}</p>` +
    card('Exercise details', form(path,
      field('name', 'Exercise name', record?.name, { maxLength: 80 }) +
      field('equipment', 'Equipment', record?.equipment, { required: false, maxLength: 80 }) +
      notes('notes', 'Notes', record?.notes), 'Save exercise',
      { fields: record ? { version: record.version } : {} }) +
      (record ? activeArchiveForm(path + '/archive', record) : ''));
}

function targets(item = {}) {
  return '<div class="form-grid">' +
    field('sets', 'Target sets', item.target_sets ?? 3, { type: 'number', min: 1, max: 30 }) +
    field('reps', 'Target reps', item.target_reps ?? 8, { type: 'number', min: 1, max: 300 }) +
    loadField(scaledText(item.load ?? 0)) + '</div>';
}

export function routineEditor(record, rows, exercises) {
  const root = '/training/routines';
  const path = record ? root + '/' + record.id : root + '/new';
  const heading = form(path,
    field('name', 'Workout plan name', record?.name, { maxLength: 80 }) +
    notes('notes', 'Notes', record?.notes), 'Save plan',
    { fields: record ? { version: record.version } : {} });
  if (!record) return `<p>${link(root, 'Workout plans')}</p>` + card('Create a plan', heading);
  const change = (action, label, contents = '', fields = {}, danger = false) =>
    form(path + '/change', contents, label, { fields: { action, version: record.version, ...fields }, danger });
  const options = identifierOptions(exercises).filter(([id]) => !rows.some(row => row.exercise_id === id));
  return `<p>${link(root, 'Workout plans')} · ${link('/training/exercises', 'Exercise library')}</p>` +
    card('Plan details', heading + (record.archived ? change('restore', 'Restore plan') : change('archive', 'Archive plan'))) +
    card('Planned exercises', rows.length ? `<div class="item-grid">${rows.map(item => `<article class="item">
      <h3>${link('/training/exercises/' + item.exercise_id, item.name)}</h3>
      ${item.archived ? '<p>This exercise is archived.</p>' : ''}
      <p>${item.target_sets} × ${item.target_reps} · ${scaledText(item.load)} kg</p>
      ${record.archived ? '' : change('update', 'Update targets', targets(item), { member: item.id }) +
        change('remove', 'Remove exercise', '', { member: item.id }, true)}
    </article>`).join('')}</div>` : empty('No exercises in this plan yet.')) +
    card('Add exercise', options.length && !record.archived ?
      change('add', 'Add exercise', select('exercise', 'Exercise', options) + targets()) :
      empty(record.archived ? 'Restore this plan to change its exercises.' : 'Add an active exercise in the library first.'));
}

export function newSessionView(date, routines) {
  const options = identifierOptions(routines);
  return `<p>${link('/training', 'Training calendar', { date })} ·
    ${link('/training/routines', 'Workout plans')}</p>` +
    card('Schedule a workout', options.length ? form('/training/sessions/new',
      field('day', 'Workout date', date, { type: 'date' }) +
      select('routine', 'Workout plan', options) + notes('notes', 'Notes', ''), 'Schedule workout') :
      empty('Create a workout plan with at least one exercise first.'));
}

function setPanel(item, editable, path) {
  return `<article class="item"><h3>${html(item.exercise_name)}</h3>
    <p>${item.reps} reps · ${scaledText(item.load)} kg</p>
    ${item.notes ? `<p>${html(item.notes)}</p>` : ''}
    ${editable ? `<details><summary>Edit set</summary>
      ${form(path + '/sets/' + item.id, repField(item.reps) + loadField(scaledText(item.load)) +
        notes('notes', 'Notes', item.notes), 'Update set', { fields: { version: item.version, action: 'edit' } })}
      ${form(path + '/sets/' + item.id, '', 'Remove set', {
        fields: { version: item.version, action: 'remove' }, danger: true,
      })}</details>` : ''}</article>`;
}

export function sessionView(session, sets, choices) {
  const path = '/training/sessions/' + session.id;
  const editing = session.status === 'in_progress';
  const change = (action, label, contents = '') => form(path, contents, label,
    { fields: { action, version: session.version } });
  const total = trainingTotals(sets);
  const rows = session.planned.map(item => [
    html(item.name), html(item.equipment || '—'), String(item.target_sets), String(item.target_reps), scaledText(item.load),
  ]);
  const setWord = total.sets === 1 ? 'set' : 'sets';
  const repWord = total.reps === 1 ? 'rep' : 'reps';
  const sessionActions = {
    planned: change('start', 'Start workout') + change('move', 'Move workout',
      field('day', 'New workout date', session.day, { type: 'date' })) + change('skip', 'Mark skipped'),
    in_progress: change('finish', 'Complete workout'),
    skipped: change('restore', 'Restore planned workout'),
    completed: change('reopen', 'Reopen to edit sets'),
  };
  return `<p>${link('/training', 'Training calendar', { date: session.day })} · ${dateLabel(session.day)}
    · ${workoutBadge(session.status)}</p>` +
    (session.routine_id ? card('Saved plan', table(['Exercise', 'Equipment', 'Target sets', 'Target reps', 'Target kg'], rows,
      'No exercises planned.')) : '') +
    card('Actual sets', `<p>${total.sets} ${setWord} · ${total.reps} ${repWord} · ${scaledText(total.load)} kg × reps</p>
      ${sets.length ? `<div class="item-grid">${sets.map(item => setPanel(item, editing, path)).join('')}</div>` :
      empty('No sets recorded.')}`) +
    (editing ? card('Log a set', choices.length ? form(path + '/sets',
      select('exercise', 'Exercise', choices.map(item => [item.exercise_id, item.name])) +
      '<div class="form-grid">' + repField(8) + loadField('0.00') + '</div>' + notes('notes', 'Notes', ''),
      'Add set', { fields: { version: session.version } }) :
      empty('Add an active exercise to your library to record new sets.')) : '') +
    card('Workout actions', sessionActions[session.status]) +
    card('Workout notes', change('notes', 'Save notes', notes('notes', 'Notes', session.notes)));
}

export function quickWorkoutView(date, exercises) {
  const available = exercises.some(item => !item.archived);
  return `<p>${link('/training', 'Training calendar', { date })} ·
    ${link('/training/exercises', 'Exercise library')}</p>` +
    card('Log a workout without a plan', available ? form('/training/sessions/quick',
      field('title', 'Workout title', '', { maxLength: 80 }) +
      field('day', 'Workout date', date, { type: 'date' }) +
      notes('notes', 'Notes', ''), 'Start workout') : empty('Add an active exercise to your library first.'));
}
