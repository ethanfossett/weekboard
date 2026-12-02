import { assertVersion, Conflict, day, decimal, id, text, ValidationError } from './values.js';
import { execId, one, transaction } from './database.js';

export function monthBounds(value) {
  const first = day(value + '-01');
  const [year, month] = value.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { month: value, first, last };
}

export function openBudgets(db) {
  const category = categoryId => one(db, 'SELECT * FROM categories WHERE id = ?', [categoryId], 'Category');
  const limit = limitId => one(db, 'SELECT * FROM budget_limits WHERE id = ?', [limitId], 'Budget limit');
  const query = db.prepare(`
    WITH amounts AS (
      SELECT category_id, amount FROM expenses WHERE day BETWEEN $first AND $last
      UNION ALL
      SELECT category_id, amount FROM bill_payments WHERE paid_day BETWEEN $first AND $last
    ), spending AS (
      SELECT category_id, sum(amount) AS spent FROM amounts GROUP BY category_id
    )
    SELECT c.id AS category_id, c.name, c.archived, b.id, b.amount, b.notes, b.version,
      coalesce(s.spent, 0) AS spent
    FROM categories c
    LEFT JOIN spending s ON c.id = s.category_id
    LEFT JOIN budget_limits b ON c.id = b.category_id AND b.month = $month
    WHERE b.id IS NOT NULL OR coalesce(s.spent, 0) > 0
    ORDER BY c.name COLLATE NOCASE, c.id`);

  return {
    limit,
    month(value) {
      const range = monthBounds(value);
      const rows = query.all({ $first: range.first, $last: range.last, $month: range.month });
      const totals = { spending: 0, planned: 0, unbudgeted: 0, budgetedSpending: 0 };
      for (const row of rows) {
        totals.spending += row.spent;
        if (row.id) {
          totals.planned += row.amount;
          totals.budgetedSpending += row.spent;
        } else {
          totals.unbudgeted += row.spent;
        }
      }
      return { range, rows, totals };
    },
    save(fields, limitId) {
      return transaction(db, () => {
        const existing = limitId === undefined ? null : limit(limitId);
        if (existing) assertVersion(existing, fields.version);
        const month = existing?.month ?? monthBounds(fields.month).month;
        const source = category(existing?.category_id ?? id(fields.category));
        if (!existing && source.archived) throw new Conflict('Choose an active category.');
        const amount = decimal(fields.amount, 'Budget limit', 1, 999999999);
        const notes = text(fields.notes, 'Notes', 500, true);
        if (existing) {
          db.prepare('UPDATE budget_limits SET amount = ?, notes = ?, version = version + 1 WHERE id = ?')
            .run(amount, notes, limitId);
          return limitId;
        }
        if (db.prepare('SELECT 1 FROM budget_limits WHERE month = ? AND category_id = ?').get(month, source.id)) {
          throw new Conflict('This category already has a budget for that month.');
        }
        return execId(db, 'INSERT INTO budget_limits(month, category_id, amount, notes) VALUES (?, ?, ?, ?)',
          month, source.id, amount, notes);
      });
    },
    remove(limitId, fields) {
      return transaction(db, () => {
        const current = limit(limitId);
        assertVersion(current, fields.version);
        db.prepare('DELETE FROM budget_limits WHERE id = ?').run(limitId);
        return current.month;
      });
    },
  };
}

export function selectedMonth(raw, selected) {
  const value = raw === null ? selected.slice(0, 7) : raw;
  if (!/^\d{4}-\d{2}$/.test(value)) throw new ValidationError('Choose a month such as 2030-05.');
  return monthBounds(value).month;
}
