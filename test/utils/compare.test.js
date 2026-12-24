import { bsonCompare, typeRank } from '../../src/utils/compare.js';

describe('bsonCompare', () => {
  test('orders values by the MongoDB canonical type order', () => {
    expect(bsonCompare(null, 0)).toBe(-1);
    expect(bsonCompare(0, 'a')).toBe(-1);
    expect(bsonCompare('a', { x: 1 })).toBe(-1);
    expect(bsonCompare({ x: 1 }, [1])).toBe(-1);
    expect(bsonCompare([1], true)).toBe(-1);
    expect(bsonCompare(true, new Date(0))).toBe(-1);
    // reversed direction inverts every result
    expect(bsonCompare(new Date(0), true)).toBe(1);
    expect(bsonCompare(true, [1])).toBe(1);
  });

  test('treats a missing value (undefined) as null', () => {
    expect(bsonCompare(undefined, null)).toBe(0);
    expect(bsonCompare(undefined, 1)).toBe(-1);
    expect(bsonCompare('a', undefined)).toBe(1);
  });

  test('returns 0 for identical values', () => {
    expect(bsonCompare(3, 3)).toBe(0);
    expect(bsonCompare('a', 'a')).toBe(0);
    expect(bsonCompare(null, null)).toBe(0);
    expect(bsonCompare([1, [2]], [1, [2]])).toBe(0);
  });

  test('compares numbers with NaN sorting before every number', () => {
    expect(bsonCompare(NaN, NaN)).toBe(0);
    expect(bsonCompare(NaN, 0)).toBe(-1);
    expect(bsonCompare(0, NaN)).toBe(1);
    expect(bsonCompare(-1.5, 2)).toBe(-1);
    expect(bsonCompare(2, -1.5)).toBe(1);
  });

  test('compares strings in code point order', () => {
    expect(bsonCompare('ab', 'abc')).toBe(-1);
    expect(bsonCompare('abc', 'ab')).toBe(1);
    expect(bsonCompare('b', 'abc')).toBe(1);
    // U+E000 sorts before U+1F600 in code point order,
    // while UTF-16 code unit order would give the opposite result
    expect(bsonCompare('\uE000', '😀')).toBe(-1);
    expect(bsonCompare('😀', '\uE000')).toBe(1);
  });

  test('compares embedded objects pair by pair in key order', () => {
    // field type compares before field name
    expect(bsonCompare({ b: 1 }, { a: 'foo' })).toBe(-1);
    expect(bsonCompare({ a: 'foo' }, { b: 1 })).toBe(1);
    expect(bsonCompare({ z: null }, { a: 1 })).toBe(-1);
    // same types: field name
    expect(bsonCompare({ b: 1 }, { a: 1 })).toBe(1);
    expect(bsonCompare({ a: 1 }, { b: 1 })).toBe(-1);
    // same names: field value
    expect(bsonCompare({ a: 1 }, { a: 2 })).toBe(-1);
    // recursion into nested values
    expect(bsonCompare({ a: { b: 1 } }, { a: { b: 2 } })).toBe(-1);
    // fully equal objects compare as 0
    expect(bsonCompare({ a: 1 }, { a: 1 })).toBe(0);
    // fewer pairs sorts lower
    expect(bsonCompare({ a: 1 }, { a: 1, b: 2 })).toBe(-1);
    expect(bsonCompare({ a: 1, b: 2 }, { a: 1 })).toBe(1);
  });

  test('compares arrays element by element', () => {
    expect(bsonCompare([1], [1, 2])).toBe(-1);
    expect(bsonCompare([1, 2], [1])).toBe(1);
    expect(bsonCompare([1, 3], [1, 2])).toBe(1);
    expect(bsonCompare([[1]], [[2]])).toBe(-1);
  });

  test('compares booleans and dates', () => {
    expect(bsonCompare(false, true)).toBe(-1);
    expect(bsonCompare(true, false)).toBe(1);
    expect(bsonCompare(new Date('2020-01-01'), new Date('2021-01-01'))).toBe(-1);
    expect(bsonCompare(new Date('2021-01-01'), new Date('2020-01-01'))).toBe(1);
    expect(bsonCompare(new Date('2020-01-01'), new Date('2020-01-01'))).toBe(0);
  });

  test('falls back to string comparison for types outside the data set', () => {
    expect(bsonCompare(() => 1, () => 2)).toBe(-1);
    expect(bsonCompare(() => 2, () => 1)).toBe(1);
    // same string form compares as equal
    expect(bsonCompare(() => 1, () => 1)).toBe(0);
  });

  test('typeRank assigns 7 to unknown types', () => {
    expect(typeRank(null)).toBe(0);
    expect(typeRank(1)).toBe(1);
    expect(typeRank('a')).toBe(2);
    expect(typeRank({})).toBe(3);
    expect(typeRank([])).toBe(4);
    expect(typeRank(false)).toBe(5);
    expect(typeRank(new Date())).toBe(6);
    expect(typeRank(() => 1)).toBe(7);
  });
});
