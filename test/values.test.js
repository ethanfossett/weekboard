import assert from 'node:assert/strict';
import test from 'node:test';
import { assertVersion, choice, Conflict, dateLabel, day, decimal, grams, id, integer,
  localDay, money, scaledText, shiftDay, sum, text, todayFrom, ValidationError, version, week } from '../src/values.js';
import { billOccurs } from '../src/money.js';
import { monthBounds, selectedMonth } from '../src/budgets.js';

test('date parser accepts actual dates and rejects malformed or out-of-range days', () => {
  const valid = [
    '1900-01-01',
    '1999-12-31',
    '2000-02-29',
    '2032-02-29',
    '2099-12-31',
    '2100-12-31',
  ];
  const invalid = [
    undefined,
    null,
    true,
    20300515,
    '',
    ' 2030-05-15',
    '2030-05-15 ',
    '2030-05-15T00:00:00Z',
    '2030/05/15',
    '2030-5-15',
    '2030-05-1',
    '2030-00-01',
    '2030-01-00',
    '2030-13-01',
    '2030-02-30',
    '2030-04-31',
    '1900-02-29',
    '2100-02-29',
    '1899-12-31',
    '2101-01-01',
  ];
  for (const value of valid) assert.equal(day(value), value);
  for (const value of invalid) assert.throws(() => day(value), ValidationError, String(value));
});

test('moving dates uses calendar days across month, leap and daylight-saving boundaries', () => {
  for (const [date, offset, expected] of [
    ['2000-02-28', 1, '2000-02-29'],
    ['2000-02-29', 1, '2000-03-01'],
    ['2000-03-01', -1, '2000-02-29'],
    ['1900-02-28', 1, '1900-03-01'],
    ['2100-02-28', 1, '2100-03-01'],
    ['2030-01-01', -1, '2029-12-31'],
    ['2030-12-31', 1, '2031-01-01'],
    ['2030-03-10', 1, '2030-03-11'],
    ['2030-11-03', -2, '2030-11-01'],
  ]) {
    assert.equal(shiftDay(date, offset), expected);
  }
});

test('weekly navigation is Monday-based for every day and clips the supported range', () => {
  const standard = {
    from: '2030-05-13',
    to: '2030-05-19',
    days: [
      '2030-05-13',
      '2030-05-14',
      '2030-05-15',
      '2030-05-16',
      '2030-05-17',
      '2030-05-18',
      '2030-05-19',
    ],
  };
  for (const date of standard.days) assert.deepEqual(week(date), standard);
  assert.equal(week('2030-01-01').from, '2029-12-31');
  assert.equal(week('2030-01-01').to, '2030-01-06');
  assert.equal(week('1900-01-01').from, '1900-01-01');
  assert.deepEqual(week('2100-12-31').days, [
    '2100-12-27', '2100-12-28', '2100-12-29', '2100-12-30', '2100-12-31',
  ]);
});

test('month boundaries validate malformed months and keep leap days', () => {
  for (const [value, lastDay] of [
    ['1900-01', '31'],
    ['1900-02', '28'],
    ['2000-02', '29'],
    ['2030-04', '30'],
    ['2030-08', '31'],
    ['2032-02', '29'],
    ['2100-02', '28'],
    ['2100-12', '31'],
  ]) {
    assert.deepEqual(monthBounds(value), {
      month: value,
      first: value + '-01',
      last: value + '-' + lastDay,
    });
  }
  for (const value of ['2030', '2030-1', '2030-00', '2030-13', '2030-05-15', '2101-01', ' 2030-01', '']) {
    assert.throws(() => selectedMonth(value, '2030-05-15'), ValidationError);
  }
  assert.equal(selectedMonth(null, '2030-05-15'), '2030-05');
  assert.equal(selectedMonth('2030-04', '2030-05-15'), '2030-04');
});

test('decimal inputs use integer hundredths and reject ambiguous numeric formats', () => {
  for (const [raw, expected] of [
    [0, 0],
    ['0', 0],
    ['0.0', 0],
    ['00.01', 1],
    ['0.10', 10],
    ['0.29', 29],
    [' 1.09 ', 109],
    ['8.5', 850],
    [2, 200],
    ['9999999.99', 999999999],
  ]) {
    assert.equal(decimal(raw, 'Amount', 0, 999999999), expected);
  }
  for (const raw of [
    '',
    null,
    '1.',
    '.25',
    '1.234',
    '1e2',
    '0x10',
    '-2',
    '+4',
    '1,000',
    '5,25',
    '$20',
    'NaN',
    'Infinity',
    true,
    '10000000',
  ]) {
    assert.throws(() => decimal(raw, 'Amount', 0, 999999999), ValidationError, String(raw));
  }
  assert.throws(() => decimal('0', 'Amount', 1, 10), /Amount must be between/);
});

test('whole number, record IDs and versions validate without coercing malformed input', () => {
  assert.equal(integer(' 08 ', 'Reps', 1, 20), 8);
  assert.equal(integer(0, 'Starting set', 0, 20), 0);
  assert.equal(id('999999999999'), 999999999999);
  assert.equal(version('00001'), 1);
  for (const value of ['', null, [], '  ', '-1', '+1', '1.0', '1e1', '0x1', '1,000', '101', '9007199254740993']) {
    assert.throws(() => integer(value, 'Count', 1, 100), ValidationError, String(value));
  }
  assert.throws(() => id('0'), /Record ID/);
  assert.throws(() => version('1000000000000'), /Version/);
});

test('optimistic version checks distinguish stale changes from invalid form values', () => {
  const record = { version: 2 };
  assert.doesNotThrow(() => assertVersion(record, '2'));
  assert.throws(() => assertVersion(record, '1'), Conflict);
  assert.throws(() => assertVersion(record, '3'), Conflict);
  assert.throws(() => assertVersion(record, ''), ValidationError);
});

test('text trims incidental spaces and preserves plain Unicode and line breaks', () => {
  assert.equal(text('  Training – light 🏋  ', 'Title'), 'Training – light 🏋');
  assert.equal(text('Demo\nnotes', 'Notes', 500, true), 'Demo\nnotes');
  assert.equal(text(undefined, 'Notes', 500, true), '');
  assert.equal(text('   ', 'Notes', 500, true), '');
  assert.throws(() => text('   ', 'Title'), /Title must/);
  assert.throws(() => text(7, 'Title'), /Title must/);
  assert.throws(() => text('long', 'Title', 3), /Title must/);
  assert.throws(() => text('x\u0000y', 'Title'), /unsupported character/);
  assert.throws(() => text('x\u007fy', 'Title'), /unsupported character/);
});

test('enums compare the submitted value exactly', () => {
  const values = ['monthly', 'once'];
  assert.equal(choice('once', values, 'cadence'), 'once');
  for (const invalid of [null, 'ONCE', 'weekly', ' once', 'once ', 'constructor']) {
    assert.throws(() => choice(invalid, values, 'cadence'), /Choose a valid cadence/);
  }
});

test('presentation helpers keep display, local dates and aggregate arithmetic distinct', () => {
  assert.equal(money(123456), '$1,234.56');
  assert.equal(money(-25), '-$0.25');
  assert.equal(money(0), '$0.00');
  assert.equal(scaledText(1250), '12.50');
  assert.equal(scaledText(1), '0.01');
  assert.equal(grams(1250), '12.5 g');
  assert.equal(grams(2501), '25.01 g');
  assert.equal(dateLabel('2030-05-15'), 'Wed, May 15');
  const time = new Date(2030, 4, 15, 0, 3);
  assert.equal(localDay(time), '2030-05-15');
  assert.equal(todayFrom(() => time), '2030-05-15');
  assert.throws(() => todayFrom(() => dateLabel('2030-05-15')), /Invalid app clock/);
  assert.throws(() => todayFrom(() => new Date(NaN)), /Invalid app clock/);
  assert.equal(sum([{ cents: 159 }, { cents: 35 }], 'cents'), 194);
  assert.equal(sum([], 'cents'), 0);
});

test('bill cadence preserves the anchor and never occurs before its first due date', () => {
  const cases = [
    ['once', '2030-05-15', '2030-05-14', false],
    ['once', '2030-05-15', '2030-05-15', true],
    ['once', '2030-05-15', '2030-05-16', false],
    ['once', '2030-05-15', '2031-05-15', false],
    ['weekly', '2029-12-26', '2030-01-02', true],
    ['weekly', '2030-03-03', '2030-03-10', true],
    ['weekly', '2030-03-03', '2030-03-11', false],
    ['weekly', '2030-03-03', '2030-02-24', false],
    ['monthly', '2030-01-31', '2030-02-27', false],
    ['monthly', '2030-01-31', '2030-02-28', true],
    ['monthly', '2030-01-31', '2030-03-28', false],
    ['monthly', '2030-01-31', '2030-03-31', true],
    ['monthly', '2030-01-31', '2030-04-30', true],
    ['monthly', '2032-01-31', '2032-02-29', true],
    ['yearly', '2028-02-29', '2029-02-28', true],
    ['yearly', '2028-02-29', '2031-03-01', false],
    ['yearly', '2028-02-29', '2032-02-28', false],
    ['yearly', '2028-02-29', '2032-02-29', true],
    ['yearly', '2030-12-31', '2031-01-31', false],
    ['yearly', '2030-12-31', '2031-12-31', true],
  ];
  for (const [cadence, first_due, date, expected] of cases) {
    assert.equal(billOccurs({ cadence, first_due }, date), expected, [cadence, first_due, date].join(' '));
  }
});
