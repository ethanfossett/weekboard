import { one, transaction } from './database.js';
import { Conflict, assertVersion, choice, day, text, week } from './values.js';

export const checklistAreas = ['personal', 'home', 'money', 'meals', 'training'];

export function openChecklist(db) {
  const find = id => one(db, 'SELECT * FROM checklist WHERE id = ?', [id], 'Checklist item');
  const list = db.prepare(`SELECT * FROM checklist WHERE day BETWEEN ? AND ?
    ORDER BY day, completed_day IS NOT NULL, title COLLATE NOCASE, id`);
  const add = db.prepare('INSERT INTO checklist(day, title, area, notes) VALUES (?, ?, ?, ?)');
  const update = db.prepare(`UPDATE checklist SET day = ?, title = ?, area = ?, notes = ?,
    version = version + 1 WHERE id = ?`);
  const setCompletion = db.prepare('UPDATE checklist SET completed_day = ?, version = version + 1 WHERE id = ?');

  function fieldsFrom(fields) {
    return [day(fields.day), text(fields.title, 'Item name'), choice(fields.area, checklistAreas, 'area'),
      text(fields.notes, 'Notes', 500, true)];
  }

  return {
    find,
    week(selected) {
      const range = week(selected);
      const rows = list.all(range.from, range.to);
      const groups = new Map(range.days.map(date => [date, []]));
      for (const item of rows) groups.get(item.day).push(item);
      return { range, groups, completed: rows.filter(row => row.completed_day !== null).length, count: rows.length };
    },
    save(fields, id) {
      return transaction(db, () => {
        if (id === undefined) return Number(add.run(...fieldsFrom(fields)).lastInsertRowid);
        const item = find(id);
        assertVersion(item, fields.version);
        if (item.completed_day) throw new Conflict('Reopen this checklist item before editing it.');
        update.run(...fieldsFrom(fields), id);
        return id;
      });
    },
    change(id, fields, today) {
      return transaction(db, () => {
        const item = find(id);
        assertVersion(item, fields.version);
        const action = choice(fields.action, ['complete', 'reopen', 'remove'], 'checklist action');
        if (item.completed_day && action !== 'reopen') throw new Conflict('This item is already complete.');
        if (!item.completed_day && action === 'reopen') throw new Conflict('This item is already open.');
        if (action === 'remove') {
          db.prepare('DELETE FROM checklist WHERE id = ?').run(id);
        } else {
          setCompletion.run(action === 'complete' ? day(today) : null, id);
        }
        return item.day;
      });
    },
  };
}
