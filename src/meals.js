import { Conflict, ValidationError, assertVersion, choice, day, decimal, integer, text } from './values.js';
import { execId, one, transaction } from './database.js';

export const mealSlots = ['breakfast', 'lunch', 'dinner', 'snack'];
export const nutrients = ['calories', 'protein', 'carbs', 'fat'];

export function nutritionTotal(items) {
  return Object.fromEntries(nutrients.map(key => [
    key, items.reduce((total, item) => total + Math.round(item[key] * item.quantity / 100), 0),
  ]));
}

function unpackCalendar(row) {
  return { ...row, planned: row.planned && JSON.parse(row.planned), eaten: row.eaten && JSON.parse(row.eaten) };
}

function snapshot(name, items) {
  return { name, items, totals: nutritionTotal(items) };
}

export function openMeals(db) {
  const getFood = id => one(db, 'SELECT * FROM foods WHERE id = ?', [id], 'Food');
  const getMeal = id => one(db, 'SELECT * FROM meals WHERE id = ?', [id], 'Meal');
  const getMember = (meal, id) => one(db, 'SELECT * FROM meal_foods WHERE meal_id = ? AND id = ?', [meal, id], 'Ingredient');
  const getEntry = id => unpackCalendar(one(db, 'SELECT * FROM meal_calendar WHERE id = ?', [id], 'Meal entry'));
  const memberRows = id => db.prepare(`SELECT i.id, i.food_id, i.quantity, f.name, f.serving,
      f.calories, f.protein, f.carbs, f.fat, f.archived
      FROM meal_foods i JOIN foods f ON f.id = i.food_id
      WHERE i.meal_id = ? ORDER BY i.id`).all(id);

  function uniqueName(table, value, id) {
    const known = db.prepare(`SELECT id FROM ${table} WHERE name = ? AND id <> ?`).get(value, id ?? 0);
    if (known) throw new Conflict('That name is already in use.');
  }

  function takeFood(id, amount) {
    const food = getFood(id);
    if (food.archived) throw new Conflict('Choose an active food.');
    const quantity = decimal(amount, 'Servings', 1, 10000);
    const { name, serving, calories, protein, carbs, fat } = food;
    return { name, serving, calories, protein, carbs, fat, quantity };
  }

  function takeMeal(id) {
    const meal = getMeal(id);
    if (meal.archived) throw new Conflict('Choose an active saved meal.');
    const rows = memberRows(id);
    if (!rows.length) throw new ValidationError('Add at least one food before using this meal.');
    if (rows.some(row => row.archived)) throw new Conflict('Replace archived foods before using this meal.');
    const items = rows.map(({ name, serving, calories, protein, carbs, fat, quantity }) =>
      ({ name, serving, calories, protein, carbs, fat, quantity }));
    return snapshot(meal.name, items);
  }

  return {
    getFood,
    foods: () => db.prepare('SELECT * FROM foods ORDER BY archived, name').all(),
    saveFood(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : getFood(id);
        if (current) assertVersion(current, fields.version);
        const name = text(fields.name, 'Food name');
        const serving = text(fields.serving, 'Serving label', 48);
        const calories = integer(fields.calories, 'Calories', 0, 10000);
        const macros = ['protein', 'carbs', 'fat'].map(key => decimal(fields[key], key + ' grams', 0, 100000));
        uniqueName('foods', name, id);
        if (!current) return execId(db, `INSERT INTO foods(name, serving, calories, protein, carbs, fat)
          VALUES (?, ?, ?, ?, ?, ?)`, name, serving, calories, ...macros);
        db.prepare(`UPDATE foods SET name = ?, serving = ?, calories = ?, protein = ?, carbs = ?,
          fat = ?, version = version + 1 WHERE id = ?`).run(name, serving, calories, ...macros, id);
        return id;
      });
    },
    archiveFood(id, fields) {
      return transaction(db, () => {
        assertVersion(getFood(id), fields.version);
        const archived = choice(fields.archived, ['0', '1'], 'archive state');
        db.prepare('UPDATE foods SET archived = ?, version = version + 1 WHERE id = ?').run(Number(archived), id);
      });
    },
    getMeal,
    meals: () => db.prepare('SELECT * FROM meals ORDER BY archived, name').all(),
    mealItems(id) {
      getMeal(id);
      return memberRows(id);
    },
    saveMeal(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : getMeal(id);
        if (current) assertVersion(current, fields.version);
        const name = text(fields.name, 'Meal name');
        const notes = text(fields.notes, 'Notes', 500, true);
        uniqueName('meals', name, id);
        if (!current) return execId(db, 'INSERT INTO meals(name, notes) VALUES (?, ?)', name, notes);
        db.prepare('UPDATE meals SET name = ?, notes = ?, version = version + 1 WHERE id = ?').run(name, notes, id);
        return id;
      });
    },
    changeMeal(id, fields) {
      return transaction(db, () => {
        const meal = getMeal(id);
        assertVersion(meal, fields.version);
        const action = choice(fields.action, ['add', 'update', 'remove', 'archive', 'restore'], 'meal action');
        if (action === 'archive' || action === 'restore') {
          db.prepare('UPDATE meals SET archived = ?, version = version + 1 WHERE id = ?').run(Number(action === 'archive'), id);
          return;
        }
        if (meal.archived) throw new Conflict('Restore this meal before editing its ingredients.');
        if (action === 'add') {
          const food = getFood(Number(fields.food));
          if (food.archived) throw new Conflict('Choose an active food.');
          const quantity = decimal(fields.quantity, 'Servings', 1, 10000);
          const rows = memberRows(id);
          if (rows.length >= 40) throw new Conflict('A meal can contain up to 40 foods.');
          if (rows.some(row => row.food_id === food.id)) throw new Conflict('This food is already in the meal.');
          db.prepare('INSERT INTO meal_foods(meal_id, food_id, quantity) VALUES (?, ?, ?)').run(id, food.id, quantity);
        } else {
          const member = getMember(id, Number(fields.member));
          if (action === 'remove') db.prepare('DELETE FROM meal_foods WHERE id = ?').run(member.id);
          else {
            const quantity = decimal(fields.quantity, 'Servings', 1, 10000);
            db.prepare('UPDATE meal_foods SET quantity = ? WHERE id = ?').run(quantity, member.id);
          }
        }
        db.prepare('UPDATE meals SET version = version + 1 WHERE id = ?').run(id);
      });
    },
    getEntry,
    calendar(from, to) {
      return db.prepare(`SELECT * FROM meal_calendar WHERE day BETWEEN ? AND ?
        ORDER BY day, CASE slot WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 ELSE 4 END, id`)
        .all(from, to).map(unpackCalendar);
    },
    addEntry(fields) {
      const date = day(fields.day);
      const slot = choice(fields.slot, mealSlots, 'meal slot');
      const action = choice(fields.action, ['plan', 'log'], 'entry action');
      const source = choice(fields.source, ['meal', 'food'], 'meal source');
      if (action === 'plan' && source === 'food') throw new ValidationError('Select a saved meal to plan.');
      const notes = text(fields.notes, 'Notes', 500, true);
      return transaction(db, () => {
        const mealId = source === 'meal' ? Number(fields.meal) : null;
        const food = source === 'food' ? takeFood(Number(fields.food), fields.quantity) : null;
        const record = food ? snapshot(food.name, [food]) : takeMeal(mealId);
        return execId(db, `INSERT INTO meal_calendar(meal_id, day, slot, planned, eaten, notes, status)
           VALUES (?, ?, ?, ?, ?, ?, ?)`, mealId, date, slot,
          action === 'plan' ? JSON.stringify(record) : null, action === 'log' ? JSON.stringify(record) : null,
          notes, action === 'plan' ? 'planned' : 'logged');
      });
    },
    updateEntry(id, fields) {
      return transaction(db, () => {
        const current = getEntry(id);
        assertVersion(current, fields.version);
        const action = choice(fields.action, ['move', 'skip', 'restore', 'log-plan', 'log-other', 'notes', 'correct', 'undo-log'], 'meal action');
        let { day: date, slot, status, eaten, notes } = current;
        if (action === 'notes') notes = text(fields.notes, 'Notes', 500, true);
        else if (action === 'correct' && status === 'logged') {
          date = day(fields.day);
          slot = choice(fields.slot, mealSlots, 'meal slot');
          const source = choice(fields.source, ['original', 'meal', 'food'], 'correction source');
          if (source === 'meal') eaten = takeMeal(Number(fields.meal));
          if (source === 'food') {
            const food = takeFood(Number(fields.food), fields.quantity);
            eaten = snapshot(food.name, [food]);
          }
        } else if (action === 'undo-log' && status === 'logged') {
          if (!current.planned) {
            db.prepare('DELETE FROM meal_calendar WHERE id = ?').run(id);
            return { removed: true, date };
          }
          eaten = null;
          status = 'planned';
        } else if (action === 'restore' && status === 'skipped') status = 'planned';
        else {
          if (status !== 'planned') throw new Conflict('Only a planned meal can take this action.');
          if (action === 'move') {
            date = day(fields.day);
            slot = choice(fields.slot, mealSlots, 'meal slot');
          } else if (action === 'skip') status = 'skipped';
          else if (action === 'log-plan') {
            status = 'logged';
            eaten = current.planned;
          } else if (action === 'log-other') {
            status = 'logged';
            eaten = takeMeal(Number(fields.meal));
          } else throw new Conflict('This meal is not skipped.');
        }
        db.prepare(`UPDATE meal_calendar SET day = ?, slot = ?, status = ?, eaten = ?,
          notes = ?, version = version + 1 WHERE id = ?`)
          .run(date, slot, status, eaten && JSON.stringify(eaten), notes, id);
        return { removed: false, date };
      });
    },
  };
}
