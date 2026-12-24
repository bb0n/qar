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

  test('$toInt and $toDouble', () => {
    expect(evaluateExpression({ $toInt: '123' })).toBe(123);
    expect(evaluateExpression({ $toDouble: '3.14' })).toBeCloseTo(3.14);
  });

  test('$toInt and $toDouble convert booleans and numeric values, and reject non-finite numbers', () => {
    expect(evaluateExpression({ $toInt: true })).toBe(1);
    expect(evaluateExpression({ $toInt: false })).toBe(0);
    expect(evaluateExpression({ $toDouble: 12.5 })).toBe(12.5);
    expect(() => evaluateExpression({ $toInt: Infinity })).toThrow(/cannot convert/);
    expect(() => evaluateExpression({ $toDouble: NaN })).toThrow(/cannot convert/);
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
    expect(evaluateExpression({ $arrayElemAt: [1, 0] })).toBeUndefined();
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

  test('$not, $reduce non-array and $cond object form', () => {
    expect(evaluateExpression({ $not: { $eq: [1, 1] } })).toBe(false);
    // reduce with non-array input should return initialValue
    expect(evaluateExpression({ $reduce: { input: 'x', initialValue: 5, in: { $add: ['$$value', 1] } } })).toBe(5);
    // $cond object form
    expect(evaluateExpression({ $cond: { if: { $eq: [2, 2] }, then: 'yes', else: 'no' } })).toBe('yes');
  });

  test('$year on invalid date returns null and $toString null', () => {
    expect(evaluateExpression({ $year: 'not-a-date' })).toBeNull();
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

    expect(evaluateExpression({ $concat: [{ $toString: 5 }, 'x'] })).toBe('5x');

    expect(evaluateExpression({ $substr: ['hello', '1', '2'] })).toBe('el');
  });

  test('null/undefined expr and evaluateOperand $$ missing, indexOf start fallback and strLen null throw', () => {
    expect(evaluateExpression(null)).toBeNull();
    expect(evaluateExpression(undefined)).toBeUndefined();

    // $$var missing -> undefined
    expect(evaluateOperand('$$missing', {})).toBeUndefined();

    // $strLenCP with null throws (MongoDB requires a string)
    expect(() => evaluateExpression({ $strLenCP: null })).toThrow(/\$strLenCP requires a string/);

    // indexOf with non-numeric start falls back to 0
    expect(evaluateExpression({ $indexOfCP: ['hello', 'l', 'not-a-number'] })).toBe(2);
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

    // substr with non-numeric start/len -> '' (start/len become 0)
    expect(evaluateExpression({ $substr: ['hello', 'x', 'y'] })).toBe('');
  });

  test('$cond array/object false branches, $ifNull non-null and $switch default branch', () => {
    expect(evaluateExpression({ $cond: [false, 'yes', 'no'] })).toBe('no');
    expect(evaluateExpression({ $cond: { if: { $eq: [1, 2] }, then: 't', else: 'f' } })).toBe('f');
    expect(evaluateExpression({ $ifNull: [1, 'fallback'] })).toBe(1);
    expect(evaluateExpression({ $switch: { branches: [{ case: { $eq: [1, 2] }, then: 'ok' }], default: 'no' } })).toBe(
      'no',
    );
  });

  test('indexOf two-arg, filter/map input-non-array and switch invalid forms', () => {
    expect(evaluateExpression({ $indexOfCP: ['hello', 'l'] })).toBe(2);
    expect(evaluateExpression({ $filter: { input: 'x', cond: { $eq: ['$$this', 1] } } })).toEqual([]);
    expect(evaluateExpression({ $map: { input: 'x', in: { $add: ['$$this', 1] } } })).toEqual([]);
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
    expect(evaluateExpression({ $substrCP: ['hello', 'x', 'y'] })).toBe('');
  });

  test('$filter honors the limit option', () => {
    const spec = { $filter: { input: [1, 2, 3, 4, 5], cond: { $gt: ['$$this', 1] }, limit: 2 } };
    expect(evaluateExpression(spec)).toEqual([2, 3]);
    expect(evaluateExpression({ $filter: { input: [1, 2, 3], cond: { $gt: ['$$this', 1] } } })).toEqual([2, 3]);
  });

});
