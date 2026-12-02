import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { backupDatabase } from '../src/local-backup.js';
import { openWeekboard } from '../src/weekboard.js';
import { date, expenseFields, moneyFixture } from '../test-support/scenarios.js';

function fixtures(t) {
  const directory = mkdtempSync(join(tmpdir(), 'weekboard-backup-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return {
    directory,
    source: join(directory, 'source.sqlite'),
    copied: join(directory, 'copy.sqlite'),
  };
}

const command = fileURLToPath(new URL('../src/local-backup.js', import.meta.url));

test('database snapshot contains every committed change and stays independent from the original', t => {
  const { source, copied } = fixtures(t);
  const app = openWeekboard(source);
  try {
    const { home } = moneyFixture(app);
    app.money.saveExpense(expenseFields(home, { amount: '2.75', label: 'First sample receipt' }));
    const completed = app.checklist.save({ day: date, title: 'Demo book returned', area: 'personal' });
    app.checklist.change(completed, { action: 'complete', version: 1 }, date);
    assert.equal(backupDatabase(source, copied), copied);
    assert.equal(lstatSync(copied).mode & 0o077, 0);
    app.money.saveExpense(expenseFields(home, { amount: '7', label: 'Later sample receipt' }));
    const snapshot = openWeekboard(copied);
    try {
      assert.equal(app.money.overview(date, date).totals.expenses, 975);
      assert.equal(snapshot.money.overview(date, date).totals.expenses, 275);
      assert.deepEqual(snapshot.register({}, date).rows.map(item => item.title), ['First sample receipt']);
      assert.equal(snapshot.checklist.find(completed).completed_day, date);
      snapshot.checklist.change(completed, { action: 'reopen', version: 2 }, date);
      assert.equal(app.checklist.find(completed).completed_day, date);
    } finally {
      snapshot.close();
    }
  } finally {
    app.close();
  }
});

test('backup does not overwrite an existing file, the source, or a symbolic link', t => {
  const { directory, source, copied } = fixtures(t);
  openWeekboard(source).close();
  const link = join(directory, 'shortcut.sqlite');
  symlinkSync(source, link);
  writeFileSync(copied, 'Keep this sample data');
  assert.throws(() => backupDatabase(source, copied), /already exists/);
  assert.throws(() => backupDatabase(source, source), /already exists/);
  assert.throws(() => backupDatabase(source, link), /already exists/);
  assert.throws(() => backupDatabase(link, join(directory, 'different.sqlite')), /existing local database/);
  assert.equal(readFileSync(copied, 'utf8'), 'Keep this sample data');
  assert.ok(lstatSync(link).isSymbolicLink());
  const db = openWeekboard(source);
  try {
    assert.equal(db.overview(date).days.length, 7);
  } finally {
    db.close();
  }
});

test('missing and unreasonable backup paths do not leave behind a new file', t => {
  const { directory, source, copied } = fixtures(t);
  assert.throws(() => backupDatabase(source, copied), /existing local database file/);
  assert.equal(existsSync(source), false);
  assert.equal(existsSync(copied), false);
  openWeekboard(source).close();
  const wrongExtension = join(directory, 'report.txt');
  const missingParent = join(directory, 'missing', 'snapshot.db');
  assert.throws(() => backupDatabase(source, wrongExtension), /destination/);
  assert.throws(() => backupDatabase(source, missingParent), /Create the destination folder first/);
  assert.equal(existsSync(wrongExtension), false);
  assert.equal(existsSync(missingParent), false);
});

test('a non-Weekboard SQLite database is rejected without creating a destination', t => {
  const { source, copied } = fixtures(t);
  const db = new DatabaseSync(source);
  db.exec('CREATE TABLE sample_other (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
  db.prepare('INSERT INTO sample_other VALUES (?, ?)').run(1, 'Fictional data');
  db.close();
  assert.throws(() => backupDatabase(source, copied), /not a Weekboard database/);
  assert.equal(existsSync(copied), false);
  const reopened = new DatabaseSync(source, { readOnly: true });
  try {
    assert.equal(reopened.prepare('SELECT name FROM sample_other').get().name, 'Fictional data');
  } finally {
    reopened.close();
  }
});

test('backup command accepts an explicit source and reports errors via the exit code', t => {
  const { directory, source, copied } = fixtures(t);
  openWeekboard(source).close();
  const run = args => spawnSync(process.execPath, [command, ...args], { cwd: directory, encoding: 'utf8' });
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: npm run backup/);
  const missing = run([]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Usage:/);
  const succeeded = run([copied, source]);
  assert.equal(succeeded.status, 0, succeeded.stderr);
  assert.match(succeeded.stdout, /Saved local backup: copy\.sqlite/);
  assert.equal(existsSync(copied), true);
  const conflicting = run([copied, source]);
  assert.equal(conflicting.status, 1);
  assert.match(conflicting.stderr, /destination already exists/);
});

test('the default backup source follows the local WEEKBOARD_DB setting', t => {
  const { directory, source, copied } = fixtures(t);
  const app = openWeekboard(source);
  app.money.saveCategory({ name: 'Demo saved category' });
  app.close();
  const result = spawnSync(process.execPath, [command, copied], {
    cwd: directory,
    env: { ...process.env, WEEKBOARD_DB: source },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const saved = openWeekboard(copied);
  try {
    assert.equal(saved.money.categories()[0].name, 'Demo saved category');
  } finally {
    saved.close();
  }
});
