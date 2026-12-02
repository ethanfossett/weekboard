import { Conflict, ValidationError, assertVersion, choice, day, decimal, shiftDay, sum, text } from './values.js';
import { execId, one, transaction } from './database.js';

export const cadences = ['once', 'weekly', 'monthly', 'yearly'];

function splitDate(value) {
  return value.split('-').map(Number);
}

function monthDay(year, month, anchorDay) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const value = new Date(Date.UTC(year, month - 1, Math.min(last, anchorDay)));
  return value.toISOString().slice(0, 10);
}

export function billOccurs(bill, date) {
  if (date < bill.first_due) return false;
  if (bill.cadence === 'once') return bill.first_due === date;
  if (bill.cadence === 'weekly') {
    const diff = Date.parse(date) - Date.parse(bill.first_due);
    return diff % (7 * 86400000) === 0;
  }
  const [, anchorMonth, anchorDay] = splitDate(bill.first_due);
  const [year, month] = splitDate(date);
  if (bill.cadence === 'yearly' && month !== anchorMonth) return false;
  return monthDay(year, month, anchorDay) === date;
}

function dateRange(from, to) {
  day(from);
  day(to);
  const count = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (count < 1 || count > 366) throw new ValidationError('Choose a range from 1 to 366 days.');
  return Array.from({ length: count }, (_, index) => shiftDay(from, index));
}

function expenseFields(fields) {
  return {
    date: day(fields.day),
    name: text(fields.label, 'Expense name'),
    amount: decimal(fields.amount, 'Amount', 1, 999999999),
    notes: text(fields.notes, 'Notes', 500, true),
  };
}

export function openMoney(db) {
  const getCategory = id => one(db, 'SELECT * FROM categories WHERE id = ?', [id], 'Category');
  const getBill = id => one(db, 'SELECT * FROM bills WHERE id = ?', [id], 'Bill');
  const getExpense = id => one(db, 'SELECT * FROM expenses WHERE id = ?', [id], 'Expense');
  const payments = filter => db.prepare(`SELECT p.*, c.name AS category FROM bill_payments p
    JOIN categories c ON c.id = p.category_id WHERE p.${filter} BETWEEN ? AND ?
    ORDER BY p.${filter}, p.bill_id`);
  const bills = () => db.prepare(`SELECT b.*, c.name AS category FROM bills b
    JOIN categories c ON c.id = b.category_id ORDER BY b.archived, b.name, b.id`).all();
  const expenses = db.prepare(`SELECT e.*, c.name AS category FROM expenses e
    JOIN categories c ON c.id = e.category_id WHERE day BETWEEN ? AND ? ORDER BY day DESC, e.id DESC`);

  function categoryFor(value, current) {
    const category = getCategory(Number(value));
    if (category.archived && category.id !== current) throw new Conflict('This category is archived.');
    return category.id;
  }

  function billFields(fields, current) {
    return {
      category: categoryFor(fields.category, current?.category_id),
      name: text(fields.name, 'Bill name'),
      amount: decimal(fields.amount, 'Amount', 1, 999999999),
      due: day(fields.firstDue),
      cadence: choice(fields.cadence, cadences, 'bill cadence'),
      notes: text(fields.notes, 'Notes', 500, true),
    };
  }

  const getPayment = (id, due) => one(db, 'SELECT * FROM bill_payments WHERE bill_id = ? AND due_day = ?',
    [id, day(due)], 'Bill payment');

  function occurrences(from, to) {
    const dates = dateRange(from, to);
    const recorded = payments('due_day').all(from, to);
    const known = new Set(recorded.map(item => item.bill_id + ':' + item.due_day));
    const upcoming = [];
    for (const bill of bills()) {
      if (bill.archived) continue;
      for (const date of dates) {
        if (billOccurs(bill, date) && !known.has(bill.id + ':' + date)) {
          upcoming.push({ bill_id: bill.id, due_day: date, name: bill.name, amount: bill.amount,
            category: bill.category, paid_day: null });
        }
      }
    }
    return [...recorded, ...upcoming].sort((a, b) =>
      a.due_day.localeCompare(b.due_day) || a.name.localeCompare(b.name) || a.bill_id - b.bill_id);
  }

  return {
    getCategory,
    categories: () => db.prepare('SELECT * FROM categories ORDER BY archived, name').all(),
    saveCategory(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : getCategory(id);
        if (current) assertVersion(current, fields.version);
        const name = text(fields.name, 'Category name');
        const duplicate = db.prepare('SELECT id FROM categories WHERE name = ? AND id <> ?')
          .get(name, id ?? 0);
        if (duplicate) throw new Conflict('A category already uses this name.');
        if (!current) return execId(db, 'INSERT INTO categories(name) VALUES (?)', name);
        db.prepare('UPDATE categories SET name = ?, version = version + 1 WHERE id = ?').run(name, id);
        return id;
      });
    },
    archiveCategory(id, fields) {
      return transaction(db, () => {
        assertVersion(getCategory(id), fields.version);
        const archived = choice(fields.archived, ['0', '1'], 'archive state');
        db.prepare('UPDATE categories SET archived = ?, version = version + 1 WHERE id = ?').run(Number(archived), id);
      });
    },
    getBill,
    bills,
    saveBill(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : getBill(id);
        if (current) assertVersion(current, fields.version);
        const data = billFields(fields, current);
        if (!current) {
          return execId(db, `INSERT INTO bills(category_id, name, amount, first_due, cadence, notes)
            VALUES (?, ?, ?, ?, ?, ?)`, ...Object.values(data));
        }
        const hasPayments = db.prepare('SELECT 1 FROM bill_payments WHERE bill_id = ? LIMIT 1').get(id);
        if (hasPayments && (data.due !== current.first_due || data.cadence !== current.cadence)) {
          throw new Conflict('This bill has paid occurrences. Keep its schedule or archive it and create a new bill.');
        }
        db.prepare(`UPDATE bills SET category_id = ?, name = ?, amount = ?, first_due = ?, cadence = ?,
          notes = ?, version = version + 1 WHERE id = ?`).run(...Object.values(data), id);
        return id;
      });
    },
    archiveBill(id, fields) {
      return transaction(db, () => {
        assertVersion(getBill(id), fields.version);
        const archived = choice(fields.archived, ['0', '1'], 'archive state');
        db.prepare('UPDATE bills SET archived = ?, version = version + 1 WHERE id = ?').run(Number(archived), id);
      });
    },
    billHistory(id) {
      getBill(id);
      return db.prepare('SELECT * FROM bill_payments WHERE bill_id = ? ORDER BY due_day DESC').all(id);
    },
    getPayment,
    correctPayment(id, due, fields) {
      return transaction(db, () => {
        const current = getPayment(id, due);
        assertVersion(current, fields.version);
        const paid = day(fields.paid);
        const amount = decimal(fields.amount, 'Amount paid', 1, 999999999);
        const notes = text(fields.notes, 'Payment notes', 500, true);
        db.prepare(`UPDATE bill_payments SET paid_day = ?, amount = ?, notes = ?, version = version + 1
          WHERE bill_id = ? AND due_day = ?`).run(paid, amount, notes, id, due);
      });
    },
    pay(id, fields) {
      return transaction(db, () => {
        const bill = getBill(id);
        const due = day(fields.due);
        const paid = day(fields.paid);
        const existing = db.prepare('SELECT * FROM bill_payments WHERE bill_id = ? AND due_day = ?').get(id, due);
        if (existing) {
          const amount = fields.amount ? decimal(fields.amount, 'Amount paid', 1, 999999999) : existing.amount;
          if (existing.paid_day === paid && existing.amount === amount) return existing;
          throw new Conflict('This bill occurrence is already paid. Open its payment to correct it.');
        }
        assertVersion(bill, fields.version);
        if (bill.archived || !billOccurs(bill, due)) throw new Conflict('This is not a payable occurrence.');
        const actual = fields.amount === undefined || fields.amount === '' ? bill.amount :
          decimal(fields.amount, 'Amount paid', 1, 999999999);
        db.prepare(`INSERT INTO bill_payments(bill_id, due_day, paid_day, amount, name, category_id, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, due, paid, actual, bill.name, bill.category_id,
          text(fields.notes, 'Notes', 500, true));
      });
    },
    occurrences,
    getExpense,
    saveExpense(fields, id) {
      return transaction(db, () => {
        const current = id == null ? null : getExpense(id);
        if (current) assertVersion(current, fields.version);
        const data = expenseFields(fields);
        const category = categoryFor(fields.category, current?.category_id);
        const params = [category, data.date, data.name, data.amount, data.notes];
        if (!current) {
          return execId(db, `INSERT INTO expenses(category_id, day, label, amount, notes)
            VALUES (?, ?, ?, ?, ?)`, ...params);
        }
        db.prepare(`UPDATE expenses SET category_id = ?, day = ?, label = ?, amount = ?, notes = ?,
          version = version + 1 WHERE id = ?`).run(...params, id);
        return id;
      });
    },
    removeExpense(id, fields) {
      return transaction(db, () => {
        assertVersion(getExpense(id), fields.version);
        db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
      });
    },
    overview(from, to) {
      const due = occurrences(from, to);
      const paid = payments('paid_day').all(from, to);
      const spent = expenses.all(from, to);
      const open = due.filter(item => !item.paid_day);
      const grouped = new Map();
      for (const item of [...paid, ...spent]) {
        grouped.set(item.category, (grouped.get(item.category) ?? 0) + item.amount);
      }
      return {
        due, paid, spent, open,
        totals: { due: sum(open, 'amount'), paid: sum(paid, 'amount'), expenses: sum(spent, 'amount') },
        categories: [...grouped.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      };
    },
  };
}
