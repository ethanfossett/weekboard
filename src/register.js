import { day, id, integer, text, ValidationError, week } from './values.js';

const pageSize = 20;

export function openRegister(db) {
  const activity = `WITH activity AS (
    SELECT 'expense' AS kind, e.id AS record_id, e.day, e.label AS title, e.amount,
      e.category_id, c.name AS category, e.notes, NULL AS due_day
    FROM expenses e JOIN categories c ON c.id = e.category_id
    WHERE e.day BETWEEN $from AND $to
    UNION ALL
    SELECT 'payment', p.bill_id, p.paid_day, p.name, p.amount, p.category_id, c.name, p.notes, p.due_day
    FROM bill_payments p JOIN categories c ON c.id = p.category_id
    WHERE p.paid_day BETWEEN $from AND $to
  ), filtered AS (
    SELECT * FROM activity
    WHERE ($category IS NULL OR category_id = $category)
      AND ($kind IS NULL OR kind = $kind)
      AND ($query = '' OR instr(lower(title), lower($query)) > 0 OR instr(lower(notes), lower($query)) > 0)
  )`;
  const summary = db.prepare(activity + `SELECT count(*) AS count, coalesce(sum(amount), 0) AS total,
    coalesce(sum(CASE WHEN kind = 'expense' THEN amount ELSE 0 END), 0) AS expenses,
    coalesce(sum(CASE WHEN kind = 'payment' THEN amount ELSE 0 END), 0) AS payments
    FROM filtered`);
  const rows = db.prepare(activity + `SELECT * FROM filtered
    ORDER BY day DESC, kind, record_id DESC, due_day DESC LIMIT ${pageSize} OFFSET $offset`);

  return function register(options, selected) {
    const range = week(selected);
    const from = options.from ? day(options.from) : range.from;
    const to = options.to ? day(options.to) : range.to;
    if (from > to) throw new ValidationError('The start date must be on or before the end date.');
    const category = options.category ? id(options.category) : null;
    const kind = options.kind || null;
    if (kind && kind !== 'expense' && kind !== 'payment') throw new ValidationError('Choose a valid transaction type.');
    const query = text(options.q, 'Search', 80, true);
    const requested = options.page ? integer(options.page, 'Page', 1, 9999999) : 1;
    const bindings = { $from: from, $to: to, $category: category, $kind: kind, $query: query };
    const totals = { ...summary.get(bindings) };
    const pages = Math.max(1, Math.ceil(totals.count / pageSize));
    const current = Math.min(requested, pages);
    return {
      filters: { from, to, category, kind, q: query },
      totals, pages, current,
      rows: rows.all({ ...bindings, $offset: (current - 1) * pageSize }),
    };
  };
}
