import { chmodSync, existsSync, linkSync, lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const extension = /\.(sqlite|db)$/i;
const requiredTables = ['categories', 'expenses', 'foods', 'meal_calendar', 'training_sessions', 'checklist'];

function verifyWeekboard(db) {
  const find = db.prepare('SELECT 1 FROM sqlite_schema WHERE type = \'table\' AND name = ?');
  if (!requiredTables.every(table => find.get(table))) {
    throw new Error('The source is not a Weekboard database.');
  }
  const check = db.prepare('PRAGMA quick_check').all();
  if (check.length !== 1 || check[0].quick_check !== 'ok') {
    throw new Error('The source database did not pass its integrity check.');
  }
}

function openSource(source) {
  if (!extension.test(source)) throw new Error('Use a .sqlite or .db file as the source.');
  if (!existsSync(source) || !lstatSync(source).isFile()) {
    throw new Error('The source must be an existing local database file.');
  }
  const database = new DatabaseSync(source, { readOnly: true });
  try {
    verifyWeekboard(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function destinationPath(destination) {
  if (!extension.test(destination)) throw new Error('Use a new .sqlite or .db file as the destination.');
  const absolute = resolve(destination);
  const folder = dirname(absolute);
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) {
    throw new Error('Create the destination folder first.');
  }
  return absolute;
}

export function backupDatabase(source, destination) {
  const target = destinationPath(destination);
  const db = openSource(resolve(source));
  try {
    createSnapshot(db, target);
    return target;
  } finally {
    db.close();
  }
}

function createSnapshot(db, target) {
  const directory = mkdtempSync(resolve(dirname(target), '.weekboard-backup-'));
  const temporary = resolve(directory, 'copy.sqlite');
  try {
    db.exec('PRAGMA busy_timeout = 3000;');
    db.prepare('VACUUM INTO ?').run(temporary);
    const copy = openSource(temporary);
    copy.close();
    chmodSync(temporary, 0o600);
    try {
      linkSync(temporary, target);
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('The destination already exists. Pick a new filename.');
      throw error;
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function runBackup(args) {
  const [destination, source = process.env.WEEKBOARD_DB ?? 'data/weekboard.sqlite'] = args;
  if (args.length > 2 || !destination || destination === '--help') {
    const message = 'Usage: npm run backup -- <new-file.sqlite> [source-file.sqlite]';
    if (destination === '--help' && args.length === 1) console.log(message);
    else {
      console.error(message);
      process.exitCode = 1;
    }
    return;
  }
  try {
    const result = backupDatabase(source, destination);
    console.log('Saved local backup: ' + basename(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runBackup(process.argv.slice(2));
}
