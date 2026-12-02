export class ValidationError extends Error {
  status = 400;
}

export class NotFound extends Error {
  status = 404;
}

export class Conflict extends Error {
  status = 409;
}

export function text(value, label, max = 80, optional = false) {
  const result = typeof value === 'string' ? value.trim() : '';
  if ((!optional && !result) || result.length > max) {
    const range = optional ? 'at most ' + max : 'between 1 and ' + max;
    throw new ValidationError(label + ' must have ' + range + ' characters.');
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(result)) {
    throw new ValidationError(label + ' contains an unsupported character.');
  }
  return result;
}

export function integer(value, label, min, max) {
  const raw = String(value ?? '').trim();
  if (!/^\d{1,15}$/.test(raw)) {
    throw new ValidationError(label + ' must be a whole number.');
  }
  const number = Number(raw);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new ValidationError(label + ' must be between ' + min + ' and ' + max + '.');
  }
  return number;
}

export function choice(value, options, label) {
  if (!options.includes(value)) throw new ValidationError('Choose a valid ' + label + '.');
  return value;
}

export function decimal(value, label, min, max) {
  const raw = String(value ?? '').trim();
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw new ValidationError(label + ' must be a number with up to two decimal places.');
  const scaled = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (scaled < min || scaled > max) {
    throw new ValidationError(label + ' must be between ' + min / 100 + ' and ' + max / 100 + '.');
  }
  return scaled;
}

export function id(value) {
  return integer(value, 'Record ID', 1, 999999999999);
}

export function version(value) {
  return integer(value, 'Version', 1, 999999999999);
}

export function day(value) {
  if (typeof value !== 'string' || !/^(?:19\d\d|20\d\d|2100)-\d\d-\d\d$/.test(value)) {
    throw new ValidationError('Enter a date from 1900 to 2100.');
  }
  const asDate = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+asDate) || asDate.toISOString().slice(0, 10) !== value) {
    throw new ValidationError('Enter a valid calendar date.');
  }
  return value;
}

export function shiftDay(value, delta) {
  const date = new Date(day(value) + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

export function week(value) {
  const selected = day(value);
  const weekday = new Date(selected + 'T00:00:00Z').getUTCDay();
  const offset = -((weekday + 6) % 7);
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(selected, index + offset))
    .filter(value => value >= '1900-01-01' && value <= '2100-12-31');
  return { from: days[0], to: days.at(-1), days };
}

export function localDay(time = new Date()) {
  return [String(time.getFullYear()).padStart(4, '0'), String(time.getMonth() + 1).padStart(2, '0'),
    String(time.getDate()).padStart(2, '0')].join('-');
}

export function money(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export function scaledText(value) {
  return (value / 100).toFixed(2);
}

export function grams(value) {
  return (value / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' g';
}

export function todayFrom(clock) {
  const result = clock();
  if (!(result instanceof Date) || !Number.isFinite(+result)) throw new Error('Invalid app clock.');
  return localDay(result);
}

export function dateLabel(value) {
  const [year, month, date] = value.split('-').map(Number);
  const time = new Date(Date.UTC(year, month - 1, date));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(time);
}

export function assertVersion(record, expected) {
  if (record.version !== version(expected)) {
    throw new Conflict('This record changed. Review the current version before saving again.');
  }
}

export function sum(rows, key) {
  return rows.reduce((total, row) => total + row[key], 0);
}
