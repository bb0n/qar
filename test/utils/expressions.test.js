import { evaluateExpression, evaluateOperand } from '../../src/utils/expressions.js';

describe('expressions extensions', () => {
  test('$strLenCP and $split', () => {
    const expr = { $strLenCP: { $concat: ['hello', ' ', 'world'] } };
    const res = evaluateExpression(expr);
    expect(res).toBe(11);
  });

  test('$size and $arrayElemAt', () => {
    const expr = { $size: ['a', 'b', 'c'] };
    expect(evaluateExpression(expr)).toBe(3);
    const elem = evaluateExpression({ $arrayElemAt: [['x', 'y', 'z'], 1] });
    expect(elem).toBe('y');
  });

  test('$filter and $map', () => {
    const spec = { $filter: { input: ['a', 'bb', 'ccc'], cond: { $gt: [{ $strLenCP: '$$this' }, 1] } } };
    const filtered = evaluateExpression(spec);
    expect(filtered).toEqual(['bb', 'ccc']);

    const mapped = evaluateExpression({ $map: { input: [1, 2, 3], in: { $multiply: ['$$this', 2] } } });
    expect(mapped).toEqual([2, 4, 6]);
  });

  test('date parts and $cond', () => {
    const d = new Date('2020-05-15T12:34:56Z');
    expect(evaluateExpression({ $year: d })).toBe(2020);
    expect(evaluateExpression({ $month: d })).toBe(5);
    expect(evaluateExpression({ $dayOfMonth: d })).toBe(15);
    expect(evaluateExpression({ $hour: d })).toBe(12);
    expect(evaluateExpression({ $minute: d })).toBe(34);
    expect(evaluateExpression({ $second: d })).toBe(56);

    expect(evaluateExpression({ $cond: [true, 'yes', 'no'] })).toBe('yes');
  });

  test('$dayOfWeek, $dayOfYear, $week and the ISO week operators', () => {
    // Values from the MongoDB docs.
    const sales = new Date('2014-01-01T08:15:39.736Z');
    expect(evaluateExpression({ $dayOfWeek: sales })).toBe(4);
    expect(evaluateExpression({ $dayOfYear: sales })).toBe(1);
    expect(evaluateExpression({ $week: sales })).toBe(0);
    expect(evaluateExpression({ $week: new Date('2016-01-04') })).toBe(1);
    expect(evaluateExpression({ $week: new Date('1998-11-01T00:00:00Z') })).toBe(44);
    expect(evaluateExpression({ $isoWeek: new Date('2016-01-04') })).toBe(1);
    expect(evaluateExpression({ $isoWeek: new Date('2016-01-01') })).toBe(53);
    expect(evaluateExpression({ $isoWeek: new Date('1998-11-02T00:00:00Z') })).toBe(45);
    expect(evaluateExpression({ $isoWeekYear: new Date('2016-01-01') })).toBe(2015);
    expect(evaluateExpression({ $isoWeekYear: new Date('1998-11-02T00:00:00Z') })).toBe(1998);
    // Sunday is 7 in ISO numbering, 1 in the Sunday-first numbering.
    expect(evaluateExpression({ $isoDayOfWeek: new Date('2016-01-03') })).toBe(7);
    expect(evaluateExpression({ $isoDayOfWeek: new Date('2016-01-02') })).toBe(6);
    expect(evaluateExpression({ $dayOfWeek: new Date('2016-01-03') })).toBe(1);
    expect(evaluateExpression({ $week: null })).toBeNull();
    expect(evaluateExpression({ $isoWeek: '$missing' })).toBeNull();
    expect(() => evaluateExpression({ $week: '2009-04-09' })).toThrow(/\$week requires a date or numeric argument/);
  });

  test('$toInt and $toDouble', () => {
    expect(evaluateExpression({ $toInt: '123' })).toBe(123);
    expect(evaluateExpression({ $toDouble: '3.14' })).toBeCloseTo(3.14);
  });

  test('$toInt and $toDouble convert booleans and numeric values, and reject non-finite numbers', () => {
    expect(evaluateExpression({ $toInt: true })).toBe(1);
    expect(evaluateExpression({ $toInt: false })).toBe(0);
    expect(evaluateExpression({ $toDouble: 12.5 })).toBe(12.5);
    expect(() => evaluateExpression({ $toInt: Infinity })).toThrow(/cannot convert/);
    // A double-to-double conversion is a no-op, even for NaN and Infinity.
    expect(evaluateExpression({ $toDouble: NaN })).toBeNaN();
    expect(evaluateExpression({ $toDouble: Infinity })).toBe(Infinity);
  });

  test('edge cases and invalid forms', () => {
    // logical combinators with wrong types throw (MongoDB parse errors)
    expect(() => evaluateExpression({ $and: { a: 1 } })).toThrow(/\$and requires an array/);
    expect(() => evaluateExpression({ $or: { a: 1 } })).toThrow(/\$or requires an array/);

    // arithmetic/comparison with insufficient operands throw
    expect(() => evaluateExpression({ $add: [1] })).toThrow(/\$add requires an array/);
    expect(() => evaluateExpression({ $lt: [1] })).toThrow(/\$lt requires an array/);
    expect(() => evaluateExpression({ $lt: 'foo' })).toThrow(/\$lt requires an array/);

    // membership and string helpers with invalid args throw
    expect(() => evaluateExpression({ $in: [1] })).toThrow(/\$in requires an array/);
    expect(() => evaluateExpression({ $indexOfCP: ['a'] })).toThrow(/\$indexOfCP requires an array/);
    expect(() => evaluateExpression({ $split: ['a'] })).toThrow(/\$split requires an array/);
    expect(evaluateExpression({ $split: [null, '-'] })).toBeNull();
    expect(evaluateExpression({ $split: ['$missing', '-'] }, {})).toBeNull();
    expect(evaluateExpression({ $split: [123, '-'] })).toEqual(['123']);
    expect(() => evaluateExpression({ $split: ['a-b', ''] })).toThrow(/non-empty separator/);

    // array helpers invalid forms throw
    expect(() => evaluateExpression({ $filter: 'not-an-object' })).toThrow(/\$filter requires an object/);
    expect(() => evaluateExpression({ $map: 'x' })).toThrow(/\$map requires an object/);
    expect(() => evaluateExpression({ $reduce: 'x' })).toThrow(/\$reduce requires an object/);

    // conditional forms throw on invalid shapes
    expect(() => evaluateExpression({ $cond: 'x' })).toThrow(/\$cond requires/);
    expect(() => evaluateExpression({ $ifNull: 'x' })).toThrow(/\$ifNull requires an array/);
    expect(() => evaluateExpression({ $switch: 'x' })).toThrow(/\$switch requires an object/);
    expect(() => evaluateExpression({ $switch: { branches: [] } })).toThrow(/could not find a matching branch/);

    // concat/substring invalid
    expect(() => evaluateExpression({ $concat: 'x' })).toThrow(/\$concat requires an array/);
    expect(() => evaluateExpression({ $substr: ['a', 0] })).toThrow(/\$substr requires an array/);
    expect(() => evaluateExpression({ $substrCP: 'hello' })).toThrow(/\$substrCP requires an array/);

    // toDate invalid
    expect(() => evaluateExpression({ $toDate: 'not-a-date' })).toThrow(/cannot convert/);

    // size and arrayElemAt invalid forms
    expect(() => evaluateExpression({ $size: 'x' })).toThrow(/\$size requires an array/);
    expect(() => evaluateExpression({ $arrayElemAt: 'x' })).toThrow(/\$arrayElemAt requires an array/);
    expect(() => evaluateExpression({ $arrayElemAt: [1, 0] })).toThrow(/\$arrayElemAt requires an array/);
  });

  test('$divide by zero throws and $switch without default throws', () => {
    expect(() => evaluateExpression({ $divide: [1, 0] })).toThrow(/can't \$divide by zero/);
    expect(() => evaluateExpression({ $switch: { branches: [{ case: false, then: 'x' }] } })).toThrow(
      /could not find a matching branch/,
    );
  });

  test('empty expression object evaluates to an empty literal document', () => {
    expect(evaluateExpression({})).toEqual({});
    expect(evaluateExpression({}, { a: 1 })).toEqual({});
  });

  test('$toLower and $toUpper behaviors', () => {
    expect(evaluateExpression({ $toLower: 'ABC' })).toBe('abc');
    expect(evaluateExpression({ $toLower: null })).toBe('');
    expect(evaluateExpression({ $toUpper: 'abc' })).toBe('ABC');
    expect(evaluateExpression({ $toUpper: null })).toBe('');
  });

  test('concat, substr, reduce and switch', () => {
    expect(evaluateExpression({ $concat: ['a', 'b', 'c'] })).toBe('abc');
    expect(evaluateExpression({ $substr: ['hello', 1, 3] })).toBe('ell');

    const sum = evaluateExpression({
      $reduce: { input: [1, 2, 3], initialValue: 0, in: { $add: ['$$value', '$$this'] } },
    });
    expect(sum).toBe(6);

    const sw = evaluateExpression({ $switch: { branches: [{ case: { $eq: [1, 1] }, then: 'ok' }], default: 'no' } });
    expect(sw).toBe('ok');
  });

  test('unknown expression operator throws', () => {
    expect(() => evaluateExpression({ $unknown: 1 })).toThrow(/unknown operator/);
  });

  test('$not, $reduce non-array throw and $cond object form', () => {
    expect(evaluateExpression({ $not: { $eq: [1, 1] } })).toBe(false);
    // reduce with non-array input throws (MongoDB behavior)
    expect(() =>
      evaluateExpression({ $reduce: { input: 'x', initialValue: 5, in: { $add: ['$$value', 1] } } }),
    ).toThrow(/\$reduce requires an array input/);
    // $cond object form
    expect(evaluateExpression({ $cond: { if: { $eq: [2, 2] }, then: 'yes', else: 'no' } })).toBe('yes');
  });

  test('$year on invalid input throws and $toString null', () => {
    expect(() => evaluateExpression({ $year: 'not-a-date' })).toThrow(/\$year requires a date or numeric argument/);
    expect(evaluateExpression({ $toString: null })).toBeNull();
  });

  test('evaluateOperand variants and arithmetic/comparison ops', () => {
    // evaluateOperand: Date
    const d = new Date('2020-01-01T00:00:00Z');
    expect(evaluateOperand(d)).toEqual(d);

    // $$ var lookup
    expect(evaluateOperand('$$x', { __vars: { x: 7 } })).toBe(7);

    // $ field lookup
    expect(evaluateOperand('$a', { a: 3 })).toBe(3);

    // array/object operands
    expect(evaluateOperand([1, { $add: [1, 2] }])).toEqual([1, 3]);

    // arithmetic
    expect(evaluateExpression({ $add: [1, 2] })).toBe(3);
    expect(evaluateExpression({ $subtract: [5, 2] })).toBe(3);
    expect(evaluateExpression({ $multiply: [3, 2] })).toBe(6);
    expect(evaluateExpression({ $divide: [8, 2] })).toBe(4);

    // comparisons
    expect(evaluateExpression({ $lt: [1, 2] })).toBe(true);
    expect(evaluateExpression({ $lte: [2, 2] })).toBe(true);
    expect(evaluateExpression({ $gt: [3, 2] })).toBe(true);
    expect(evaluateExpression({ $gte: [2, 2] })).toBe(true);
    expect(evaluateExpression({ $eq: [1, 1] })).toBe(true);
    expect(evaluateExpression({ $ne: [1, 2] })).toBe(true);

    // $in valid
    expect(evaluateExpression({ $in: [2, [1, 2, 3]] })).toBe(true);

    // $strLenCP non-null
    expect(evaluateExpression({ $strLenCP: 'abc' })).toBe(3);

    // indexOf with start
    expect(evaluateExpression({ $indexOfCP: ['hello', 'l', 3] })).toBe(3);

    // arrayElemAt negative
    expect(evaluateExpression({ $arrayElemAt: [['a', 'b', 'c'], -1] })).toBe('c');

    // $ifNull with array
    expect(evaluateExpression({ $ifNull: [null, 'fallback'] })).toBe('fallback');

    // unknown operator is rejected
    expect(() => evaluateExpression({ $thisOpDoesNotExist: 1 })).toThrow(/unknown operator/);
  });

  test('$add and $multiply evaluate every operand', () => {
    expect(evaluateExpression({ $add: [1, 2, 3, 4] })).toBe(10);
    expect(evaluateExpression({ $multiply: [2, 3, 4] })).toBe(24);
    expect(evaluateExpression({ $add: ['$a', '$b', 5] }, { a: 2, b: 3 })).toBe(10);
    expect(evaluateExpression({ $multiply: [2, '$factor', 4] }, { factor: 3 })).toBe(24);
  });

  test('$and and $or with array operands', () => {
    expect(evaluateExpression({ $and: [{ $eq: [1, 1] }, { $lt: [1, 2] }] })).toBe(true);
    expect(evaluateExpression({ $or: [{ $eq: [1, 2] }, { $lt: [1, 2] }] })).toBe(true);
  });

  test('$toDate valid, concat with expression parts and substr with string args', () => {
    const dt = evaluateExpression({ $toDate: '2020-01-01T00:00:00Z' });
    expect(dt instanceof Date).toBe(true);
    expect(dt.getUTCFullYear()).toBe(2020);
    // Booleans are not a supported date input, like MongoDB.
    expect(() => evaluateExpression({ $toDate: true })).toThrow(/cannot convert/);

    expect(evaluateExpression({ $concat: [{ $toString: 5 }, 'x'] })).toBe('5x');

    expect(evaluateExpression({ $substr: ['hello', 1, 2] })).toBe('el');
    // Legacy semantics: negative start yields "", negative length yields the rest.
    expect(evaluateExpression({ $substr: ['hello', 3, -1] })).toBe('lo');
    expect(evaluateExpression({ $substr: ['hello', -2, 3] })).toBe('');
    expect(evaluateExpression({ $substr: [null, 0, 2] })).toBe('');
  });

  test('null/undefined expr and evaluateOperand $$ missing, indexOf start fallback and strLen null throw', () => {
    expect(evaluateExpression(null)).toBeNull();
    expect(evaluateExpression(undefined)).toBeUndefined();

    // $$var missing -> undefined
    expect(evaluateOperand('$$missing', {})).toBeUndefined();

    // $strLenCP with null throws (MongoDB requires a string)
    expect(() => evaluateExpression({ $strLenCP: null })).toThrow(/\$strLenCP requires a string/);

    // indexOf start must be a non-negative integer; a nullish string yields null
    expect(() => evaluateExpression({ $indexOfCP: ['hello', 'l', 'not-a-number'] })).toThrow(/non-negative integer start/);
    expect(() => evaluateExpression({ $indexOfCP: ['vanilla', 'll', -1] })).toThrow(/non-negative integer start/);
    expect(() => evaluateExpression({ $indexOfCP: ['vanilla', 'll', 2, -1] })).toThrow(/non-negative integer end/);
    expect(() => evaluateExpression({ $indexOfCP: ['hello', 5] })).toThrow(/requires a string argument/);
    expect(evaluateExpression({ $indexOfCP: [null, 'foo'] })).toBeNull();
    // A start beyond the end yields -1.
    expect(evaluateExpression({ $indexOfCP: ['vanilla', 'll', 3, 2] })).toBe(-1);
    expect(() => evaluateExpression({ $indexOfCP: [5, 'foo'] })).toThrow(/requires a string argument/);
  });

  test('$filter/$map/$reduce with ctx.__vars and $switch/default and toInt/toDouble fallbacks', () => {
    // provide ctx with __vars to hit that branch
    const ctx = { __vars: { pre: 1 } };
    expect(evaluateExpression({ $filter: { input: [1, 2, 3], cond: { $eq: ['$$this', 2] } } }, ctx)).toEqual([2]);
    expect(evaluateExpression({ $map: { input: [2], in: { $multiply: ['$$this', 3] } } }, ctx)).toEqual([6]);
    expect(
      evaluateExpression({ $reduce: { input: [1, 2], initialValue: 0, in: { $add: ['$$value', '$$this'] } } }, ctx),
    ).toBe(3);

    // switch with no branches/default throws (MongoDB behavior)
    expect(() => evaluateExpression({ $switch: { branches: [] } })).toThrow(/could not find a matching branch/);

    // Invalid numeric strings must not silently become zero.
    expect(() => evaluateExpression({ $toInt: 'abc' })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $toDouble: 'abc' })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $toInt: '12abc' })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $toDouble: '12.3abc' })).toThrow(/cannot convert/);
    expect(evaluateExpression({ $toInt: '12' })).toBe(12);
    expect(evaluateExpression({ $toDouble: '12.5' })).toBe(12.5);
    expect(evaluateExpression({ $toInt: 12.9 })).toBe(12);
    expect(evaluateExpression({ $toDouble: null })).toBeNull();

    // substr start/len must be integers; non-numeric arguments throw, like MongoDB
    expect(() => evaluateExpression({ $substr: ['hello', 'x', 'y'] })).toThrow(/requires an integer start/);
    expect(() => evaluateExpression({ $substr: ['hello', 1, 'y'] })).toThrow(/requires an integer length/);
  });

  test('$toDecimal converts like $toDouble without a Decimal128 type', () => {
    expect(evaluateExpression({ $toDecimal: '9.9' })).toBeCloseTo(9.9);
    expect(evaluateExpression({ $toDecimal: 5 })).toBe(5);
    expect(evaluateExpression({ $toDecimal: true })).toBe(1);
    expect(evaluateExpression({ $toDecimal: null })).toBeNull();
    expect(evaluateExpression({ $toDecimal: '$missing' }, {})).toBeNull();
    expect(() => evaluateExpression({ $toDecimal: {} })).toThrow(/cannot convert/);
    // A decimal conversion is a no-op for numbers, even NaN and Infinity.
    expect(evaluateExpression({ $toDecimal: NaN })).toBeNaN();
  });

  test('$convert follows the MongoDB conversion rules', () => {
    // Docs examples
    expect(evaluateExpression({ $convert: { input: 5, to: 'string' } })).toBe('5');
    expect(evaluateExpression({ $convert: { input: '10', to: 'int' } })).toBe(10);
    // Type identifiers as BSON numbers
    expect(evaluateExpression({ $convert: { input: '2.5', to: 19 } })).toBeCloseTo(2.5);
    expect(evaluateExpression({ $convert: { input: '10', to: 16 } })).toBe(10);
    // Same type is a no-op
    expect(evaluateExpression({ $convert: { input: 'abc', to: 'string' } })).toBe('abc');
    expect(evaluateExpression({ $convert: { input: true, to: 'bool' } })).toBe(true);
    expect(evaluateExpression({ $convert: { input: new Date('2024-01-01'), to: 'date' } }).getTime()).toBe(
      new Date('2024-01-01').getTime(),
    );
    // Numeric targets
    expect(evaluateExpression({ $convert: { input: 3.9, to: 'int' } })).toBe(3);
    expect(evaluateExpression({ $convert: { input: 3.9, to: 'long' } })).toBe(3);
    expect(evaluateExpression({ $convert: { input: '5.5', to: 'double' } })).toBe(5.5);
    expect(evaluateExpression({ $convert: { input: '2.5', to: 'decimal' } })).toBeCloseTo(2.5);
    // Boolean targets: every string, date, array and object converts to true,
    // like MongoDB; numbers follow zero/nonzero rules.
    expect(evaluateExpression({ $convert: { input: 'false', to: 'bool' } })).toBe(true);
    expect(evaluateExpression({ $convert: { input: '', to: 'bool' } })).toBe(true);
    expect(evaluateExpression({ $convert: { input: 0, to: 'bool' } })).toBe(false);
    expect(evaluateExpression({ $convert: { input: new Date(), to: 'bool' } })).toBe(true);
    // Date targets: booleans and non-ISO strings throw, like MongoDB.
    expect(evaluateExpression({ $convert: { input: 0, to: 'date' } }).getTime()).toBe(0);
    // Double targets: numbers pass through untouched (NaN/Infinity no-op).
    expect(evaluateExpression({ $convert: { input: NaN, to: 'double' } })).toBeNaN();
    // String targets: dates render as ISO-8601.
    expect(evaluateExpression({ $convert: { input: new Date('2020-06-15T10:30:00Z'), to: 'string' } })).toBe('2020-06-15T10:30:00.000Z');
    // onNull / onError
    expect(evaluateExpression({ $convert: { input: '$x', to: 'int', onNull: 0 } }, {})).toBe(0);
    expect(evaluateExpression({ $convert: { input: '$x', to: 'int' } }, {})).toBeNull();
    expect(evaluateExpression({ $convert: { input: 'abc', to: 'int', onError: -1 } })).toBe(-1);
    expect(evaluateExpression({ $convert: { input: 5, to: 'objectId', onError: 'no' } })).toBe('no');
    expect(evaluateExpression({ $convert: { input: 'nope', to: 'date', onError: null } })).toBeNull();
  });

  test('$convert without onError throws on failures', () => {
    expect(() => evaluateExpression({ $convert: { input: 'abc', to: 'int' } })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $convert: { input: 2147483648, to: 'int' } })).toThrow(/cannot convert .* to int/);
    expect(() => evaluateExpression({ $convert: { input: '9007199254740993', to: 'long' } })).toThrow(/cannot convert .* to long/);
    expect(() => evaluateExpression({ $convert: { input: true, to: 'date' } })).toThrow(/cannot convert .* to date/);
    expect(() => evaluateExpression({ $convert: { input: [], to: 'string' } })).toThrow(/conversion to string from: array/);
    expect(() => evaluateExpression({ $convert: { input: 'not-a-date', to: 'date' } })).toThrow(/cannot convert .* to date/);
    // ISO-prefixed strings pass the pre-check but must still be real calendar dates.
    expect(() => evaluateExpression({ $convert: { input: '2017-02-30T00:00:00Z', to: 'date' } })).toThrow(/cannot convert .* to date/);
    expect(() => evaluateExpression({ $convert: { input: 5, to: 'regex' } })).toThrow(/unsupported conversion to: regex/);
    expect(() => evaluateExpression({ $convert: { input: 5, to: 5 } })).toThrow(/unsupported conversion to: 5/);
    expect(() => evaluateExpression({ $convert: { input: 5, to: {} } })).toThrow(/unsupported conversion to/);
    expect(() => evaluateExpression({ $convert: { input: 5 } })).toThrow(/requires an input and to field/);
    expect(() => evaluateExpression({ $convert: { to: 'int' } })).toThrow(/requires an input and to field/);
  });

  test('$cond array/object false branches, $ifNull non-null and $switch default branch', () => {
    expect(evaluateExpression({ $cond: [false, 'yes', 'no'] })).toBe('no');
    expect(evaluateExpression({ $cond: { if: { $eq: [1, 2] }, then: 't', else: 'f' } })).toBe('f');
    expect(evaluateExpression({ $ifNull: [1, 'fallback'] })).toBe(1);
    expect(evaluateExpression({ $switch: { branches: [{ case: { $eq: [1, 2] }, then: 'ok' }], default: 'no' } })).toBe(
      'no',
    );
  });

  test('indexOf two-arg, filter/map non-array input throws and switch invalid forms', () => {
    expect(evaluateExpression({ $indexOfCP: ['hello', 'l'] })).toBe(2);
    expect(() => evaluateExpression({ $filter: { input: 'x', cond: { $eq: ['$$this', 1] } } })).toThrow(
      /\$filter requires an array input/,
    );
    expect(() => evaluateExpression({ $map: { input: 'x', in: { $add: ['$$this', 1] } } })).toThrow(
      /\$map requires an array input/,
    );
    expect(() => evaluateExpression({ $switch: {} })).toThrow(/could not find a matching branch/);
  });

  test('object-form $cond and $switch resolve field-reference operands', () => {
    const doc = { enabled: true, value: 'yes', fallback: 'no', tier: 'gold', goldLabel: 'premium' };
    expect(evaluateExpression({ $cond: { if: '$enabled', then: '$value', else: '$fallback' } }, doc)).toBe('yes');
    expect(evaluateExpression({ $switch: { branches: [{ case: { $eq: ['$tier', 'gold'] }, then: '$goldLabel' }], default: '$fallback' } }, doc)).toBe('premium');
    const disabled = { ...doc, enabled: false };
    expect(evaluateExpression({ $cond: { if: '$enabled', then: '$value', else: '$fallback' } }, disabled)).toBe('no');
  });

  test('evaluateExpression top-level array maps each item', () => {
    expect(evaluateExpression([null, { $add: [1, 2] }, { $eq: [1, 1] }])).toEqual([null, 3, true]);
  });

  test('evaluateExpression returns primitive non-null operands unchanged', () => {
    expect(evaluateExpression('literal')).toBe('literal');
    expect(evaluateExpression(42)).toBe(42);
    expect(evaluateExpression(true)).toBe(true);
  });

  test('$expr $eq/$ne use deep equality for arrays and objects', () => {
    const doc = { tags: ['a', 'b'], addr: { city: 'NY', zip: 10001 } };
    // deep equality with array literal
    expect(evaluateExpression({ $eq: [['a', 'b'], '$tags'] }, doc)).toBe(true);
    expect(evaluateExpression({ $ne: [['a', 'b'], '$tags'] }, doc)).toBe(false);
    // deep equality with object literal
    expect(evaluateExpression({ $eq: [{ city: 'NY', zip: 10001 }, '$addr'] }, doc)).toBe(true);
    expect(evaluateExpression({ $ne: [{ city: 'NY', zip: 10001 }, '$addr'] }, doc)).toBe(false);
    // mismatched deep equality
    expect(evaluateExpression({ $eq: [['a', 'c'], '$tags'] }, doc)).toBe(false);
    expect(evaluateExpression({ $ne: [['a', 'c'], '$tags'] }, doc)).toBe(true);
  });

  test('$toInt and $toDouble reject unsupported object values', () => {
    expect(() => evaluateExpression({ $toInt: { value: 12 } })).toThrow(
      '[expressions] cannot convert value to int',
    );
    expect(() => evaluateExpression({ $toDouble: { value: 12 } })).toThrow(
      '[expressions] cannot convert value to double',
    );
  });

  test('missing field compares as null', () => {
    expect(evaluateExpression({ $eq: ['$missing', null] }, {})).toBe(true);
    expect(evaluateExpression({ $ne: ['$missing', null] }, {})).toBe(false);
    expect(evaluateExpression({ $eq: ['$present', null] }, { present: null })).toBe(true);
    expect(evaluateExpression({ $eq: ['$present', null] }, { present: 1 })).toBe(false);
  });

  test('$eq treats NaN as equal to itself', () => {
    expect(evaluateExpression({ $eq: [NaN, NaN] })).toBe(true);
    expect(evaluateExpression({ $ne: [NaN, NaN] })).toBe(false);
    expect(evaluateExpression({ $eq: [NaN, 1] })).toBe(false);
  });

  test('$concat returns null when any part is null or missing', () => {
    expect(evaluateExpression({ $concat: ['a', null, 'c'] })).toBeNull();
    expect(evaluateExpression({ $concat: ['$missing', 'c'] }, {})).toBeNull();
    expect(evaluateExpression({ $concat: ['a', 'b'] })).toBe('ab');
  });

  test('$ifNull returns the first non-null of any number of operands', () => {
    expect(evaluateExpression({ $ifNull: [null, null, 'third', 'fourth'] })).toBe('third');
    expect(evaluateExpression({ $ifNull: [null, null] })).toBeNull();
    expect(evaluateExpression({ $ifNull: ['first', 'second'] })).toBe('first');
  });

  test('multi-key expression objects throw', () => {
    expect(() => evaluateExpression({ $eq: [1, 1], $add: [1, 2] })).toThrow(/must be the only key/);
  });

  test('$substrCP slices by code points', () => {
    expect(evaluateExpression({ $substrCP: ['hello', 1, 3] })).toBe('ell');
    expect(evaluateExpression({ $substrCP: ['🙂🙂🙂', 0, 2] })).toBe('🙂🙂');
    // Nullish input yields the empty string; negative bounds throw, like MongoDB.
    expect(evaluateExpression({ $substrCP: [null, 0, 2] })).toBe('');
    expect(() => evaluateExpression({ $substrCP: ['abcde', 1, -3] })).toThrow(/non-negative integer length/);
    expect(() => evaluateExpression({ $substrCP: ['hello', 'x', 'y'] })).toThrow(/non-negative integer start/);
  });

  test('$filter honors the limit option', () => {
    const spec = { $filter: { input: [1, 2, 3, 4, 5], cond: { $gt: ['$$this', 1] }, limit: 2 } };
    expect(evaluateExpression(spec)).toEqual([2, 3]);
    expect(evaluateExpression({ $filter: { input: [1, 2, 3], cond: { $gt: ['$$this', 1] } } })).toEqual([2, 3]);
  });

  test('$filter limit validation follows MongoDB', () => {
    // A null limit means "no limit", like MongoDB.
    expect(evaluateExpression({ $filter: { input: [1, 2, 3, 4], cond: { $gt: ['$$this', 1] }, limit: null } })).toEqual([2, 3, 4]);
    expect(() => evaluateExpression({ $filter: { input: [1, 2, 3], cond: true, limit: 0 } })).toThrow(/limit must resolve to a positive integer/);
    expect(() => evaluateExpression({ $filter: { input: [1, 2, 3], cond: true, limit: -1 } })).toThrow(/limit must resolve to a positive integer/);
    expect(() => evaluateExpression({ $filter: { input: [1, 2, 3], cond: true, limit: 1.5 } })).toThrow(/limit must resolve to a positive integer/);
    expect(() => evaluateExpression({ $filter: { input: [1, 2, 3], cond: true, limit: 'two' } })).toThrow(/limit must resolve to a positive integer/);
  });

  test('$filter, $map and $reduce follow MongoDB null semantics', () => {
    // A nullish input yields null (not an error), like MongoDB.
    expect(evaluateExpression({ $filter: { input: '$missing', cond: true } })).toBeNull();
    expect(evaluateExpression({ $filter: { input: null, cond: true } })).toBeNull();
    expect(evaluateExpression({ $map: { input: '$missing', in: '$$this' } })).toBeNull();
    expect(evaluateExpression({ $map: { input: null, in: '$$this' } })).toBeNull();
    expect(evaluateExpression({ $reduce: { input: null, initialValue: 0, in: '$$value' } })).toBeNull();
    // Non-array, non-null input still throws.
    expect(() => evaluateExpression({ $map: { input: 'x', in: '$$this' } })).toThrow(/requires an array input/);
    // A missing initialValue throws instead of silently reducing from null.
    expect(() => evaluateExpression({ $reduce: { input: [1, 2], in: '$$value' } })).toThrow(/requires an initialValue/);
    // A nullish initialValue is legal (it only cannot be absent).
    expect(
      evaluateExpression({ $reduce: { input: [1, 2], initialValue: null, in: { $ifNull: ['$$value', 'was-null'] } } }),
    ).toBe('was-null');
  });

  test('$mod and $abs', () => {
    expect(evaluateExpression({ $mod: [7, 3] })).toBe(1);
    expect(() => evaluateExpression({ $mod: [7, 0] })).toThrow(/can't \$mod by zero/);
    expect(evaluateExpression({ $abs: -5 })).toBe(5);
    expect(evaluateExpression({ $abs: null })).toBeNull();
    expect(() => evaluateExpression({ $abs: 'x' })).toThrow(/\$abs requires a numeric argument/);
  });

  test('$floor, $ceil, $exp, $sqrt and $ln', () => {
    expect(evaluateExpression({ $floor: 1.5 })).toBe(1);
    expect(evaluateExpression({ $floor: [1.5] })).toBe(1);
    expect(evaluateExpression({ $floor: -1.5 })).toBe(-2);
    expect(evaluateExpression({ $ceil: -1.5 })).toBe(-1);
    expect(evaluateExpression({ $floor: null })).toBeNull();
    expect(evaluateExpression({ $ceil: '$missing' }, {})).toBeNull();
    expect(evaluateExpression({ $exp: 0 })).toBe(1);
    expect(evaluateExpression({ $exp: null })).toBeNull();
    expect(evaluateExpression({ $sqrt: 4 })).toBe(2);
    expect(evaluateExpression({ $sqrt: NaN })).toBeNaN();
    expect(evaluateExpression({ $sqrt: '$missing' }, {})).toBeNull();
    expect(evaluateExpression({ $ln: Math.E })).toBeCloseTo(1);
    expect(evaluateExpression({ $ln: null })).toBeNull();
    expect(() => evaluateExpression({ $floor: 'x' })).toThrow(/\$floor only supports numeric types, not string/);
    expect(() => evaluateExpression({ $floor: [1, 2] })).toThrow(/\$floor requires exactly 1 operand/);
    expect(() => evaluateExpression({ $ceil: [1, 2] })).toThrow(/\$ceil requires exactly 1 operand/);
    expect(() => evaluateExpression({ $sqrt: -1 })).toThrow(/\$sqrt's argument must be greater than or equal to 0, but is -1/);
    expect(() => evaluateExpression({ $ln: 0 })).toThrow(/\$ln's argument must be a positive number, but is 0/);
  });

  test('$log10 returns log base 10 and rejects negative input', () => {
    expect(evaluateExpression({ $log10: 1 })).toBe(0);
    expect(evaluateExpression({ $log10: 10 })).toBe(1);
    expect(evaluateExpression({ $log10: 1000 })).toBe(3);
    expect(evaluateExpression({ $log10: 0 })).toBe(-Infinity);
    expect(evaluateExpression({ $log10: NaN })).toBeNaN();
    expect(evaluateExpression({ $log10: null })).toBeNull();
    expect(evaluateExpression({ $log10: '$missing' }, {})).toBeNull();
    expect(() => evaluateExpression({ $log10: -1 })).toThrow(/\$log10's argument must be a non-negative number, but is -1/);
    expect(() => evaluateExpression({ $log10: 'a' })).toThrow(/\$log10 only supports numeric types/);
  });

  test('$rand returns a value in [0, 1) and takes no arguments', () => {
    const value = evaluateExpression({ $rand: {} });
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
    expect(evaluateExpression({ $rand: {} })).not.toBe(value);
    expect(() => evaluateExpression({ $rand: 5 })).toThrow(/\$rand does not accept arguments/);
    expect(() => evaluateExpression({ $rand: 'x' })).toThrow(/\$rand does not accept arguments/);
  });

  test('$bitAnd, $bitOr and $bitXor reduce integer operands', () => {
    expect(evaluateExpression({ $bitAnd: [2, 3] })).toBe(2);
    expect(evaluateExpression({ $bitAnd: [3, 5] })).toBe(1);
    expect(evaluateExpression({ $bitAnd: [0, 127] })).toBe(0);
    expect(evaluateExpression({ $bitAnd: [] })).toBe(-1);
    expect(evaluateExpression({ $bitOr: [3, 5] })).toBe(7);
    expect(evaluateExpression({ $bitOr: [0, 127] })).toBe(127);
    expect(evaluateExpression({ $bitOr: [] })).toBe(0);
    expect(evaluateExpression({ $bitXor: [2, 3] })).toBe(1);
    expect(evaluateExpression({ $bitXor: [3, 5] })).toBe(6);
    expect(evaluateExpression({ $bitXor: [] })).toBe(0);
    // A field resolving to an array works as a single operand.
    expect(evaluateExpression({ $bitAnd: '$a' }, { a: [2, 3] })).toBe(2);
    expect(evaluateExpression({ $bitAnd: [2, null] })).toBeNull();
    expect(evaluateExpression({ $bitOr: ['$missing', 5] }, {})).toBeNull();
    expect(() => evaluateExpression({ $bitAnd: ['a'] })).toThrow(/\$bitAnd only supports integer values, not string/);
    expect(() => evaluateExpression({ $bitAnd: [2.5] })).toThrow(/\$bitAnd only supports integer values, not number/);
    expect(() => evaluateExpression({ $bitOr: [1, 'a'] })).toThrow(/\$bitOr only supports integer values, not string/);
    expect(() => evaluateExpression({ $bitXor: [1.5] })).toThrow(/\$bitXor only supports integer values, not number/);
    expect(() => evaluateExpression({ $bitAnd: 5 })).toThrow(/\$bitAnd requires an array of integers/);
    expect(() => evaluateExpression({ $bitAnd: null })).toThrow(/\$bitAnd requires an array of integers/);
  });

  test('$bitNot negates a single integer', () => {
    expect(evaluateExpression({ $bitNot: 0 })).toBe(-1);
    expect(evaluateExpression({ $bitNot: 2 })).toBe(-3);
    expect(evaluateExpression({ $bitNot: 3 })).toBe(-4);
    expect(evaluateExpression({ $bitNot: [3] })).toBe(-4);
    expect(evaluateExpression({ $bitNot: '$x' }, {})).toBeNull();
    expect(() => evaluateExpression({ $bitNot: 'a' })).toThrow(/\$bitNot requires an integer value/);
    expect(() => evaluateExpression({ $bitNot: 1.5 })).toThrow(/\$bitNot requires an integer value/);
    expect(() => evaluateExpression({ $bitNot: [1, 2] })).toThrow(/\$bitNot requires exactly 1 operand/);
  });

  test('$pow follows the MongoDB numeric rules', () => {
    expect(evaluateExpression({ $pow: [5, 0] })).toBe(1);
    expect(evaluateExpression({ $pow: [5, 2] })).toBe(25);
    expect(evaluateExpression({ $pow: [5, -2] })).toBe(0.04);
    expect(evaluateExpression({ $pow: [-5, 0.5] })).toBeNaN();
    expect(evaluateExpression({ $pow: [NaN, 0] })).toBeNaN();
    expect(evaluateExpression({ $pow: [null, 2] })).toBeNull();
    expect(evaluateExpression({ $pow: ['$missing', 2] }, {})).toBeNull();
    expect(() => evaluateExpression({ $pow: [0, -1] })).toThrow(/\$pow cannot raise 0 to a negative exponent/);
    expect(() => evaluateExpression({ $pow: ['x', 2] })).toThrow(/\$pow only supports numeric types, not string/);
    expect(() => evaluateExpression({ $pow: [1] })).toThrow(/\$pow requires an array of exactly 2 operands/);
  });

  test('$log requires positive numbers and returns the logarithm in the given base', () => {
    expect(evaluateExpression({ $log: [8, 2] })).toBe(3);
    expect(evaluateExpression({ $log: [NaN, 2] })).toBeNaN();
    expect(evaluateExpression({ $log: [null, 2] })).toBeNull();
    expect(evaluateExpression({ $log: ['$missing', 2] }, {})).toBeNull();
    expect(() => evaluateExpression({ $log: [0, 2] })).toThrow(/\$log's argument must be a positive number, but is 0/);
    expect(() => evaluateExpression({ $log: [8, 0] })).toThrow(/\$log's base must be a positive number, but is 0/);
    expect(() => evaluateExpression({ $log: ['x', 2] })).toThrow(/\$log only supports numeric types, not string/);
    expect(() => evaluateExpression({ $log: [8] })).toThrow(/\$log requires an array of exactly 2 operands/);
  });

  test('$round rounds half to even and supports negative places', () => {
    expect(evaluateExpression({ $round: [10.5] })).toBe(10);
    expect(evaluateExpression({ $round: [11.5] })).toBe(12);
    expect(evaluateExpression({ $round: [12.5] })).toBe(12);
    expect(evaluateExpression({ $round: [13.5] })).toBe(14);
    expect(evaluateExpression({ $round: [1234.5678, 2] })).toBe(1234.57);
    expect(evaluateExpression({ $round: [1234.5678, -2] })).toBe(1200);
    expect(evaluateExpression({ $round: [1234.5678, -4] })).toBe(0);
    expect(evaluateExpression({ $round: [19.25, 1] })).toBe(19.2);
    expect(evaluateExpression({ $round: [-45.39, -1] })).toBe(-50);
    expect(evaluateExpression({ $round: [1.6] })).toBe(2);
    expect(evaluateExpression({ $round: [1.4] })).toBe(1);
    expect(evaluateExpression({ $round: [NaN, 1] })).toBeNaN();
    expect(evaluateExpression({ $round: [Infinity, 1] })).toBe(Infinity);
    expect(evaluateExpression({ $round: [null, 1] })).toBeNull();
    expect(evaluateExpression({ $round: 1.5 })).toBe(2);
    expect(() => evaluateExpression({ $round: ['x'] })).toThrow(/\$round only supports numeric types, not string/);
    expect(() => evaluateExpression({ $round: [1.5, 1.5] })).toThrow(/\$round's second argument must resolve to an integer between -20 and 100/);
    expect(() => evaluateExpression({ $round: [1.5, 150] })).toThrow(/between -20 and 100/);
    expect(() => evaluateExpression({ $round: [] })).toThrow(/\$round requires 1 or 2 operands/);
    expect(() => evaluateExpression({ $round: [1, 2, 3] })).toThrow(/\$round requires 1 or 2 operands/);
  });

  test('$trunc truncates toward zero and supports negative places', () => {
    expect(evaluateExpression({ $trunc: 1.9 })).toBe(1);
    expect(evaluateExpression({ $trunc: -1.9 })).toBe(-1);
    expect(evaluateExpression({ $trunc: [1234.5678, 2] })).toBe(1234.56);
    expect(evaluateExpression({ $trunc: [-45.39, 1] })).toBe(-45.3);
    expect(evaluateExpression({ $trunc: [1234.5678, -2] })).toBe(1200);
    expect(evaluateExpression({ $trunc: [NaN, 1] })).toBeNaN();
    expect(evaluateExpression({ $trunc: [null, 1] })).toBeNull();
    expect(() => evaluateExpression({ $trunc: ['x'] })).toThrow(/\$trunc only supports numeric types, not string/);
    expect(() => evaluateExpression({ $trunc: [1.5, 'x'] })).toThrow(/\$trunc's second argument must resolve to an integer between -20 and 100/);
  });

  test('$setUnion returns unique elements from all input arrays', () => {
    expect(evaluateExpression({ $setUnion: [['a', 'c'], ['a', 'b']] })).toEqual(['a', 'c', 'b']);
    expect(evaluateExpression({ $setUnion: [['a', 'b', 'a'], ['b', 'a']] })).toEqual(['a', 'b']);
    expect(evaluateExpression({ $setUnion: [['a', 'b'], [['a', 'b']]] })).toEqual(['a', 'b', ['a', 'b']]);
    expect(evaluateExpression({ $setUnion: [[], ['a', 'b']] })).toEqual(['a', 'b']);
    expect(evaluateExpression({ $setUnion: [[1], [2], [3, 1]] })).toEqual([1, 2, 3]);
    expect(evaluateExpression({ $setUnion: [['a'], null] })).toBeNull();
    expect(evaluateExpression({ $setUnion: ['$missing', [1]] })).toBeNull();
    expect(() => evaluateExpression({ $setUnion: [[1], 2] })).toThrow(/all operands of \$setUnion must be arrays. One argument is of type: number/);
    expect(() => evaluateExpression({ $setUnion: [[1]] })).toThrow(/\$setUnion requires at least 2 operands/);
    expect(() => evaluateExpression({ $setUnion: '$tags' })).toThrow(/\$setUnion requires an array of operands/);
  });

  test('$setIntersection returns elements present in every input array', () => {
    expect(evaluateExpression({ $setIntersection: [['a', 'c'], ['a', 'b', 'c']] })).toEqual(['a', 'c']);
    expect(evaluateExpression({ $setIntersection: [['a', 'a'], ['a', 'b']] })).toEqual(['a']);
    expect(evaluateExpression({ $setIntersection: [['a', 'b'], [['a', 'b']]] })).toEqual([]);
    expect(evaluateExpression({ $setIntersection: [[], ['a', 'b']] })).toEqual([]);
    expect(evaluateExpression({ $setIntersection: [] })).toEqual([]);
    expect(evaluateExpression({ $setIntersection: [['a', 'a']] })).toEqual(['a']);
    expect(evaluateExpression({ $setIntersection: [['a'], null] })).toBeNull();
    expect(evaluateExpression({ $setIntersection: [null] })).toBeNull();
    expect(() => evaluateExpression({ $setIntersection: [1, 2] })).toThrow(/all operands of \$setIntersection must be arrays. One argument is of type: number/);
  });

  test('$setDifference returns elements of the first array not in the second', () => {
    expect(evaluateExpression({ $setDifference: [['a', 'b', 'a'], ['b']] })).toEqual(['a']);
    expect(evaluateExpression({ $setDifference: [['a', 'b'], ['a', 'b', 'c']] })).toEqual([]);
    expect(evaluateExpression({ $setDifference: [[null], []] })).toEqual([null]);
    expect(evaluateExpression({ $setDifference: [null, null] })).toBeNull();
    expect(() => evaluateExpression({ $setDifference: [[1]] })).toThrow(/\$setDifference requires exactly 2 operands/);
    expect(() => evaluateExpression({ $setDifference: [[1], [2], [3]] })).toThrow(/\$setDifference requires exactly 2 operands/);
    expect(() => evaluateExpression({ $setDifference: [[1], 2] })).toThrow(/all operands of \$setDifference must be arrays/);
  });

  test('$setEquals compares distinct elements, ignoring order and duplicates', () => {
    expect(evaluateExpression({ $setEquals: [['a', 'b', 'a'], ['b', 'a']] })).toBe(true);
    expect(evaluateExpression({ $setEquals: [['a', 'b', 'a'], ['b']] })).toBe(false);
    expect(evaluateExpression({ $setEquals: [[1, 2], [2, 1], [2]] })).toBe(false);
    expect(evaluateExpression({ $setEquals: [[1, 2], [2, 2, 1], [1, 1, 2]] })).toBe(true);
    expect(evaluateExpression({ $setEquals: [[], []] })).toBe(true);
    expect(evaluateExpression({ $setEquals: ['$missing', [1]] })).toBeNull();
    expect(() => evaluateExpression({ $setEquals: [[1]] })).toThrow(/\$setEquals requires at least 2 operands/);
    expect(() => evaluateExpression({ $setEquals: [1, 2] })).toThrow(/all operands of \$setEquals must be arrays/);
  });

  test('$setIsSubset checks membership without null propagation', () => {
    expect(evaluateExpression({ $setIsSubset: [['a', 'c'], ['a', 'b', 'c']] })).toBe(true);
    expect(evaluateExpression({ $setIsSubset: [['a', 'c'], ['a', 'b']] })).toBe(false);
    expect(evaluateExpression({ $setIsSubset: [['a', 'b', 'a'], ['b', 'a']] })).toBe(true);
    expect(evaluateExpression({ $setIsSubset: [['a', 'b'], [['a', 'b']]] })).toBe(false);
    expect(evaluateExpression({ $setIsSubset: [[], ['a', 'b']] })).toBe(true);
    expect(() => evaluateExpression({ $setIsSubset: [null, []] })).toThrow(/both operands of \$setIsSubset must be arrays. First argument is of type: null/);
    expect(() => evaluateExpression({ $setIsSubset: [[], null] })).toThrow(/both operands of \$setIsSubset must be arrays. Second argument is of type: null/);
    expect(() => evaluateExpression({ $setIsSubset: ['$missing', []] })).toThrow(/First argument is of type: null/);
    expect(() => evaluateExpression({ $setIsSubset: [[], '$missing'] })).toThrow(/Second argument is of type: null/);
    expect(() => evaluateExpression({ $setIsSubset: [1, 2] })).toThrow(/First argument is of type: number/);
    expect(evaluateExpression({ $setIsSubset: [[1], [2]] })).toBe(false);
    expect(() => evaluateExpression({ $setIsSubset: [[1]] })).toThrow(/\$setIsSubset requires exactly 2 operands/);
  });

  test('$anyElementTrue and $allElementsTrue use MongoDB truthiness', () => {
    expect(evaluateExpression({ $anyElementTrue: [[true, false]] })).toBe(true);
    expect(evaluateExpression({ $anyElementTrue: [[[false]]] })).toBe(true);
    expect(evaluateExpression({ $anyElementTrue: [[null, false, 0]] })).toBe(false);
    expect(evaluateExpression({ $anyElementTrue: [[]] })).toBe(false);
    expect(evaluateExpression({ $anyElementTrue: '$tags' }, { tags: [0] })).toBe(false);
    expect(evaluateExpression({ $allElementsTrue: [[true, 1, 'someString']] })).toBe(true);
    expect(evaluateExpression({ $allElementsTrue: [[[false]]] })).toBe(true);
    expect(evaluateExpression({ $allElementsTrue: [[null, false, 0]] })).toBe(false);
    expect(evaluateExpression({ $allElementsTrue: [[]] })).toBe(true);
    expect(evaluateExpression({ $allElementsTrue: [[0]] })).toBe(false);
    expect(evaluateExpression({ $allElementsTrue: [[undefined]] })).toBe(false);
    expect(evaluateExpression({ $allElementsTrue: '$tags' }, { tags: [1, true] })).toBe(true);
    expect(() => evaluateExpression({ $anyElementTrue: [null] })).toThrow(/\$anyElementTrue's argument must be an array, but is null/);
    expect(() => evaluateExpression({ $anyElementTrue: ['$missing'] })).toThrow(/\$anyElementTrue's argument must be an array, but is null/);
    expect(() => evaluateExpression({ $anyElementTrue: ['x'] })).toThrow(/\$anyElementTrue's argument must be an array, but is string/);
    expect(() => evaluateExpression({ $anyElementTrue: [[1], 2] })).toThrow(/\$anyElementTrue requires exactly 1 operand/);
    expect(() => evaluateExpression({ $allElementsTrue: [null] })).toThrow(/\$allElementsTrue's argument must be an array, but is null/);
    expect(() => evaluateExpression({ $allElementsTrue: [[1], 2] })).toThrow(/\$allElementsTrue requires exactly 1 operand/);
  });

  test('$add and $subtract date arithmetic', () => {
    const d = new Date('2020-01-01T00:00:00Z');
    expect(evaluateExpression({ $add: [d, 86400000] })).toEqual(new Date('2020-01-02T00:00:00Z'));
    expect(evaluateExpression({ $subtract: [new Date('2020-01-02T00:00:00Z'), d] })).toBe(86400000);
    expect(evaluateExpression({ $subtract: [new Date('2020-01-02T00:00:00Z'), 86400000] })).toEqual(d);
    expect(() => evaluateExpression({ $add: [d, 'x'] })).toThrow(/only supports numeric or date types, not string/);
    expect(() => evaluateExpression({ $add: [d, d] })).toThrow(/only one date allowed/);
    expect(() => evaluateExpression({ $subtract: [1, d] })).toThrow(/can't subtract a date from a number/);
    expect(() => evaluateExpression({ $subtract: ['x', d] })).toThrow(/can't \$subtract date from string/);
  });

  test('arithmetic propagates null operands and rejects non-numeric types', () => {
    expect(evaluateExpression({ $add: [null, 1] })).toBeNull();
    expect(evaluateExpression({ $add: ['$missing', 1] }, {})).toBeNull();
    expect(evaluateExpression({ $subtract: [null, 1] })).toBeNull();
    expect(evaluateExpression({ $multiply: [2, null] })).toBeNull();
    expect(evaluateExpression({ $divide: [null, 2] })).toBeNull();
    expect(evaluateExpression({ $mod: [7, null] })).toBeNull();
    expect(() => evaluateExpression({ $add: ['x', 1] })).toThrow(/\$add only supports numeric or date types, not string/);
    expect(() => evaluateExpression({ $subtract: ['x', 1] })).toThrow(/can't \$subtract number from string/);
    expect(() => evaluateExpression({ $multiply: ['x', 1] })).toThrow(/\$multiply only supports numeric types, not string/);
    expect(() => evaluateExpression({ $divide: [1, 'x'] })).toThrow(/\$divide only supports numeric types/);
    expect(() => evaluateExpression({ $mod: [7, '3'] })).toThrow(/\$mod only supports numeric types/);
  });

  test('comparisons use MongoDB BSON type ordering across types', () => {
    expect(evaluateExpression({ $lt: [10, 'abc'] })).toBe(true);
    expect(evaluateExpression({ $lt: ['abc', 10] })).toBe(false);
    expect(evaluateExpression({ $gt: ['abc', 10] })).toBe(true);
    expect(evaluateExpression({ $lte: [{ x: 1 }, [1]] })).toBe(true);
    expect(evaluateExpression({ $gt: [true, [1]] })).toBe(true);
    expect(evaluateExpression({ $gte: [new Date(0), false] })).toBe(true);
    expect(evaluateExpression({ $lt: [null, 0] })).toBe(true);
    expect(evaluateExpression({ $lt: [NaN, 0] })).toBe(true);
    expect(evaluateExpression({ $lt: ['$missing', 0] }, {})).toBe(true);
    expect(evaluateExpression({ $eq: [{ a: 1 }, { a: 1 }] })).toBe(true);
  });

  test('$in matches by BSON equality', () => {
    expect(evaluateExpression({ $in: [NaN, [1, NaN]] })).toBe(true);
    expect(evaluateExpression({ $in: [[1, 2], [[1, 2], 3]] })).toBe(true);
    expect(evaluateExpression({ $in: [{ a: 1 }, [{ a: 1 }, 2]] })).toBe(true);
    expect(evaluateExpression({ $in: [{ a: 1 }, [{ a: 2 }]] })).toBe(false);
    expect(evaluateExpression({ $in: [1, ['x', 'y']] })).toBe(false);
  });

  test('date operators require a date or numeric argument', () => {
    expect(() => evaluateExpression({ $month: [1, 2] })).toThrow(/\$month requires a date or numeric/);
    expect(() => evaluateExpression({ $month: NaN })).toThrow(/requires a valid date/);
    expect(evaluateExpression({ $year: 1577836800000 })).toBe(2020);
    expect(evaluateExpression({ $dayOfMonth: null })).toBeNull();
  });

  test('$toBool, $toLong and $type', () => {
    expect(evaluateExpression({ $toBool: 'false' })).toBe(true);
    expect(evaluateExpression({ $toBool: 0 })).toBe(false);
    expect(evaluateExpression({ $toBool: false })).toBe(false);
    expect(evaluateExpression({ $toBool: null })).toBe(null);
    expect(evaluateExpression({ $toLong: '1234567890123' })).toBe(1234567890123);
    expect(evaluateExpression({ $toLong: 5.9 })).toBe(5);
    expect(() => evaluateExpression({ $toLong: '9007199254740992' })).toThrow(/to long/);
    expect(() => evaluateExpression({ $toLong: '99999999999999999999' })).toThrow(/to long/);
    expect(evaluateExpression({ $type: 'abc' })).toBe('string');
    expect(evaluateExpression({ $type: 1 })).toBe('double');
    expect(evaluateExpression({ $type: null })).toBe('null');
    expect(evaluateExpression({ $type: undefined })).toBe('missing');
    expect(evaluateExpression({ $type: '$re' }, { re: /a/ })).toBe('regex');
    expect(() => evaluateExpression({ $type: () => {} })).toThrow(/does not support type/);
  });

  test('$trim, $ltrim and $rtrim', () => {
    expect(evaluateExpression({ $trim: { input: '  ab  ' } })).toBe('ab');
    expect(evaluateExpression({ $trim: { input: 'xxabxx', chars: 'x' } })).toBe('ab');
    expect(evaluateExpression({ $ltrim: { input: '  ab' } })).toBe('ab');
    expect(evaluateExpression({ $rtrim: { input: 'ab  ' } })).toBe('ab');
    expect(evaluateExpression({ $trim: { input: null } })).toBeNull();
    expect(() => evaluateExpression({ $trim: { input: 5 } })).toThrow(/\$trim requires a string input/);
    expect(() => evaluateExpression({ $trim: {} })).toThrow(/requires an input field/);
  });

  test('$isArray, $first, $last, $slice and $concatArrays', () => {
    expect(evaluateExpression({ $isArray: 'x' })).toBe(false);
    expect(evaluateExpression({ $isArray: [[1]] })).toBe(true);
    expect(evaluateExpression({ $first: [1, 2] })).toBe(1);
    expect(evaluateExpression({ $last: [1, 2] })).toBe(2);
    expect(evaluateExpression({ $first: [] })).toBeNull();
    expect(evaluateExpression({ $last: [] })).toBeNull();
    expect(evaluateExpression({ $first: null })).toBeNull();
    expect(() => evaluateExpression({ $first: 'x' })).toThrow(/\$first requires an array argument/);
    expect(evaluateExpression({ $slice: [[1, 2, 3, 4], 1, 2] })).toEqual([2, 3]);
    expect(evaluateExpression({ $slice: [[1, 2, 3], -2] })).toEqual([2, 3]);
    expect(evaluateExpression({ $slice: [null, 2] })).toEqual([]);
    expect(() => evaluateExpression({ $slice: [[1]] })).toThrow(/2 or 3 operands/);
    expect(() => evaluateExpression({ $slice: [[1], 1, 0] })).toThrow(/positive third argument/);
    expect(() => evaluateExpression({ $slice: [[1], NaN] })).toThrow(/non-zero second argument/);
    expect(() => evaluateExpression({ $slice: [[1], 0] })).toThrow(/non-zero second argument/);
    expect(() => evaluateExpression({ $slice: ['x', 1] })).toThrow(/\$slice requires an array argument/);
    expect(evaluateExpression({ $slice: [[1, 2, 3], 2] })).toEqual([1, 2]);
    expect(evaluateExpression({ $concatArrays: [[1], [2]] })).toEqual([1, 2]);
    expect(evaluateExpression({ $concatArrays: [[1], null] })).toBeNull();
    expect(() => evaluateExpression({ $concatArrays: [[1], 'x'] })).toThrow(/only supports array operands/);
    expect(() => evaluateExpression({ $concatArrays: 'x' })).toThrow(/\$concatArrays requires an array of operands/);
  });

  test('$range generates integer sequences', () => {
    expect(evaluateExpression({ $range: [0, 10, 2] })).toEqual([0, 2, 4, 6, 8]);
    expect(evaluateExpression({ $range: [10, 0, -2] })).toEqual([10, 8, 6, 4, 2]);
    expect(evaluateExpression({ $range: [0, 10, -2] })).toEqual([]);
    expect(evaluateExpression({ $range: [0, 5] })).toEqual([0, 1, 2, 3, 4]);
    expect(evaluateExpression({ $range: [0, '$b'] }, { b: 3 })).toEqual([0, 1, 2]);
    expect(() => evaluateExpression({ $range: [0, 10, 0] })).toThrow(/\$range requires a non-zero integer step/);
    expect(() => evaluateExpression({ $range: [0.5, 2] })).toThrow(/requires integer start and end arguments/);
    expect(() => evaluateExpression({ $range: [0, 2, 1.5] })).toThrow(/\$range requires a non-zero integer step/);
    expect(() => evaluateExpression({ $range: [0, 2, 3, 4] })).toThrow(/requires an array of 2 or 3 operands/);
    expect(() => evaluateExpression({ $range: [0] })).toThrow(/requires an array of 2 or 3 operands/);
    // An oversized range is rejected up front instead of hanging or exhausting memory.
    // A range that would exceed MongoDB's 100MB memory budget is rejected
    // (internalQueryMaxRangeBytes; 8 bytes per generated JS number).
    expect(() => evaluateExpression({ $range: [0, 101000000] })).toThrow(
      /\$range would use too much memory \(808000008 bytes\) and cannot spill to disk/,
    );
    // A direction that steps away from end yields an empty array, no matter
    // how large the numeric distance is (evaluate_math.cpp: length is 0).
    expect(evaluateExpression({ $range: [0, 101000000, -1] })).toEqual([]);
  });

  test('$zip transposes input arrays', () => {
    expect(evaluateExpression({ $zip: { inputs: [['a'], ['b'], ['c']] } })).toEqual([['a', 'b', 'c']]);
    expect(evaluateExpression({ $zip: { inputs: [['a'], ['b', 'c']] } })).toEqual([['a', 'b']]);
    expect(evaluateExpression({ $zip: { inputs: [[1], [2, 3]], useLongestLength: true } })).toEqual([[1, 2], [null, 3]]);
    expect(evaluateExpression({ $zip: { inputs: [[1], [2, 3], [4]], useLongestLength: true, defaults: ['a', 'b', 'c'] } })).toEqual([[1, 2, 4], ['a', 3, 'c']]);
    expect(evaluateExpression({ $zip: { inputs: [[1], [2, 3]], useLongestLength: true, defaults: [] } })).toEqual([[1, 2], [null, 3]]);
    expect(evaluateExpression({ $zip: { inputs: [] } })).toEqual([]);
    expect(evaluateExpression({ $zip: { inputs: [null, [1]] } })).toBeNull();
    expect(() => evaluateExpression({ $zip: { inputs: [1] } })).toThrow(/only supports array inputs/);
    expect(() => evaluateExpression({ $zip: { inputs: [[1]], defaults: ['x'] } })).toThrow(/useLongestLength: true to use defaults/);
    expect(() => evaluateExpression({ $zip: { inputs: [[1], [2]], useLongestLength: true, defaults: ['x'] } })).toThrow(/one default per input/);
    expect(() => evaluateExpression({ $zip: { inputs: [[1]], useLongestLength: 'yes' } })).toThrow(/useLongestLength to be a boolean/);
    expect(() => evaluateExpression({ $zip: ['a'] })).toThrow(/\$zip requires an object argument/);
    expect(() => evaluateExpression({ $zip: {} })).toThrow(/requires an inputs array/);
  });

  test('$sortArray sorts by value or sort specification', () => {
    const team = [
      { name: 'pat', age: 30, address: { city: 'London' } },
      { name: 'dallas', age: 36, address: { city: 'Palo Alto' } },
      { name: 'charlie', age: 42, address: { city: 'New Brunswick' } },
    ];
    expect(evaluateExpression({ $sortArray: { input: team, sortBy: { name: 1 } } }).map((d) => d.name)).toEqual([
      'charlie',
      'dallas',
      'pat',
    ]);
    expect(evaluateExpression({ $sortArray: { input: team, sortBy: { 'address.city': -1 } } }).map((d) => d.name)).toEqual([
      'dallas',
      'charlie',
      'pat',
    ]);
    expect(evaluateExpression({ $sortArray: { input: team, sortBy: { age: -1, name: 1 } } }).map((d) => d.name)).toEqual([
      'charlie',
      'dallas',
      'pat',
    ]);
    expect(evaluateExpression({ $sortArray: { input: [1, 4, 1, 6, 12, 5], sortBy: 1 } })).toEqual([1, 1, 4, 5, 6, 12]);
    expect(evaluateExpression({ $sortArray: { input: [3, 1, 2], sortBy: -1 } })).toEqual([3, 2, 1]);
    // BSON type order: strings sort after numbers.
    expect(evaluateExpression({ $sortArray: { input: [20, 4, 'x', 5], sortBy: 1 } })).toEqual([4, 5, 20, 'x']);
    expect(evaluateExpression({ $sortArray: { input: null, sortBy: 1 } })).toBeNull();
    expect(evaluateExpression({ $sortArray: { input: '$missing', sortBy: 1 } })).toBeNull();
    expect(() => evaluateExpression({ $sortArray: { input: 1, sortBy: 1 } })).toThrow(/requires an array input/);
    expect(() => evaluateExpression({ $sortArray: { input: [1] } })).toThrow(/requires input and sortBy fields/);
    expect(() => evaluateExpression({ $sortArray: { input: [1], sortBy: 'x' } })).toThrow(
      /sortBy to be 1, -1 or a sort specification/,
    );
    expect(() => evaluateExpression({ $sortArray: [1] })).toThrow(/\$sortArray requires an object argument/);
  });

  test('$maxN and $minN return the largest or smallest n values', () => {
    expect(evaluateExpression({ $maxN: { n: 2, input: ['Christian Bale', 'Heath Ledger', 'Aaron Eckhart', 'Michael Caine'] } })).toEqual([
      'Michael Caine',
      'Heath Ledger',
    ]);
    expect(evaluateExpression({ $minN: { n: 2, input: [5, 1, 3, 2] } })).toEqual([1, 2]);
    expect(evaluateExpression({ $maxN: { n: 3, input: [20, 'x', 5] } })).toEqual(['x', 20, 5]);
    expect(evaluateExpression({ $minN: { n: 3, input: [20, 'x', 5] } })).toEqual([5, 20, 'x']);
    // null values are filtered out; fewer than n elements returns all of them.
    expect(evaluateExpression({ $maxN: { n: 5, input: [2, null, 1] } })).toEqual([2, 1]);
    expect(evaluateExpression({ $maxN: { n: 2, input: [] } })).toEqual([]);
    expect(evaluateExpression({ $maxN: { n: 1, input: null } })).toBeNull();
    expect(evaluateExpression({ $minN: { n: 1, input: '$missing' } })).toBeNull();
    expect(() => evaluateExpression({ $maxN: { n: 0, input: [1] } })).toThrow(/requires n to be a positive integer/);
    expect(() => evaluateExpression({ $maxN: { n: 1.5, input: [1] } })).toThrow(/requires n to be a positive integer/);
    expect(() => evaluateExpression({ $maxN: { n: 1, input: 5 } })).toThrow(/requires an array input/);
    expect(() => evaluateExpression({ $maxN: { input: [1] } })).toThrow(/requires n and input fields/);
    expect(() => evaluateExpression({ $minN: [1] })).toThrow(/\$minN requires an object argument/);
  });

  test('$regexMatch', () => {
    expect(evaluateExpression({ $regexMatch: { input: 'abc', regex: 'b' } })).toBe(true);
    expect(evaluateExpression({ $regexMatch: { input: 'ABC', regex: 'abc', options: 'i' } })).toBe(true);
    expect(evaluateExpression({ $regexMatch: { input: 'abc', regex: /z/ } })).toBe(false);
    expect(() => evaluateExpression({ $regexMatch: { input: 5, regex: 'a' } })).toThrow(
      /\$regexMatch requires a string input/,
    );
    expect(() => evaluateExpression({ $regexMatch: 'x' })).toThrow(/\$regexMatch requires an object/);
  });

  test('$indexOfCP honors the end argument', () => {
    expect(evaluateExpression({ $indexOfCP: ['abcabc', 'b', 0, 3] })).toBe(1);
    expect(evaluateExpression({ $indexOfCP: ['abcabc', 'b', 0, 0] })).toBe(-1);
  });

  test('$replaceAll replaces every occurrence and propagates nullish arguments', () => {
    expect(evaluateExpression({ $replaceAll: { input: 'abc->defg->hij', find: '->', replacement: '.' } })).toBe('abc.defg.hij');
    expect(evaluateExpression({ $replaceAll: { input: 'blue paint with blue paintbrush', find: /\bblue paint\b/, replacement: 'red paint' } })).toBe(
      'red paint with blue paintbrush',
    );
    expect(evaluateExpression({ $replaceAll: { input: 'abc', find: '/b/', replacement: '.' } })).toBe('abc');
    expect(evaluateExpression({ $replaceAll: { input: 'a-a', find: /a/g, replacement: 'x' } })).toBe('x-x');
    expect(evaluateExpression({ $replaceAll: { input: '..', find: '.', replacement: 'abc' } })).toBe('abcabc');
    expect(evaluateExpression({ $replaceAll: { input: 'abcd', find: 'xyz', replacement: 'y' } })).toBe('abcd');
    // Empty find matches at every position, as in MongoDB.
    expect(evaluateExpression({ $replaceAll: { input: '..', find: '', replacement: 'abc' } })).toBe('abc.abc.abc');
    expect(evaluateExpression({ $replaceAll: { input: '', find: '', replacement: 'abc' } })).toBe('abc');
    expect(evaluateExpression({ $replaceAll: { input: null, find: 'a', replacement: 'b' } })).toBeNull();
    expect(evaluateExpression({ $replaceAll: { input: 'a', find: null, replacement: 'b' } })).toBeNull();
    expect(evaluateExpression({ $replaceAll: { input: 'a', find: 'a', replacement: null } })).toBeNull();
    expect(evaluateExpression({ $replaceAll: { input: '$missing', find: 'a', replacement: 'b' } })).toBeNull();
    expect(() => evaluateExpression({ $replaceAll: { input: 1, find: 'a', replacement: 'b' } })).toThrow(
      /\$replaceAll requires string arguments/,
    );
    expect(() => evaluateExpression({ $replaceAll: { input: 'a', find: 1, replacement: 'b' } })).toThrow(
      /\$replaceAll requires string arguments/,
    );
    expect(() => evaluateExpression({ $replaceAll: { input: 'a', find: 'a' } })).toThrow(
      /\$replaceAll requires input, find and replacement fields/,
    );
    expect(() => evaluateExpression({ $replaceAll: { input: 'a', find: 'a', replacement: 1 } })).toThrow(
      /\$replaceAll requires string arguments/,
    );
    expect(() => evaluateExpression({ $replaceAll: ['a', 'b', 'c'] })).toThrow(/\$replaceAll requires an object argument/);
  });

  test('$strLenBytes counts UTF-8 bytes', () => {
    expect(evaluateExpression({ $strLenBytes: 'abcde' })).toBe(5);
    expect(evaluateExpression({ $strLenBytes: 'é' })).toBe(2);
    expect(evaluateExpression({ $strLenBytes: '€' })).toBe(3);
    expect(evaluateExpression({ $strLenBytes: '🐸' })).toBe(4);
    expect(() => evaluateExpression({ $strLenBytes: 5 })).toThrow(/\$strLenBytes requires a string argument/);
    expect(() => evaluateExpression({ $strLenBytes: null })).toThrow(/\$strLenBytes requires a string argument/);
  });

  test('$indexOfBytes returns UTF-8 byte indexes', () => {
    expect(evaluateExpression({ $indexOfBytes: ['cafeteria', 'e'] })).toBe(3);
    expect(evaluateExpression({ $indexOfBytes: ['cafétéria', 'é'] })).toBe(3);
    expect(evaluateExpression({ $indexOfBytes: ['cafétéria', 'e'] })).toBe(-1);
    expect(evaluateExpression({ $indexOfBytes: ['cafétéria', 't'] })).toBe(5);
    expect(evaluateExpression({ $indexOfBytes: ['aéb', 'b'] })).toBe(3);
    expect(evaluateExpression({ $indexOfBytes: ['fóofoo', 'foo'] })).toBe(4);
    expect(evaluateExpression({ $indexOfBytes: ['foo.bar.fi', '.', 5] })).toBe(7);
    expect(evaluateExpression({ $indexOfBytes: [null, 'foo'] })).toBeNull();
    expect(evaluateExpression({ $indexOfBytes: ['$missing', 'foo'] })).toBeNull();
    expect(() => evaluateExpression({ $indexOfBytes: [1, 'a'] })).toThrow(/\$indexOfBytes requires a string argument/);
    expect(() => evaluateExpression({ $indexOfBytes: ['a', 1] })).toThrow(/\$indexOfBytes requires a string argument/);
    expect(() => evaluateExpression({ $indexOfBytes: ['a', null] })).toThrow(/\$indexOfBytes requires a string argument/);
    expect(() => evaluateExpression({ $indexOfBytes: ['a'] })).toThrow(/requires an array of 2 to 4 operands/);
    expect(() => evaluateExpression({ $indexOfBytes: ['a', 'b', 'c', 'd', 'e'] })).toThrow(/requires an array of 2 to 4 operands/);
    expect(() => evaluateExpression({ $indexOfBytes: ['a', 'b', 1.5] })).toThrow(/\$indexOfBytes requires an integer start index/);
    expect(() => evaluateExpression({ $indexOfBytes: ['a', 'b', 0, 2.5] })).toThrow(/\$indexOfBytes requires an integer end index/);
  });

  test('$indexOfBytes start and end follow the MongoDB range rules', () => {
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'll', 0, 2] })).toBe(-1);
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'll', -1] })).toBe(-1);
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'll', 12] })).toBe(-1);
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'll', 5, 2] })).toBe(-1);
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'nilla', 3] })).toBe(-1);
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'nilla', 2] })).toBe(2);
    expect(evaluateExpression({ $indexOfBytes: ['vanilla', 'a', 0, 3] })).toBe(1);
  });

  test('$regexFind returns the first match with code point index and captures', () => {
    expect(evaluateExpression({ $regexFind: { input: 'Carol', regex: /(C(ar)*)ol/ } })).toEqual({
      match: 'Carol',
      idx: 0,
      captures: ['Car', 'ar'],
    });
    expect(evaluateExpression({ $regexFind: { input: 'Colleen', regex: /(C(ar)*)ol/ } })).toEqual({
      match: 'Col',
      idx: 0,
      captures: ['C', null],
    });
    expect(evaluateExpression({ $regexFind: { input: 'Carol', regex: /xyz/ } })).toBeNull();
    expect(evaluateExpression({ $regexFind: { input: 'Single LINE', regex: 'line', options: 'i' } })).toEqual({
      match: 'LINE',
      idx: 7,
      captures: [],
    });
    expect(evaluateExpression({ $regexFind: { input: 'Single LINE', regex: /line/i } })).toEqual({
      match: 'LINE',
      idx: 7,
      captures: [],
    });
    expect(evaluateExpression({ $regexFind: { input: 'Single LINE', regex: '/line/i' } })).toEqual({
      match: 'LINE',
      idx: 7,
      captures: [],
    });
    expect(evaluateExpression({ $regexFind: { input: 'First lines\nsecond line', regex: '/^second/', options: 'm' } })).toEqual({
      match: 'second',
      idx: 12,
      captures: [],
    });
    // idx counts code points, not UTF-16 units or bytes.
    expect(evaluateExpression({ $regexFind: { input: 'métier work vocation', regex: /tier/ } }).idx).toBe(2);
    expect(evaluateExpression({ $regexFind: { input: null, regex: 'x' } })).toBeNull();
    expect(evaluateExpression({ $regexFind: { input: '$missing', regex: 'x' } })).toBeNull();
    expect(() => evaluateExpression({ $regexFind: { input: 1, regex: 'x' } })).toThrow(/\$regexFind requires a string input/);
    expect(() => evaluateExpression({ $regexFind: { input: 'a', regex: 1 } })).toThrow(
      /\$regexFind requires a string or regex pattern/,
    );
    expect(() => evaluateExpression({ $regexFind: { input: 'a', regex: /x/i, options: 'i' } })).toThrow(
      /options cannot be specified in both/,
    );
    expect(() => evaluateExpression({ $regexFind: { input: 'a', regex: '/x/i', options: 'i' } })).toThrow(
      /options cannot be specified in both/,
    );
    // A leading slash without a closing one is treated as a plain pattern.
    expect(evaluateExpression({ $regexFind: { input: '/abc/', regex: '/abc' } }).idx).toBe(0);
    expect(() => evaluateExpression({ $regexFind: ['a', 'x'] })).toThrow(/\$regexFind requires an object argument/);
    expect(() => evaluateExpression({ $regexFind: { input: 'a' } })).toThrow(
      /\$regexFind requires a string or regex pattern/,
    );
  });

  test('$regexFind clones the pattern, so g-flags stay stateless between calls', () => {
    const gre = /a/g;
    expect(evaluateExpression({ $regexFind: { input: 'banana', regex: gre } }).idx).toBe(1);
    expect(evaluateExpression({ $regexFind: { input: 'banana', regex: gre } }).idx).toBe(1);
  });

  test('$regexFindAll returns every match with null placeholders for missing captures', () => {
    expect(evaluateExpression({ $regexFindAll: { input: 'banana', regex: /an/ } })).toEqual([
      { match: 'an', idx: 1, captures: [] },
      { match: 'an', idx: 3, captures: [] },
    ]);
    expect(evaluateExpression({ $regexFindAll: { input: 'banana', regex: 'a', options: 'g' } }).map((m) => m.idx)).toEqual([
      1, 3, 5,
    ]);
    expect(evaluateExpression({ $regexFindAll: { input: 'Carol', regex: /(C(ar)*)ol/ } })).toEqual([
      { match: 'Carol', idx: 0, captures: ['Car', 'ar'] },
    ]);
    expect(evaluateExpression({ $regexFindAll: { input: 'Colleen', regex: /(C(ar)*)ol/ } })).toEqual([
      { match: 'Col', idx: 0, captures: ['C', null] },
    ]);
    // Code point index, not UTF-8 byte index.
    expect(evaluateExpression({ $regexFindAll: { input: 'métier work', regex: /tier/ } }).map((m) => m.idx)).toEqual([2]);
    expect(evaluateExpression({ $regexFindAll: { input: 'First lines\nsecond line', regex: '/^second/', options: 'm' } }).map((m) => m.match)).toEqual([
      'second',
    ]);
    expect(evaluateExpression({ $regexFindAll: { input: 'Single LINE', regex: '/line/i' } }).map((m) => m.match)).toEqual(['LINE']);
    expect(evaluateExpression({ $regexFindAll: { input: 'no match', regex: /xyz/ } })).toEqual([]);
    expect(evaluateExpression({ $regexFindAll: { input: null, regex: 'x' } })).toBeNull();
    expect(evaluateExpression({ $regexFindAll: { input: '$missing', regex: 'x' } })).toBeNull();
    expect(() => evaluateExpression({ $regexFindAll: { input: 1, regex: 'x' } })).toThrow(/\$regexFindAll requires a string input/);
    expect(() => evaluateExpression({ $regexFindAll: { input: 'a', regex: 1 } })).toThrow(
      /\$regexFindAll requires a string or regex pattern/,
    );
    expect(() => evaluateExpression({ $regexFindAll: { input: 'a', regex: /x/i, options: 'i' } })).toThrow(
      /options cannot be specified in both/,
    );
    expect(() => evaluateExpression({ $regexFindAll: ['a', 'x'] })).toThrow(/\$regexFindAll requires an object argument/);
  });

  test('$replaceOne replaces the first occurrence of a string or regex', () => {
    expect(evaluateExpression({ $replaceOne: { input: 'blue paint', find: 'blue', replacement: 'red' } })).toBe('red paint');
    expect(evaluateExpression({ $replaceOne: { input: 'blue paint', find: /blue/, replacement: 'red' } })).toBe('red paint');
    expect(evaluateExpression({ $replaceOne: { input: 'blue paint with blue paintbrush', find: /\bblue\b/, replacement: 'red' } })).toBe(
      'red paint with blue paintbrush',
    );
    expect(evaluateExpression({ $replaceOne: { input: 'abcd', find: 'xyz', replacement: 'y' } })).toBe('abcd');
    expect(evaluateExpression({ $replaceOne: { input: 'abcd', find: /xyz/, replacement: 'y' } })).toBe('abcd');
    expect(evaluateExpression({ $replaceOne: { input: 'abc', find: 'b', replacement: { $literal: '$&X' } } })).toBe('a$&Xc');
    expect(evaluateExpression({ $replaceOne: { input: null, find: 'a', replacement: 'b' } })).toBeNull();
    expect(evaluateExpression({ $replaceOne: { input: 'a', find: null, replacement: 'b' } })).toBeNull();
    expect(evaluateExpression({ $replaceOne: { input: 'a', find: 'a', replacement: null } })).toBeNull();
    expect(evaluateExpression({ $replaceOne: { input: '$missing', find: 'a', replacement: 'b' } })).toBeNull();
    expect(() => evaluateExpression({ $replaceOne: { input: 'a', find: 1, replacement: 'b' } })).toThrow(
      /\$replaceOne requires string arguments/,
    );
    expect(() => evaluateExpression({ $replaceOne: { input: 'a', find: 'a', replacement: 1 } })).toThrow(
      /\$replaceOne requires string arguments/,
    );
    expect(() => evaluateExpression({ $replaceOne: { input: 'a' } })).toThrow(
      /\$replaceOne requires input, find and replacement fields/,
    );
    expect(() => evaluateExpression({ $replaceOne: ['a', 'b', 'c'] })).toThrow(/\$replaceOne requires an object argument/);
  });

  test('$in non-array second operand and comparison operand count throw', () => {
    expect(() => evaluateExpression({ $in: [1, 'x'] })).toThrow(/array as the second argument/);
    expect(() => evaluateExpression({ $eq: [1, 1, 1] })).toThrow(/exactly 2 operands/);
    expect(evaluateExpression({ $arrayElemAt: [null, 0] })).toBeNull();
  });

  test('system variables $$ROOT, $$CURRENT, $$NOW, $$CLUSTER_TIME and $$REMOVE', () => {
    const doc = { a: 1, nested: { b: 2 } };
    expect(evaluateOperand('$$ROOT', doc)).toBe(doc);
    expect(evaluateOperand('$$CURRENT', doc)).toBe(doc);
    expect(evaluateOperand('$$ROOT.nested.b', doc)).toBe(2);
    expect(evaluateOperand('$$CURRENT.a', doc)).toBe(1);
    expect(evaluateOperand('$$NOW', doc)).toBeInstanceOf(Date);
    expect(evaluateOperand('$$CLUSTER_TIME', doc)).toBeInstanceOf(Date);
    expect(evaluateOperand('$$REMOVE', doc)).toBeUndefined();
    expect(evaluateOperand('$$unknownVar', doc)).toBeUndefined();
    expect(evaluateOperand('$$unknownVar.x', doc)).toBeUndefined();
    expect(evaluateOperand('$$ROOT')).toBeUndefined();
    expect(evaluateOperand('$$CURRENT.nested.b')).toBeUndefined();
    expect(evaluateOperand('$$ROOT', 5)).toBeUndefined();
    expect(evaluateOperand('$$', doc)).toBeUndefined();
    expect(evaluateOperand('$$unknown.nope', doc)).toBeUndefined();

    // $$NOW is usable in date arithmetic
    expect(evaluateExpression({ $subtract: ['$$NOW', { $toDate: '2020-01-01T00:00:00Z' }] }, doc)).toBeGreaterThan(0);
  });

  test('$$ROOT strips scope variables inside $filter/$map/$reduce', () => {
    const doc = { a: 10, items: [1, 2] };
    const mapped = evaluateExpression({ $map: { input: '$items', in: { $add: ['$$ROOT.a', '$$this'] } } }, doc);
    expect(mapped).toEqual([11, 12]);
  });

  test('dotted variable access $$item.price works in $filter', () => {
    const res = evaluateExpression({
      $filter: {
        input: [{ price: 5 }, { price: 15 }],
        as: 'item',
        cond: { $gt: ['$$item.price', 10] },
      },
    });
    expect(res).toEqual([{ price: 15 }]);
  });

  test('$let defines user variables', () => {
    expect(evaluateExpression({ $let: { vars: { x: 5 }, in: { $add: ['$$x', 1] } } })).toBe(6);
    expect(evaluateExpression({ $let: { vars: { total: '$amount' }, in: { $multiply: ['$$total', 2] } } }, { amount: 21 })).toBe(42);

    // $let composes with $map scope variables
    const res = evaluateExpression({
      $map: {
        input: [1, 2],
        in: { $let: { vars: { factor: 10 }, in: { $multiply: ['$$this', '$$factor'] } } },
      },
    });
    expect(res).toEqual([10, 20]);

    expect(() => evaluateExpression({ $let: 'x' })).toThrow(/\$let requires/);
    expect(() => evaluateExpression({ $let: { in: 1 } })).toThrow(/\$let requires/);
    expect(() => evaluateExpression({ $let: { vars: 1, in: 1 } })).toThrow(/\$let requires/);
  });

  test('$toString renders dates as ISO-8601', () => {
    expect(evaluateExpression({ $toString: new Date('2020-01-01T00:00:00Z') })).toBe('2020-01-01T00:00:00.000Z');
    expect(() => evaluateExpression({ $toString: { a: 1 } })).toThrow(/\$toString does not support type: object/);
    expect(() => evaluateExpression({ $toString: [1] })).toThrow(/\$toString does not support type: array/);
  });

  test('$toDate only accepts ISO-formatted date strings', () => {
    expect(evaluateExpression({ $toDate: '2020-01-01' })).toEqual(new Date('2020-01-01T00:00:00.000Z'));
    expect(evaluateExpression({ $toDate: null })).toBe(null);
    expect(evaluateExpression({ $toDate: '$missing' }, { other: 1 })).toBe(null);
    expect(() => evaluateExpression({ $toDate: 'Dec 24 2026' })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $toDate: '2020-13-99' })).toThrow(/cannot convert/);
    // ISO strings that pass the prefix check must still be real calendar dates.
    expect(() => evaluateExpression({ $toDate: '2017-02-30' })).toThrow(/cannot convert/);
  });

  test('$dateToString formats dates with format specifiers', () => {
    const date = new Date('1975-01-21T00:31:22.789Z');
    expect(evaluateExpression({ $dateToString: { format: '%Y-%m-%d', date } })).toBe('1975-01-21');
    expect(evaluateExpression({ $dateToString: { date } })).toBe('1975-01-21T00:31:22.789Z');
    // The default format is ISO with milliseconds.
    expect(evaluateExpression({ $dateToString: { date: new Date('2020-03-05T01:02:03.456Z') } })).toBe('2020-03-05T01:02:03.456Z');
    expect(evaluateExpression({ $dateToString: { format: '%d/%m/%Y %H:%M:%S.%L', date } })).toBe('21/01/1975 00:31:22.789');
    expect(evaluateExpression({ $dateToString: { format: '%j|%w|%u|%U|%V|%G', date } })).toBe('021|3|2|03|04|1975');
    expect(evaluateExpression({ $dateToString: { format: '%b %B %%', date } })).toBe('Jan January %');
    expect(evaluateExpression({ $dateToString: { format: '%z|%Z', date } })).toBe('+0000|0');
    expect(evaluateExpression({ $dateToString: { date: null, onNull: 'none' } })).toBe('none');
    expect(evaluateExpression({ $dateToString: { date: '$missing', onNull: '$x' } }, { x: 42 })).toBe(42);
    expect(evaluateExpression({ $dateToString: { date: null } })).toBeNull();
    expect(() => evaluateExpression({ $dateToString: { date, format: '%q' } })).toThrow(/unknown format specifier %q/);
    expect(() => evaluateExpression({ $dateToString: { date: 'x' } })).toThrow(/\$dateToString requires a date or numeric argument/);
    // Numeric NaN never yields a valid date.
    expect(() => evaluateExpression({ $dateToString: { date: NaN } })).toThrow(/\$dateToString requires a valid date/);
    // A missing date field behaves like a nullish date: onNull (or null) applies.
    expect(evaluateExpression({ $dateToString: { format: '%Y' } })).toBeNull();
    expect(evaluateExpression({ $dateToString: { format: '%Y', onNull: 'none' } })).toBe('none');
    expect(() => evaluateExpression({ $dateToString: { date, format: 5 } })).toThrow(/requires format to be a string/);
    expect(() => evaluateExpression({ $dateToString: ['x'] })).toThrow(/\$dateToString requires an object argument/);
  });

  test('$dateFromString parses date strings with onError and onNull', () => {
    expect(evaluateExpression({ $dateFromString: { dateString: '2017-02-08T12:10:40.787' } })).toEqual(
      new Date('2017-02-08T12:10:40.787Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2017-02-08T12:10:40.787Z' } })).toEqual(
      new Date('2017-02-08T12:10:40.787Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2017-02-08' } })).toEqual(new Date('2017-02-08T00:00:00Z'));
    expect(evaluateExpression({ $dateFromString: { dateString: 'oct 20 2020' } })).toEqual(new Date('2020-10-20T00:00:00.000Z'));
    expect(evaluateExpression({ $dateFromString: { dateString: '06-15-2018', format: '%m-%d-%Y' } })).toEqual(
      new Date('2018-06-15T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '15-06-2018', format: '%d-%m-%Y' } })).toEqual(
      new Date('2018-06-15T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: 'oct 20 2020', format: '%b %d %Y' } })).toEqual(
      new Date('2020-10-20T00:00:00.000Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: 'OCT 20 2020', format: '%b %d %Y' } })).toEqual(
      new Date('2020-10-20T00:00:00.000Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-02-20', format: '%Y-%m-%d' } })).toEqual(
      new Date('2020-02-20T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: 'jan 31 2020 12:05:28 +03:30' } })).toEqual(
      new Date('2020-01-31T08:35:28.000Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: 'jan%2020', format: '%b%%%Y' } })).toEqual(
      new Date('2020-01-01T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: null, onNull: new Date(0) } })).toEqual(new Date(0));
    expect(evaluateExpression({ $dateFromString: { dateString: null } })).toBeNull();
    expect(evaluateExpression({ $dateFromString: { dateString: '$missing', onNull: '$x' } }, { x: 7 })).toBe(7);
    expect(evaluateExpression({ $dateFromString: { dateString: 'bad', onError: 'nope' } })).toBe('nope');
    expect(evaluateExpression({ $dateFromString: { dateString: 'bad', onError: '$m' } }, { m: null })).toBeNull();
    expect(() => evaluateExpression({ $dateFromString: { dateString: 'bad' } })).toThrow(/cannot parse "bad"/);
    // Out-of-range dates must fail instead of silently rolling over (2017-02-30 → March 2).
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2017-02-30' } })).toThrow(/out of range/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2023-02-29' } })).toThrow(/out of range/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2017-02-30T12:00:00Z' } })).toThrow(/out of range/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2017-02-30', format: '%Y-%m-%d' } })).toThrow(/does not match the format/);
    expect(evaluateExpression({ $dateFromString: { dateString: '2016-02-29' } })).toEqual(new Date('2016-02-29T00:00:00Z'));
    expect(evaluateExpression({ $dateFromString: { dateString: '2017-02-30', onError: 'fallback' } })).toBe('fallback');
    expect(() => evaluateExpression({ $dateFromString: { dateString: 5 } })).toThrow(/requires dateString to be a string/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '20-01-2020', format: '%m-%d-%Y' } })).toThrow(
      /does not match the format/,
    );
    expect(() => evaluateExpression({ $dateFromString: { dateString: 'nope', format: '%m-%d-%Y' } })).toThrow(
      /does not match the format/,
    );
    expect(() => evaluateExpression({ $dateFromString: { dateString: 'x', format: '%N' } })).toThrow(/unsupported format specifier %N/);
    // The %z specifier parses a UTC offset and shifts the parsed time.
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-01-31 12:05:28 +0230', format: '%Y-%m-%d %H:%M:%S %z' } })).toEqual(
      new Date('2020-01-31T09:35:28.000Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-01-31 12:05:28 Z', format: '%Y-%m-%d %H:%M:%S %z' } })).toEqual(
      new Date('2020-01-31T12:05:28.000Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-01-31 12:05:28 -0230', format: '%Y-%m-%d %H:%M:%S %z' } })).toEqual(
      new Date('2020-01-31T14:35:28.000Z'),
    );
    // %B (full month names), %b and %j (day of year) parse like MongoDB.
    expect(evaluateExpression({ $dateFromString: { dateString: 'March 05 2024', format: '%B %d %Y' } })).toEqual(
      new Date('2024-03-05T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '059 2024', format: '%j %Y' } })).toEqual(
      new Date('2024-02-28T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '060 2023', format: '%j %Y' } })).toEqual(
      new Date('2023-03-01T00:00:00Z'),
    );
    expect(() => evaluateExpression({ $dateFromString: { dateString: '367 2020', format: '%j %Y' } })).toThrow(/does not match the format/);
    // %w/%u weekday and %U/%V week-number specifiers are validated like MongoDB.
    expect(() => evaluateExpression({ $dateFromString: { dateString: '0 2020', format: '%w %Y' } })).toThrow(/does not match the format/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '8 2020', format: '%u %Y' } })).toThrow(/does not match the format/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '54 2020', format: '%U %Y' } })).toThrow(/does not match the format/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: '00 2020', format: '%V %Y' } })).toThrow(/does not match the format/);
    // ISO week dates are computed like timelib: %G + %V + %u select a real date,
    // not calendar year/month/day (ISO 2024-W12-1 = Monday 2024-03-18).
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-08-7', format: '%G-%V-%u' } })).toEqual(
      new Date('2020-02-23T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2024 12', format: '%G %V' } })).toEqual(
      new Date('2024-03-18T00:00:00Z'),
    );
    // A missing %V/%u defaults to week 1, day 1; the Monday of ISO week 1 can land
    // in the previous calendar year (ISO 2015-W01-1 = 2014-12-29).
    expect(evaluateExpression({ $dateFromString: { dateString: '2015', format: '%G' } })).toEqual(
      new Date('2014-12-29T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2025-01', format: '%G-%V' } })).toEqual(
      new Date('2024-12-30T00:00:00Z'),
    );
    // Time fields combine with an ISO week date.
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-08-7 12:05:28', format: '%G-%V-%u %H:%M:%S' } })).toEqual(
      new Date('2020-02-23T12:05:28.000Z'),
    );
    // %w is parsed and range-validated like MongoDB, but does not influence the date.
    expect(evaluateExpression({ $dateFromString: { dateString: '3 2020', format: '%w %Y' } })).toEqual(
      new Date('2020-01-01T00:00:00Z'),
    );
    // Mixing ISO week dates with natural dates is rejected, like timelib.
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2020-02-08', format: '%G-%m-%d' } })).toThrow(
      /Mixing of ISO dates with natural dates/,
    );
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2020-08', format: '%Y-%V' } })).toThrow(
      /Mixing of ISO dates with natural dates/,
    );
    expect(() => evaluateExpression({ $dateFromString: { dateString: '2020 2020', format: '%G %Y' } })).toThrow(
      /Mixing of ISO dates with natural dates/,
    );
    expect(() => evaluateExpression({ $dateFromString: { dateString: '1 2020', format: '%u %Y' } })).toThrow(
      /Mixing of ISO dates with natural dates/,
    );
    // But %V/%u next to month/day (without %Y or %G) is only ignored, like timelib warns.
    expect(evaluateExpression({ $dateFromString: { dateString: '02-08 1', format: '%m-%d %u' } })).toEqual(
      new Date('1970-02-08T00:00:00Z'),
    );
    // %Z parses a whole-number-of-minutes UTC offset.
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-01-31 12:05:28 60', format: '%Y-%m-%d %H:%M:%S %Z' } })).toEqual(
      new Date('2020-01-31T11:05:28.000Z'),
    );
    expect(evaluateExpression({ $dateFromString: { dateString: '2020-01-31 12:05:28 0', format: '%Y-%m-%d %H:%M:%S %Z' } })).toEqual(
      new Date('2020-01-31T12:05:28.000Z'),
    );
    expect(() => evaluateExpression({ $dateFromString: { format: '%Y' } })).toThrow(/requires a dateString field/);
    expect(() => evaluateExpression({ $dateFromString: { dateString: 'x', format: 5 } })).toThrow(/requires format to be a string/);
    expect(() => evaluateExpression({ $dateFromString: ['x'] })).toThrow(/\$dateFromString requires an object argument/);
  });

  test('$dateAdd and $dateSubtract add and subtract date units', () => {
    expect(evaluateExpression({ $dateAdd: { startDate: new Date('2020-12-31'), unit: 'day', amount: 3 } })).toEqual(
      new Date('2021-01-03T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateAdd: { startDate: new Date('2020-10-31T12:10:05Z'), unit: 'month', amount: 1 } })).toEqual(
      new Date('2020-11-30T12:10:05Z'),
    );
    expect(evaluateExpression({ $dateAdd: { startDate: new Date('2020-02-29'), unit: 'year', amount: 1 } })).toEqual(
      new Date('2021-02-28T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateAdd: { startDate: new Date('2020-02-01'), unit: 'quarter', amount: 1 } })).toEqual(
      new Date('2020-05-01T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateAdd: { startDate: new Date('2020-02-29T10:20:30.400Z'), unit: 'millisecond', amount: 1600 } })).toEqual(
      new Date('2020-02-29T10:20:32Z'),
    );
    expect(evaluateExpression({ $dateSubtract: { startDate: new Date('2021-03-31T12:10:05Z'), unit: 'month', amount: 1 } })).toEqual(
      new Date('2021-02-28T12:10:05Z'),
    );
    expect(evaluateExpression({ $dateSubtract: { startDate: 1000, unit: 'second', amount: 2 } })).toEqual(new Date(-1000));
    expect(
      evaluateExpression({ $dateAdd: { startDate: '$date', unit: '$unit', amount: '$n' } }, { date: 0, unit: 'week', n: 2 }),
    ).toEqual(new Date(Date.UTC(1970, 0, 15)));
    expect(evaluateExpression({ $dateAdd: { startDate: null, unit: 'day', amount: 1 } })).toBeNull();
    expect(evaluateExpression({ $dateAdd: { startDate: '$missing', unit: 'day', amount: 1 } })).toBeNull();
    expect(evaluateExpression({ $dateAdd: { startDate: new Date(0), unit: null, amount: 1 } })).toBeNull();
    expect(evaluateExpression({ $dateAdd: { startDate: new Date(0), unit: 'day', amount: null } })).toBeNull();
    expect(evaluateExpression({ $dateAdd: {} })).toBeNull();
    expect(() => evaluateExpression({ $dateAdd: { startDate: 'x', unit: 'day', amount: 1 } })).toThrow(/requires startDate to be a date/);
    expect(() => evaluateExpression({ $dateAdd: { startDate: NaN, unit: 'day', amount: 1 } })).toThrow(/requires a valid startDate/);
    expect(() => evaluateExpression({ $dateAdd: { startDate: new Date(0), unit: 'fortnight', amount: 1 } })).toThrow(
      /requires unit to be a recognized date unit/,
    );
    expect(() => evaluateExpression({ $dateAdd: { startDate: new Date(0), unit: 'day', amount: 1.5 } })).toThrow(/requires amount to be an integer/);
    expect(() => evaluateExpression({ $dateAdd: { startDate: new Date(0), unit: 'day', amount: '3' } })).toThrow(/requires amount to be an integer/);
    expect(() => evaluateExpression({ $dateAdd: { startDate: new Date(0), unit: 'day', amount: 1, timezone: 'UTC' } })).toThrow(
      /does not support timezone/,
    );
    expect(() => evaluateExpression({ $dateAdd: ['x'] })).toThrow(/\$dateAdd requires an object argument/);
    expect(() => evaluateExpression({ $dateSubtract: { startDate: new Date(0), unit: 'day', amount: 1, timezone: 'UTC' } })).toThrow(
      /does not support timezone/,
    );
  });

  test('$dateDiff counts unit boundaries between dates', () => {
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2010-01-01'), endDate: new Date('2011-01-01'), unit: 'year' } })).toBe(1);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2010-01-01'), endDate: new Date('2011-07-01'), unit: 'month' } })).toBe(18);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2010-03-01'), endDate: new Date('2010-04-30'), unit: 'day' } })).toBe(60);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2010-02-01'), endDate: new Date('2010-05-01'), unit: 'quarter' } })).toBe(1);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2022-12-31T20:00:00Z'), endDate: new Date('2023-01-01T02:00:00Z'), unit: 'year' } })).toBe(1);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2021-01-05'), endDate: new Date('2021-01-01'), unit: 'day' } })).toBe(-4);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2021-01-01T05:30:00Z'), endDate: new Date('2021-01-01T06:20:00Z'), unit: 'hour' } })).toBe(1);
    expect(evaluateExpression({ $dateDiff: { startDate: new Date('2021-01-01T05:30:00Z'), endDate: new Date('2021-01-01T06:20:00Z'), unit: 'minute' } })).toBe(50);
    expect(evaluateExpression({ $dateDiff: { startDate: 500, endDate: 1500, unit: 'second' } })).toBe(1);
    expect(evaluateExpression({ $dateDiff: { startDate: 0, endDate: 100, unit: 'millisecond' } })).toBe(100);
    expect(
      evaluateExpression({ $dateDiff: { startDate: new Date('2021-01-01'), endDate: new Date('2021-01-31'), unit: 'week' } }),
    ).toBe(5);
    expect(
      evaluateExpression({ $dateDiff: { startDate: new Date('2021-02-01'), endDate: new Date('2021-02-28'), unit: 'week', startOfWeek: 'Monday' } }),
    ).toBe(3);
    expect(
      evaluateExpression({ $dateDiff: { startDate: new Date('2021-03-01'), endDate: new Date('2021-03-31'), unit: 'week', startOfWeek: 'fri' } }),
    ).toBe(4);
    expect(
      evaluateExpression({ $dateDiff: { startDate: '$start', endDate: '$end', unit: '$u' } }, { start: 0, end: 86400000 * 10, u: 'day' }),
    ).toBe(10);
    expect(evaluateExpression({ $dateDiff: { startDate: null, endDate: new Date(0), unit: 'day' } })).toBeNull();
    expect(evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: '$missing', unit: 'day' } })).toBeNull();
    expect(evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: new Date(0), unit: null } })).toBeNull();
    expect(() => evaluateExpression({ $dateDiff: { startDate: 'x', endDate: new Date(0), unit: 'day' } })).toThrow(/requires startDate and endDate to be dates/);
    expect(() => evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: NaN, unit: 'day' } })).toThrow(/requires valid dates/);
    expect(() => evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: new Date(0), unit: 'century' } })).toThrow(
      /requires unit to be a recognized date unit/,
    );
    expect(() =>
      evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: new Date(0), unit: 'week', startOfWeek: 'funday' } }),
    ).toThrow(/requires startOfWeek to be a weekday name/);
    expect(() =>
      evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: new Date(0), unit: 'week', startOfWeek: 1 } }),
    ).toThrow(/requires startOfWeek to be a weekday name/);
    expect(() => evaluateExpression({ $dateDiff: ['x'] })).toThrow(/\$dateDiff requires an object argument/);
    expect(() => evaluateExpression({ $dateDiff: { startDate: new Date(0), endDate: new Date(0), unit: 'day', timezone: 'UTC' } })).toThrow(
      /does not support timezone/,
    );
  });

  test('$dateTrunc truncates dates to unit boundaries', () => {
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'hour' } })).toEqual(
      new Date('2021-03-20T11:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'hour', binSize: 2 } })).toEqual(
      new Date('2021-03-20T10:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05.789Z'), unit: 'minute' } })).toEqual(
      new Date('2021-03-20T11:30:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05.789Z'), unit: 'second' } })).toEqual(
      new Date('2021-03-20T11:30:05Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'day', binSize: 3 } })).toEqual(
      new Date('2021-03-20T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'week' } })).toEqual(
      new Date('2021-03-14T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'week', binSize: 2, startOfWeek: 'Monday' } })).toEqual(
      new Date('2021-03-15T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'month', binSize: 6 } })).toEqual(
      new Date('2021-01-01T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2021-03-20T11:30:05Z'), unit: 'quarter' } })).toEqual(
      new Date('2021-01-01T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2015-06-15'), unit: 'year', binSize: 10 } })).toEqual(
      new Date('2010-01-01T00:00:00Z'),
    );
    expect(evaluateExpression({ $dateTrunc: { date: 1616235005000, unit: 'day' } })).toEqual(new Date('2021-03-20T00:00:00Z'));
    expect(
      evaluateExpression({ $dateTrunc: { date: '$d', unit: '$u', binSize: '$b' } }, { d: new Date('2021-03-20T11:30:05Z'), u: 'hour', b: 2 }),
    ).toEqual(new Date('2021-03-20T10:00:00Z'));
    expect(evaluateExpression({ $dateTrunc: { date: null, unit: 'month' } })).toBeNull();
    expect(evaluateExpression({ $dateTrunc: { date: '$missing', unit: 'month' } })).toBeNull();
    expect(evaluateExpression({ $dateTrunc: { date: new Date(0), unit: null } })).toBeNull();
    expect(evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'month', binSize: null } })).toBeNull();
    expect(evaluateExpression({ $dateTrunc: {} })).toBeNull();
    expect(evaluateExpression({ $dateTrunc: { date: new Date('2020-01-01'), unit: 'week', startOfWeek: null } })).toBeNull();
    expect(() => evaluateExpression({ $dateTrunc: { date: 'x', unit: 'day' } })).toThrow(/requires date to be a date/);
    expect(() => evaluateExpression({ $dateTrunc: { date: NaN, unit: 'day' } })).toThrow(/requires a valid date/);
    expect(() => evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'century' } })).toThrow(
      /requires unit to be a recognized date unit except millisecond/,
    );
    expect(() => evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'millisecond' } })).toThrow(
      /requires unit to be a recognized date unit except millisecond/,
    );
    expect(() => evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'day', binSize: 0 } })).toThrow(
      /requires binSize to be a positive integer/,
    );
    expect(() => evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'day', binSize: -2 } })).toThrow(
      /requires binSize to be a positive integer/,
    );
    expect(() => evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'day', binSize: 2.5 } })).toThrow(
      /requires binSize to be a positive integer/,
    );
    expect(() => evaluateExpression({ $dateTrunc: { date: new Date(0), unit: 'day', timezone: 'UTC' } })).toThrow(/does not support timezone/);
    expect(() => evaluateExpression({ $dateTrunc: ['x'] })).toThrow(/\$dateTrunc requires an object argument/);
  });

  test('$literal returns its value without evaluation', () => {
    expect(evaluateExpression({ $literal: '$price' })).toBe('$price');
    expect(evaluateExpression({ $literal: { $add: [1, 2] } })).toEqual({ $add: [1, 2] });
    expect(evaluateExpression({ $literal: 5 })).toBe(5);
  });

  test('$mergeObjects merges documents and skips nullish inputs', () => {
    expect(evaluateExpression({ $mergeObjects: [{ a: 1 }, null] })).toEqual({ a: 1 });
    expect(evaluateExpression({ $mergeObjects: [null, null] })).toEqual({});
    expect(evaluateExpression({ $mergeObjects: [{ a: 1 }, { a: 2, b: 2 }, { a: 3, c: 3 }] })).toEqual({ a: 3, b: 2, c: 3 });
    expect(evaluateExpression({ $mergeObjects: '$blogPosts' }, { blogPosts: [{ a: 1 }, { b: 2 }] })).toEqual({ a: 1, b: 2 });
    expect(evaluateExpression({ $mergeObjects: [] })).toEqual({});
    // A single document (non-array) input is accepted, like MongoDB.
    expect(evaluateExpression({ $mergeObjects: { a: 1 } })).toEqual({ a: 1 });
    expect(() => evaluateExpression({ $mergeObjects: [{ a: 1 }, 5] })).toThrow(/\$mergeObjects requires document inputs/);
  });

  test('$mergeObjects keeps a own __proto__ key as data, never swapping the prototype', () => {
    const src = JSON.parse('{"__proto__": {"polluted": true}}');
    const out = evaluateExpression({ $mergeObjects: '$docs' }, { docs: [src] });
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    // The key survives as an own data property, like JSON.parse does.
    expect(Object.prototype.hasOwnProperty.call(out, '__proto__')).toBe(true);
  });

  test('$objectToArray converts top-level fields to k/v pairs', () => {
    expect(evaluateExpression({ $objectToArray: { item: 'foo', qty: 25 } })).toEqual([
      { k: 'item', v: 'foo' },
      { k: 'qty', v: 25 },
    ]);
    expect(evaluateExpression({ $objectToArray: { size: { len: 25 } } })).toEqual([{ k: 'size', v: { len: 25 } }]);
    expect(evaluateExpression({ $objectToArray: null })).toBeNull();
    expect(evaluateExpression({ $objectToArray: '$missing' })).toBeNull();
    expect(() => evaluateExpression({ $objectToArray: [] })).toThrow(/\$objectToArray requires a document argument/);
    expect(() => evaluateExpression({ $objectToArray: 5 })).toThrow(/\$objectToArray requires a document argument/);
  });

  test('$getField reads a field from $$CURRENT or an input document', () => {
    expect(evaluateExpression({ $getField: 'price.usd' }, { 'price.usd': 45.99 })).toBe(45.99);
    expect(evaluateExpression({ $getField: 'nope' }, { a: 1 })).toBeUndefined();
    expect(evaluateExpression({ $getField: { field: 'a', input: null } })).toBeNull();
    expect(evaluateExpression({ $getField: { field: 'a', input: '$missing' } })).toBeNull();
    expect(evaluateExpression({ $getField: { field: { $literal: '$price' } } }, { $price: 10 })).toBe(10);
    expect(evaluateExpression({ $getField: { field: '$key', input: { b: 1 } } }, { key: 'b' })).toBe(1);
    expect(() => evaluateExpression({ $getField: { field: 5, input: {} } })).toThrow(/\$getField requires field to be a string/);
    expect(() => evaluateExpression({ $getField: { field: 'a', input: 5 } })).toThrow(/\$getField requires input to be a document/);
    expect(() => evaluateExpression({ $getField: { input: {} } })).toThrow(/\$getField requires a field/);
    expect(() => evaluateExpression({ $getField: 5 })).toThrow(/\$getField requires field to be a string/);
  });

  test('$setField adds, updates and removes fields, $unsetField is the removal alias', () => {
    expect(evaluateExpression({ $setField: { field: 'price.usd', input: '$$ROOT', value: '$price' } }, { price: 9.99 })).toEqual({
      price: 9.99,
      'price.usd': 9.99,
    });
    expect(evaluateExpression({ $setField: { field: 'price.usd', input: { 'price.usd': 45.99 }, value: 49.99 } })).toEqual({
      'price.usd': 49.99,
    });
    expect(evaluateExpression({ $setField: { field: { $literal: '$price' }, input: { price: 9.99 }, value: 49.99 } })).toEqual({
      price: 9.99,
      $price: 49.99,
    });
    expect(evaluateExpression({ $setField: { field: 'a', input: { b: 1 }, value: null } })).toEqual({ b: 1, a: null });
    expect(evaluateExpression({ $setField: { field: 'price.usd', input: { item: 'x', 'price.usd': 45.99 }, value: '$$REMOVE' } })).toEqual({
      item: 'x',
    });
    expect(evaluateExpression({ $unsetField: { field: 'price.usd', input: { item: 'x', 'price.usd': 45.99 } } })).toEqual({ item: 'x' });
    expect(evaluateExpression({ $setField: { field: 'a', input: null, value: 1 } })).toBeNull();
    expect(evaluateExpression({ $setField: { field: 'a', input: '$missing', value: 1 } })).toBeNull();
    expect(evaluateExpression({ $unsetField: { field: 'a', input: null } })).toBeNull();
    expect(() => evaluateExpression({ $setField: { field: 'a', input: [1], value: 1 } })).toThrow(/\$setField requires input to be a document/);
    expect(() => evaluateExpression({ $setField: { input: {} } })).toThrow(/\$setField requires a field/);
    expect(() => evaluateExpression({ $setField: { field: 'a', input: {} } })).toThrow(/\$setField requires a value/);
    expect(() => evaluateExpression({ $unsetField: { field: 'a' } })).toThrow(/\$unsetField requires an input/);
    expect(() => evaluateExpression({ $unsetField: 5 })).toThrow(/\$unsetField requires an object argument/);
  });

  test('$toInt and $toDouble reject non-decimal number strings', () => {
    expect(() => evaluateExpression({ $toInt: '0x10' })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $toDouble: '0x10' })).toThrow(/cannot convert/);
    expect(evaluateExpression({ $toDouble: '1e3' })).toBe(1000);
    expect(() => evaluateExpression({ $toInt: 3000000000 })).toThrow(/cannot convert .* to int/);
    expect(evaluateExpression({ $toInt: 5.9 })).toBe(5);
  });

});
