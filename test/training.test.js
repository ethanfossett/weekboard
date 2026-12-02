import assert from 'node:assert/strict';
import test from 'node:test';
import { trainingTotals } from '../src/training.js';
import { Conflict, NotFound, ValidationError } from '../src/values.js';
import { date, plansFixture, schedule, storeFor, workoutSet, workoutStep } from '../test-support/scenarios.js';

test('training volume uses repetitions and hundredths of a kilogram', () => {
  assert.deepEqual(trainingTotals([]), { sets: 0, reps: 0, load: 0 });
  assert.deepEqual(trainingTotals([
    { reps: 8, load: 1250 },
    { reps: 9, load: 1275 },
    { reps: 10, load: 0 },
  ]), {
    sets: 3,
    reps: 27,
    load: 21475,
  });
});

test('exercise library enforces uniqueness and archives independently of occurrences', t => {
  const { training } = storeFor(t);
  const squat = training.saveExercise({ name: ' Demo squat ', equipment: 'Dumbbell' });
  const row = training.saveExercise({ name: 'Demo row', equipment: 'Band', notes: 'Sample note' });
  assert.throws(() => training.saveExercise({ name: 'DEMO SQUAT' }), Conflict);
  assert.throws(() => training.saveExercise({ name: 'New exercise', equipment: 'x'.repeat(81) }), ValidationError);
  training.saveExercise({ name: 'Demo squat', equipment: 'Kettlebell', version: 1 }, squat);
  assert.throws(() => training.archiveExercise(squat, { archived: '1', version: 1 }), Conflict);
  training.archiveExercise(row, { archived: '1', version: 1 });
  assert.deepEqual(training.exercises().map(item => [item.id, item.archived]), [[squat, 0], [row, 1]]);
  assert.equal(training.exercise(row).notes, 'Sample note');
  training.archiveExercise(row, { archived: '0', version: 2 });
  assert.deepEqual(training.exercises().map(item => item.name), ['Demo row', 'Demo squat']);
  assert.equal(training.exercise(squat).equipment, 'Kettlebell');
});

test('plans cannot share names and training records must exist before editing', t => {
  const { training } = storeFor(t);
  const plan = training.saveRoutine({ name: 'Demo circuit' });
  assert.throws(() => training.saveRoutine({ name: 'DEMO CIRCUIT' }), Conflict);
  assert.throws(() => training.routineItems(500), NotFound);
  assert.throws(() => training.sets(500), NotFound);
  training.saveRoutine({ name: 'Demo circuit', notes: 'A gentle session', version: 1 }, plan);
  assert.equal(training.routine(plan).notes, 'A gentle session');
  assert.equal(training.routine(plan).version, 2);
  assert.throws(() => training.saveRoutine({ name: 'Stale rename', version: 1 }, plan), Conflict);
});

test('plan exercise edits preserve insertion order and reject duplicate or invalid sets', t => {
  const app = storeFor(t);
  const { squat, row, step, plan } = plansFixture(app);
  const { training } = app;
  const first = training.routineItems(plan)[0];
  const edited = { action: 'update', member: first.id, version: 3, sets: '2', reps: '11', load: '15.50' };
  for (const override of [{ sets: '0' }, { sets: '31' }, { reps: '301' }, { load: '-4' }, { load: '10.123' }]) {
    assert.throws(() => training.changeRoutine(plan, { ...edited, ...override }), ValidationError);
    assert.equal(training.routine(plan).version, 3);
  }
  assert.throws(() => training.changeRoutine(plan, {
    action: 'add', version: 3, exercise: squat, sets: 2, reps: 8, load: 10,
  }), /already on this workout plan/);
  training.changeRoutine(plan, edited);
  training.changeRoutine(plan, { action: 'add', version: 4, exercise: step, sets: 2, reps: 8, load: 0 });
  const updated = training.routineItems(plan);
  assert.deepEqual(updated.map(item => [item.exercise_id, item.target_sets, item.target_reps, item.load]), [
    [squat, 2, 11, 1550],
    [row, 3, 10, 0],
    [step, 2, 8, 0],
  ]);
  training.changeRoutine(plan, { action: 'remove', member: updated[1].id, version: 5 });
  assert.deepEqual(training.routineItems(plan).map(item => item.exercise_id), [squat, step]);
});

test('routine mutations require a member from the correct workout plan', t => {
  const app = storeFor(t);
  const { squat, plan } = plansFixture(app);
  const { training } = app;
  const other = training.saveRoutine({ name: 'Separate demo plan' });
  training.changeRoutine(other, { action: 'add', version: 1, exercise: squat, sets: 1, reps: 2, load: 0 });
  const member = training.routineItems(other)[0].id;
  assert.throws(() => training.changeRoutine(plan, { action: 'remove', version: 3, member }), NotFound);
  assert.throws(() => training.changeRoutine(plan, {
    action: 'update', version: 3, member, sets: 3, reps: 10, load: 10,
  }), NotFound);
  assert.equal(training.routineItems(other).length, 1);
  assert.equal(training.routine(plan).version, 3);
});

test('empty and archived plans are unavailable to schedule while existing sessions stay usable', t => {
  const app = storeFor(t);
  const { squat, plan } = plansFixture(app);
  const { training } = app;
  const session = schedule(app, plan);
  const empty = training.saveRoutine({ name: 'Empty demo plan' });
  assert.throws(() => schedule(app, empty), /at least one exercise/);
  training.archiveExercise(squat, { archived: '1', version: 1 });
  assert.throws(() => schedule(app, plan), /archived exercises/);
  training.changeRoutine(plan, { action: 'archive', version: 3 });
  assert.throws(() => schedule(app, plan), /active workout plan/);
  assert.throws(() => training.changeRoutine(plan, { action: 'remove', version: 4, member: 1 }), /Restore/);
  workoutStep(app, session, 'start');
  workoutSet(app, session, squat);
  workoutStep(app, session, 'finish');
  assert.equal(training.session(session).status, 'completed');
  training.archiveExercise(squat, { archived: '0', version: 2 });
  training.changeRoutine(plan, { action: 'restore', version: 4 });
  assert.equal(training.session(schedule(app, plan)).status, 'planned');
});

test('a scheduled workout preserves older rep targets and labels after library edits', t => {
  const app = storeFor(t);
  const { squat, plan } = plansFixture(app);
  const { training } = app;
  const first = schedule(app, plan);
  training.saveExercise({ name: 'Revised demo squat', equipment: 'Kettlebell', version: 1 }, squat);
  const target = training.routineItems(plan)[0];
  training.changeRoutine(plan, {
    action: 'update', member: target.id, version: 3, sets: 2, reps: 5, load: '16.25',
  });
  training.saveRoutine({ name: 'Revised demo plan', version: 4 }, plan);
  const second = schedule(app, plan);
  const old = training.session(first);
  const recent = training.session(second);
  assert.equal(old.title, 'Demo full body');
  assert.deepEqual(old.planned[0], {
    exercise_id: squat,
    name: 'Demo squat',
    target_sets: 3,
    target_reps: 8,
    load: 1250,
    equipment: 'Dumbbell',
  });
  assert.equal(recent.title, 'Revised demo plan');
  assert.deepEqual(recent.planned[0], {
    exercise_id: squat,
    name: 'Revised demo squat',
    target_sets: 2,
    target_reps: 5,
    load: 1625,
    equipment: 'Kettlebell',
  });
  workoutStep(app, first, 'start');
  workoutSet(app, first, squat);
  assert.equal(training.sets(first)[0].exercise_name, 'Demo squat');
});

test('session transitions require valid state and track dates within week navigation', t => {
  const app = storeFor(t);
  const { squat, plan } = plansFixture(app);
  const { training } = app;
  const session = schedule(app, plan);
  assert.throws(() => workoutStep(app, session, 'reopen'), Conflict);
  assert.throws(() => workoutStep(app, session, 'restore'), Conflict);
  workoutStep(app, session, 'move', { day: '2030-05-20' });
  assert.deepEqual(training.sessions('2030-05-13', '2030-05-19'), []);
  assert.equal(training.sessions('2030-05-20', '2030-05-26')[0].id, session);
  workoutStep(app, session, 'skip');
  assert.throws(() => workoutStep(app, session, 'start'), Conflict);
  workoutStep(app, session, 'restore');
  workoutStep(app, session, 'start');
  assert.throws(() => workoutStep(app, session, 'move', { day: date }), Conflict);
  assert.throws(() => workoutStep(app, session, 'finish'), /at least one set/);
  workoutSet(app, session, squat);
  workoutStep(app, session, 'finish');
  workoutStep(app, session, 'notes', { notes: 'Demo workout logged' });
  assert.equal(training.session(session).status, 'completed');
  assert.equal(training.session(session).notes, 'Demo workout logged');
  workoutStep(app, session, 'reopen');
  assert.equal(training.session(session).status, 'in_progress');
});

test('set entry requires an in-progress session and a snapshot exercise', t => {
  const app = storeFor(t);
  const { squat, step, plan } = plansFixture(app);
  const { training } = app;
  const session = schedule(app, plan);
  assert.throws(() => workoutSet(app, session, squat), Conflict);
  workoutStep(app, session, 'start');
  for (const overrides of [
    { exercise: step },
    { reps: '0' },
    { reps: '1001' },
    { load: '1000.01' },
    { load: '-0.02' },
    { load: '1.234' },
    { notes: 'x'.repeat(501) },
  ]) {
    assert.throws(() => workoutSet(app, session, squat, overrides), ValidationError);
    assert.deepEqual(training.sets(session), []);
  }
  workoutSet(app, session, squat, { reps: '1', load: '0' });
  assert.equal(training.sets(session)[0].load, 0);
  assert.equal(training.sets(session)[0].reps, 1);
  assert.throws(() => workoutSet(app, session, squat, { version: 2 }), Conflict);
});

test('set updates and removals act only on the selected session and preserve other sets', t => {
  const app = storeFor(t);
  const { squat, row, plan } = plansFixture(app);
  const { training } = app;
  const session = schedule(app, plan);
  const other = schedule(app, plan);
  workoutStep(app, session, 'start');
  workoutStep(app, other, 'start');
  const first = workoutSet(app, session, squat);
  const second = workoutSet(app, session, row, { reps: '10', load: '0' });
  const unrelated = workoutSet(app, other, squat);
  assert.throws(() => training.editSet(session, unrelated, { version: 1, action: 'remove' }), NotFound);
  training.editSet(session, first, { action: 'edit', version: 1, reps: '9', load: '10.20', notes: 'Demo adjustment' });
  assert.throws(() => training.editSet(session, first, { action: 'remove', version: 1 }), Conflict);
  const rows = training.sets(session);
  assert.deepEqual(rows.map(item => [item.id, item.reps, item.load]), [[first, 9, 1020], [second, 10, 0]]);
  assert.equal(rows[0].notes, 'Demo adjustment');
  training.editSet(session, second, { action: 'remove', version: 1 });
  workoutStep(app, session, 'finish');
  assert.throws(() => training.editSet(session, first, { action: 'remove', version: 2 }), Conflict);
  assert.equal(training.sets(other)[0].id, unrelated);
  workoutStep(app, session, 'reopen');
  training.editSet(session, first, { action: 'remove', version: 2 });
  assert.deepEqual(training.sets(session), []);
  assert.throws(() => workoutStep(app, session, 'finish'), Conflict);
});
