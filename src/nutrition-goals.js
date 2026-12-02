import { execId, one, transaction } from './database.js';
import { Conflict, assertVersion, day, decimal, integer, text } from './values.js';

export function openNutritionGoals(db) {
  const get = id => one(db, 'SELECT * FROM nutrition_goals WHERE id = ?', [id], 'Nutrition target');
  const findStart = db.prepare('SELECT id FROM nutrition_goals WHERE start_day = ? AND id <> ?');
  const list = db.prepare('SELECT * FROM nutrition_goals ORDER BY start_day DESC');
  const active = db.prepare('SELECT * FROM nutrition_goals WHERE start_day <= ? ORDER BY start_day DESC LIMIT 1');
  const preceding = db.prepare('SELECT * FROM nutrition_goals WHERE start_day < ? ORDER BY start_day DESC LIMIT 1');
  const between = db.prepare('SELECT * FROM nutrition_goals WHERE start_day BETWEEN ? AND ? ORDER BY start_day');

  return {
    get,
    list: () => list.all(),
    active: date => active.get(day(date)) ?? null,
    byDay(dates) {
      if (dates.length === 0) return new Map();
      const first = dates[0];
      const last = dates.at(-1);
      const changes = between.all(first, last);
      let current = preceding.get(first) ?? null;
      let index = 0;
      return new Map(dates.map(date => {
        while (index < changes.length && changes[index].start_day <= date) {
          current = changes[index];
          index += 1;
        }
        return [date, current];
      }));
    },
    save(fields, id) {
      return transaction(db, () => {
        const current = id === undefined ? null : get(id);
        if (current) assertVersion(current, fields.version);
        const date = day(fields.start);
        if (findStart.get(date, id ?? 0)) throw new Conflict('A nutrition target already starts that day.');
        const values = [date, integer(fields.calories, 'Calories', 1, 10000),
          decimal(fields.protein, 'Protein', 0, 100000), decimal(fields.carbs, 'Carbs', 0, 100000),
          decimal(fields.fat, 'Fat', 0, 100000), text(fields.notes, 'Notes', 500, true)];
        if (!current) return execId(db,
          'INSERT INTO nutrition_goals(start_day, calories, protein, carbs, fat, notes) VALUES (?, ?, ?, ?, ?, ?)',
          ...values);
        db.prepare(`UPDATE nutrition_goals SET start_day = ?, calories = ?, protein = ?, carbs = ?, fat = ?,
          notes = ?, version = version + 1 WHERE id = ?`).run(...values, id);
        return id;
      });
    },
    remove(id, fields) {
      return transaction(db, () => {
        assertVersion(get(id), fields.version);
        db.prepare('DELETE FROM nutrition_goals WHERE id = ?').run(id);
      });
    },
  };
}
