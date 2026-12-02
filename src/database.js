import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { NotFound } from './values.js';

export function openDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  return db;
}

export function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function one(db, statement, params, label) {
  const result = db.prepare(statement).get(...params);
  if (!result) throw new NotFound(label + ' not found.');
  return result;
}

export function execId(db, statement, ...params) {
  return Number(db.prepare(statement).run(...params).lastInsertRowid);
}

export function schema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS checklist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day TEXT NOT NULL,
      title TEXT NOT NULL,
      area TEXT NOT NULL CHECK(area IN ('personal','home','money','meals','training')),
      notes TEXT NOT NULL,
      completed_day TEXT,
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS checklist_by_day ON checklist(day, id);

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      name TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      first_due TEXT NOT NULL,
      cadence TEXT NOT NULL CHECK(cadence IN ('once','weekly','monthly','yearly')),
      notes TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS bill_payments (
      bill_id INTEGER NOT NULL REFERENCES bills(id),
      due_day TEXT NOT NULL,
      paid_day TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      notes TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY(bill_id, due_day)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      day TEXT NOT NULL,
      label TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      notes TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS expenses_by_day ON expenses(day);
    CREATE INDEX IF NOT EXISTS bill_payments_by_day ON bill_payments(paid_day);

    CREATE TABLE IF NOT EXISTS budget_limits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      month TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      notes TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      UNIQUE(month, category_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS nutrition_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      start_day TEXT NOT NULL UNIQUE,
      calories INTEGER NOT NULL CHECK(calories > 0),
      protein INTEGER NOT NULL CHECK(protein >= 0),
      carbs INTEGER NOT NULL CHECK(carbs >= 0),
      fat INTEGER NOT NULL CHECK(fat >= 0),
      notes TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;

    CREATE TABLE IF NOT EXISTS foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      serving TEXT NOT NULL,
      calories INTEGER NOT NULL CHECK(calories >= 0),
      protein INTEGER NOT NULL CHECK(protein >= 0),
      carbs INTEGER NOT NULL CHECK(carbs >= 0),
      fat INTEGER NOT NULL CHECK(fat >= 0),
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS meals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      notes TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS meal_foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_id INTEGER NOT NULL REFERENCES meals(id),
      food_id INTEGER NOT NULL REFERENCES foods(id),
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      UNIQUE(meal_id, food_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS meal_calendar (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_id INTEGER REFERENCES meals(id),
      day TEXT NOT NULL,
      slot TEXT NOT NULL CHECK(slot IN ('breakfast','lunch','dinner','snack')),
      planned TEXT CHECK(planned IS NULL OR json_valid(planned)),
      eaten TEXT CHECK(eaten IS NULL OR json_valid(eaten)),
      notes TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('planned','logged','skipped')),
      version INTEGER NOT NULL DEFAULT 1,
      CHECK (planned IS NOT NULL OR eaten IS NOT NULL),
      CHECK ((status = 'logged') = (eaten IS NOT NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS meal_calendar_days ON meal_calendar(day, id);

    CREATE TABLE IF NOT EXISTS exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      equipment TEXT NOT NULL,
      notes TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS routines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      notes TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE TABLE IF NOT EXISTS routine_exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      routine_id INTEGER NOT NULL REFERENCES routines(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      target_sets INTEGER NOT NULL CHECK(target_sets > 0),
      target_reps INTEGER NOT NULL CHECK(target_reps > 0),
      load INTEGER NOT NULL CHECK(load >= 0),
      UNIQUE(routine_id, exercise_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS training_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      routine_id INTEGER REFERENCES routines(id),
      day TEXT NOT NULL,
      title TEXT NOT NULL,
      planned TEXT NOT NULL CHECK(json_valid(planned)),
      status TEXT NOT NULL CHECK(status IN ('planned','in_progress','completed','skipped')),
      notes TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS training_sessions_by_day ON training_sessions(day, id);
    CREATE TABLE IF NOT EXISTS training_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES training_sessions(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      exercise_name TEXT NOT NULL,
      reps INTEGER NOT NULL CHECK(reps > 0),
      load INTEGER NOT NULL CHECK(load >= 0),
      notes TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS training_sets_by_session ON training_sets(session_id, id);
  `);
}
