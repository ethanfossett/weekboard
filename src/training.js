import { Conflict, ValidationError, assertVersion, choice, day, decimal, integer, text } from './values.js';
import { execId, one, transaction } from './database.js';

export function trainingTotals(sets) {
  return sets.reduce((result, item) => ({
    sets: result.sets + 1,
    reps: result.reps + item.reps,
    load: result.load + item.reps * item.load,
  }), { sets: 0, reps: 0, load: 0 });
}

function unpack(row) {
  return { ...row, planned: JSON.parse(row.planned) };
}

export function openTraining(db) {
  const exercise = id => one(db, 'SELECT * FROM exercises WHERE id = ?', [id], 'Exercise');
  const routine = id => one(db, 'SELECT * FROM routines WHERE id = ?', [id], 'Workout plan');
  const session = id => unpack(one(db, 'SELECT * FROM training_sessions WHERE id = ?', [id], 'Workout'));
  const set = (sessionId, id) => one(db, 'SELECT * FROM training_sets WHERE session_id = ? AND id = ?',
    [sessionId, id], 'Workout set');
  const routineRows = id => db.prepare(`SELECT r.*, e.name, e.equipment, e.archived
    FROM routine_exercises r JOIN exercises e ON e.id = r.exercise_id
    WHERE r.routine_id = ? ORDER BY r.id`).all(id);
  const sets = id => db.prepare('SELECT * FROM training_sets WHERE session_id = ? ORDER BY id').all(id);

  function uniqueName(table, name, id) {
    if (db.prepare(`SELECT id FROM ${table} WHERE name = ? AND id <> ?`).get(name, id ?? 0)) {
      throw new Conflict('That name is already in use.');
    }
  }

  function saveRecord(table, current, names, values) {
    uniqueName(table, values[0], current?.id);
    if (!current) {
      return execId(db, `INSERT INTO ${table}(${names.join(', ')})
        VALUES (${names.map(() => '?').join(', ')})`, ...values);
    }
    db.prepare(`UPDATE ${table} SET ${names.map(name => name + ' = ?').join(', ')},
      version = version + 1 WHERE id = ?`).run(...values, current.id);
    return current.id;
  }

  function archiveRecord(table, current, fields) {
    assertVersion(current, fields.version);
    const archived = Number(choice(fields.archived, ['0', '1'], 'archive state'));
    db.prepare(`UPDATE ${table} SET archived = ?, version = version + 1 WHERE id = ?`).run(archived, current.id);
  }

  function bumpSession(id) {
    db.prepare('UPDATE training_sessions SET version = version + 1 WHERE id = ?').run(id);
  }

  function requireInProgress(record) {
    if (record.status !== 'in_progress') throw new Conflict('Start or reopen this workout before recording sets.');
  }

  function setFields(fields) {
    return [integer(fields.reps, 'Reps', 1, 1000), decimal(fields.load, 'Load in kg', 0, 100000),
      text(fields.notes, 'Notes', 500, true)];
  }

  return {
    exercise,
    exercises: () => db.prepare('SELECT * FROM exercises ORDER BY archived, name').all(),
    saveExercise(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : exercise(id);
        if (current) assertVersion(current, fields.version);
        return saveRecord('exercises', current, ['name', 'equipment', 'notes'], [
          text(fields.name, 'Exercise name'), text(fields.equipment, 'Equipment', 80, true),
          text(fields.notes, 'Notes', 500, true),
        ]);
      });
    },
    archiveExercise(id, fields) {
      return transaction(db, () => archiveRecord('exercises', exercise(id), fields));
    },
    routine,
    routines: () => db.prepare('SELECT * FROM routines ORDER BY archived, name').all(),
    routineItems(id) {
      routine(id);
      return routineRows(id);
    },
    saveRoutine(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : routine(id);
        if (current) assertVersion(current, fields.version);
        return saveRecord('routines', current, ['name', 'notes'],
          [text(fields.name, 'Workout plan name'), text(fields.notes, 'Notes', 500, true)]);
      });
    },
    changeRoutine(id, fields) {
      return transaction(db, () => {
        const record = routine(id);
        assertVersion(record, fields.version);
        const action = choice(fields.action, ['add', 'update', 'remove', 'archive', 'restore'], 'workout plan action');
        if (action === 'archive' || action === 'restore') {
          archiveRecord('routines', record, { ...fields, archived: action === 'archive' ? '1' : '0' });
          return;
        }
        if (record.archived) throw new Conflict('Restore this workout plan before editing it.');
        const member = action === 'add' ? null : one(db,
          'SELECT * FROM routine_exercises WHERE id = ? AND routine_id = ?',
          [Number(fields.member), id], 'Planned exercise');
        if (action === 'remove') {
          db.prepare('DELETE FROM routine_exercises WHERE id = ?').run(member.id);
        } else {
          const targets = [integer(fields.sets, 'Sets', 1, 30), integer(fields.reps, 'Reps', 1, 300),
            decimal(fields.load, 'Load in kg', 0, 100000)];
          if (member) {
            db.prepare('UPDATE routine_exercises SET target_sets = ?, target_reps = ?, load = ? WHERE id = ?')
              .run(...targets, member.id);
          } else {
            const selected = exercise(Number(fields.exercise));
            if (selected.archived) throw new Conflict('Choose an active exercise.');
            const rows = routineRows(id);
            if (rows.length >= 30) throw new Conflict('A workout plan can contain up to 30 exercises.');
            if (rows.some(row => row.exercise_id === selected.id)) {
              throw new Conflict('That exercise is already on this workout plan.');
            }
            db.prepare(`INSERT INTO routine_exercises
              (routine_id, exercise_id, target_sets, target_reps, load) VALUES (?, ?, ?, ?, ?)`)
              .run(id, selected.id, ...targets);
          }
        }
        db.prepare('UPDATE routines SET version = version + 1 WHERE id = ?').run(id);
      });
    },
    session,
    sessions(from, to) {
      return db.prepare('SELECT * FROM training_sessions WHERE day BETWEEN ? AND ? ORDER BY day, id')
        .all(from, to).map(unpack);
    },
    sets(id) {
      session(id);
      return sets(id);
    },
    schedule(fields) {
      const date = day(fields.day);
      const notes = text(fields.notes, 'Notes', 500, true);
      return transaction(db, () => {
        const record = routine(Number(fields.routine));
        if (record.archived) throw new Conflict('Choose an active workout plan.');
        const rows = routineRows(record.id);
        if (!rows.length) throw new ValidationError('Add at least one exercise before scheduling this workout plan.');
        if (rows.some(row => row.archived)) throw new Conflict('Replace archived exercises before scheduling this plan.');
        const planned = rows.map(({ exercise_id, name, target_sets, target_reps, load, equipment }) =>
          ({ exercise_id, name, target_sets, target_reps, load, equipment }));
        return execId(db, `INSERT INTO training_sessions(routine_id, day, title, planned, status, notes)
          VALUES (?, ?, ?, ?, 'planned', ?)`, record.id, date, record.name, JSON.stringify(planned), notes);
      });
    },
    startUnplanned(fields) {
      const date = day(fields.day);
      const title = text(fields.title, 'Workout title');
      const notes = text(fields.notes, 'Notes', 500, true);
      return transaction(db, () => {
        if (!db.prepare('SELECT 1 FROM exercises WHERE archived = 0 LIMIT 1').get()) {
          throw new Conflict('Add an active exercise before starting a workout.');
        }
        return execId(db, `INSERT INTO training_sessions(day, title, planned, status, notes)
          VALUES (?, ?, '[]', 'in_progress', ?)`, date, title, notes);
      });
    },
    sessionExercises(id) {
      const record = session(id);
      return record.routine_id ? record.planned :
        db.prepare('SELECT id AS exercise_id, name FROM exercises WHERE archived = 0 ORDER BY name').all();
    },
    changeSession(id, fields) {
      return transaction(db, () => {
        const current = session(id);
        assertVersion(current, fields.version);
        const action = choice(fields.action, ['move', 'start', 'skip', 'restore', 'finish', 'reopen', 'notes'], 'workout action');
        let { status, day: date, notes } = current;
        if (action === 'move' && status === 'planned') date = day(fields.day);
        else if (action === 'start' && status === 'planned') status = 'in_progress';
        else if (action === 'skip' && status === 'planned') status = 'skipped';
        else if (action === 'restore' && status === 'skipped') status = 'planned';
        else if (action === 'finish' && status === 'in_progress') {
          if (!sets(id).length) throw new Conflict('Record at least one set before completing the workout.');
          status = 'completed';
        } else if (action === 'reopen' && status === 'completed') status = 'in_progress';
        else if (action === 'notes') notes = text(fields.notes, 'Notes', 500, true);
        else throw new Conflict('This action is unavailable in the current workout status.');
        db.prepare(`UPDATE training_sessions SET day = ?, status = ?, notes = ?,
          version = version + 1 WHERE id = ?`).run(date, status, notes, id);
      });
    },
    addSet(id, fields) {
      return transaction(db, () => {
        const current = session(id);
        assertVersion(current, fields.version);
        requireInProgress(current);
        const exerciseId = Number(fields.exercise);
        const selected = current.routine_id ? current.planned.find(item => item.exercise_id === exerciseId) :
          db.prepare('SELECT name FROM exercises WHERE id = ? AND archived = 0').get(exerciseId);
        if (!selected) throw new ValidationError('Choose an exercise from this workout.');
        if (sets(id).length >= 200) throw new Conflict('A workout can contain up to 200 sets.');
        const setId = execId(db, `INSERT INTO training_sets(session_id, exercise_id, exercise_name, reps, load, notes)
          VALUES (?, ?, ?, ?, ?, ?)`, id, exerciseId, selected.name, ...setFields(fields));
        bumpSession(id);
        return setId;
      });
    },
    editSet(id, setId, fields) {
      return transaction(db, () => {
        const current = session(id);
        requireInProgress(current);
        const item = set(id, setId);
        assertVersion(item, fields.version);
        const action = choice(fields.action, ['edit', 'remove'], 'set action');
        if (action === 'remove') db.prepare('DELETE FROM training_sets WHERE id = ?').run(setId);
        else db.prepare('UPDATE training_sets SET reps = ?, load = ?, notes = ?, version = version + 1 WHERE id = ?')
          .run(...setFields(fields), setId);
        bumpSession(id);
      });
    },
  };
}
