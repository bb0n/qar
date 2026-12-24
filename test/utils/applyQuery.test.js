import { applyQuery, matches } from '../../src/utils/applyQuery.js';
import { IndexManager } from '../../src/utils/indexManager.js';

describe('applyQuery', () => {
  // Normal cases
  test.concurrent('simple equality', () => {
    const a = [
      { id: 1, v: 10 },
      { id: 2, v: 20 },
    ];
    const res = applyQuery(a, { v: 10 });
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('nested path lookup', () => {
    const a = [
      { id: 1, nested: { x: 5 } },
      { id: 2, nested: { x: 6 } },
    ];
    const res = applyQuery(a, { 'nested.x': 6 });
    expect(res).toEqual([a[1]]);
  });

  test.concurrent('$and operator', () => {
    const a = [
      { id: 1, x: 1, y: 2 },
      { id: 2, x: 1, y: 3 },
    ];
    const res = applyQuery(a, { $and: [{ x: 1 }, { y: 2 }] });
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('$or operator', () => {
    const a = [
      { id: 1, tag: 'a' },
      { id: 2, tag: 'b' },
      { id: 3, tag: 'c' },
    ];
    const res = applyQuery(a, { $or: [{ tag: 'a' }, { tag: 'c' }] });
    expect(res).toEqual([a[0], a[2]]);
  });

  test.concurrent('$not operator', () => {
    const a = [
      { id: 1, t: 1 },
      { id: 2, t: 2 },
    ];
    const res = applyQuery(a, { $not: { t: 1 } });
    expect(res).toEqual([a[1]]);
  });

  test.concurrent('$nor operator', () => {
    const a = [
      { id: 1, t: 1 },
      { id: 2, t: 2 },
      { id: 3, t: 3 },
    ];
    const res = applyQuery(a, { $nor: [{ t: 1 }, { t: 3 }] });
    expect(res).toEqual([a[1]]);
  });

  test.concurrent('comparison operators $gt/$lte', () => {
    const a = [{ n: 1 }, { n: 5 }, { n: 10 }];
    const res = applyQuery(a, { n: { $gt: 3, $lte: 10 } });
    expect(res).toEqual([a[1], a[2]]);
  });

  test.concurrent('$in and $nin', () => {
    const a = [{ v: 'x' }, { v: 'y' }, { v: 'z' }];
    const res1 = applyQuery(a, { v: { $in: ['x', 'z'] } });
    const res2 = applyQuery(a, { v: { $nin: ['y'] } });
    expect(res1).toEqual([a[0], a[2]]);
    expect(res2).toEqual([a[0], a[2]]);
  });

  test.concurrent('value is array and $nin checks overlap with array field values', () => {
    const a = [{ tags: ['a'] }, { tags: ['x'] }];
    const res = applyQuery(a, { tags: { $nin: ['x'] } });
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('$regex with options', () => {
    const a = [{ name: 'Alice' }, { name: 'bob' }, { name: 'AL' }];
    const res = applyQuery(a, { name: { $regex: '^a', $options: 'i' } });
    expect(res).toEqual([a[0], a[2]]);
  });

  test.concurrent('returns no matches for non-object query', () => {
    const a = [{ x: 1 }];
    expect(applyQuery(a, null)).toEqual([]);
    expect(applyQuery(a, 'invalid')).toEqual([]);
    expect(applyQuery(a, 42)).toEqual([]);
  });

  // Edge cases
  test.concurrent('empty collection returns empty', () => {
    const res = applyQuery([], { a: 1 });
    expect(res).toEqual([]);
  });

  test.concurrent('empty query object returns full collection', () => {
    const a = [{ x: 1 }, { x: 2 }];
    const res = applyQuery(a, {});
    expect(res).toEqual(a);
  });

  test.concurrent('missing path yields no matches', () => {
    const a = [{ a: 1 }];
    const res = applyQuery(a, { b: 1 });
    expect(res).toEqual([]);
  });

  test.concurrent('undefined, null and missing form one equality class', () => {
    const a = [{ v: undefined }, { v: null }, {}];
    expect(applyQuery(a, { v: undefined })).toEqual(a);
    expect(applyQuery(a, { v: null })).toEqual(a);
    expect(applyQuery(a, { v: 'x' })).toEqual([]);
  });

  test.concurrent('type mismatch numeric comparison does not coerce (strict)', () => {
    const a = [{ n: '5' }];
    const res = applyQuery(a, { n: { $gt: 3 } });
    // strict type check: string vs number => no match
    expect(res).toEqual([]);
  });

  test.concurrent('NaN comparisons do not match', () => {
    const a = [{ n: NaN }];
    const res = applyQuery(a, { n: { $gt: 0 } });
    expect(res).toEqual([]);
  });

  test.concurrent('date comparisons work', () => {
    const a = [{ d: new Date('2020-01-02') }, { d: new Date('2020-01-01') }];
    const res = applyQuery(a, { d: { $gt: new Date('2020-01-01') } });
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('value is array and $in checks overlap with array field values', () => {
    const a = [{ tags: ['x'] }, { tags: 'x' }];
    const res = applyQuery(a, { tags: { $in: ['x'] } });
    expect(res).toEqual([a[0], a[1]]);
  });

  test.concurrent('$in/$nin with non-array arg returns no matches', () => {
    const a = [{ v: 'x' }];
    expect(applyQuery(a, { v: { $in: 'x' } })).toEqual([]);
    expect(applyQuery(a, { v: { $nin: 'y' } })).toEqual([]);
  });

  test.concurrent('$regex rejects common catastrophic-backtracking patterns and oversized inputs', () => {
    const docs = [{ name: 'aaaaaaaaaaaaaaaaaaaaaaaa!' }];
    expect(applyQuery(docs, { name: { $regex: '^(a+)+$' } })).toEqual([]);
    expect(applyQuery(docs, { name: { $regex: '^(a|aa)+$' } })).toEqual([]);
    expect(applyQuery([{ name: 'a'.repeat(1025) }], { name: { $regex: '^a+$' } })).toEqual([]);
  });

  test.concurrent('$regex with non-string value does not throw and returns no match', () => {
    const a = [{ name: undefined }];
    expect(() => applyQuery(a, { name: { $regex: '^a' } })).not.toThrow();
    expect(applyQuery(a, { name: { $regex: '^a' } })).toEqual([]);
  });

  test.concurrent('$regex scanner covers oversized, unmatched-close and nested quantified groups', () => {
    const docs = [{ name: 'ab' }];
    expect(applyQuery(docs, { name: { $regex: 'a'.repeat(257) } })).toEqual([]);
    expect(applyQuery(docs, { name: { $regex: ')' } })).toEqual([]);
    expect(applyQuery(docs, { name: { $regex: '((a+)(b+))+' } })).toEqual([]);
    expect(applyQuery([{ name: 'a' }], { name: { $regex: '((a))' } })).toEqual([{ name: 'a' }]);
    expect(applyQuery([{ name: 'aaa' }], { name: { $regex: '((a)+)' } })).toEqual([{ name: 'aaa' }]);
  });

  test.concurrent('uses collection scan when query options or index manager are absent', () => {
    const docs = [{ value: 1 }, { value: 2 }];
    expect(applyQuery(docs, { value: 1 }, null)).toEqual([docs[0]]);
    expect(applyQuery(docs, { value: 1 }, { indexManager: null })).toEqual([docs[0]]);
    expect(applyQuery(docs, { value: 1 }, { indexManager: {} })).toEqual([docs[0]]);
  });

  test.concurrent('unknown nested operator throws', () => {
    const a = [{ x: 1 }];
    expect(() => applyQuery(a, { x: { $unknown: 1 } })).toThrow(/unknown query operator/);
  });

  test.concurrent('logical operator type mismatch is ignored', () => {
    const a = [{ x: 1 }];
    // $and provided as object should be ignored and treated normally
    expect(() => applyQuery(a, { $and: { x: 1 } })).toThrow();
  });

  // Additional operator tests to improve coverage
  test.concurrent('$exists operator true/false', () => {
    const a = [{ v: 1 }, {}];
    expect(applyQuery(a, { v: { $exists: true } })).toEqual([a[0]]);
    expect(applyQuery(a, { v: { $exists: false } })).toEqual([a[1]]);
  });

  test.concurrent('$size operator for arrays', () => {
    const a = [{ tags: ['a', 'b'] }, { tags: ['a'] }, { tags: 'not-array' }];
    expect(applyQuery(a, { tags: { $size: 2 } })).toEqual([a[0]]);
    expect(applyQuery(a, { tags: { $size: 1 } })).toEqual([a[1]]);
    expect(applyQuery(a, { tags: { $size: 0 } })).toEqual([]);
  });

  test.concurrent('$all operator with arrays', () => {
    const a = [{ tags: ['a', 'b', 'c'] }, { tags: ['a'] }, { tags: 'x' }];
    expect(applyQuery(a, { tags: { $all: ['a', 'b'] } })).toEqual([a[0]]);
    expect(applyQuery(a, { tags: { $all: ['a'] } })).toEqual([a[0], a[1]]);
    expect(applyQuery(a, { tags: { $all: ['z'] } })).toEqual([]);
  });

  test.concurrent('empty $in array yields no matches', () => {
    const a = [{ v: 'x' }, { v: 'y' }];
    expect(applyQuery(a, { v: { $in: [] } })).toEqual([]);
  });

  test.concurrent('invalid $regex does not throw and returns false', () => {
    const a = [{ name: 'Alice' }];
    const a2 = [{ name: 'Alice' }];
    // invalid regex pattern (with valid flag so it reaches the try/catch) is caught -> false
    expect(() => applyQuery(a2, { name: { $regex: '(', $options: 'i' } })).not.toThrow();
    expect(applyQuery(a, { name: { $regex: '(', $options: 'i' } })).toEqual([]);
    // invalid regex pattern without options is also caught -> false
    expect(applyQuery(a, { name: { $regex: '[invalid' } })).toEqual([]);
  });

  test.concurrent('unrecognized operator emits warning', () => {
    const a = [{ x: 1 }];
    expect(() => applyQuery(a, { x: { $nonsense: 1 } })).toThrow();
  });

  test.concurrent('combinator type mismatches for $or/$nor/$not warn and behave safely', () => {
    const a = [{ x: 1 }];
    expect(() => applyQuery(a, { $or: { x: 1 } })).toThrow();
    expect(() => applyQuery(a, { $nor: { x: 1 } })).toThrow();
    expect(() => applyQuery(a, { $not: ['x'] })).toThrow();
  });

  test.concurrent('nested combinators ($and/$or) evaluate correctly (recursion)', () => {
    const a = [
      { id: 1, v: 1 },
      { id: 2, v: 2 },
    ];
    const q = { $and: [{ $or: [{ v: 1 }, { v: 3 }] }, { v: 1 }] };
    const res = applyQuery(a, q);
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('$lt strict type mismatch returns false', () => {
    const a = [{ n: '2' }, { n: 1 }];
    expect(applyQuery(a, { n: { $lt: 3 } })).toEqual([a[1]]); // only numeric matches
    expect(applyQuery(a, { n: { $lt: '3' } })).toEqual([a[0]]); // string compare allowed when types match
    // mismatch: value string vs bound number -> should not match
    expect(applyQuery(a, { n: { $lt: 3 } })).toEqual([a[1]]);
  });

  test.concurrent('$gte strict type mismatch returns false', () => {
    const a = [{ n: '10' }, { n: 10 }];
    expect(applyQuery(a, { n: { $gte: 10 } })).toEqual([a[1]]);
    // string vs number should not match
    expect(applyQuery(a, { n: { $gte: 10 } })).toEqual([a[1]]);
  });

  test.concurrent('$lte strict type mismatch returns false', () => {
    const a = [{ n: '5' }, { n: 6 }];
    // string '5' vs number 5 should not match due to strict type check
    expect(applyQuery(a, { n: { $lte: 5 } })).toEqual([]);
  });

  test.concurrent('null collection handled as empty array', () => {
    const res = applyQuery(null, { x: 1 });
    expect(res).toEqual([]);
  });

  test.concurrent('$eq and $ne basic cases', () => {
    const a = [{ v: 1 }, { v: 2 }];
    expect(applyQuery(a, { v: { $eq: 1 } })).toEqual([a[0]]);
    expect(applyQuery(a, { v: { $ne: 1 } })).toEqual([a[1]]);
  });

  test.concurrent('$eq and $ne deep equality with arrays', () => {
    const a = [
      { id: 1, tags: ['a', 'b'] },
      { id: 2, tags: ['a', 'b'] },
      { id: 3, tags: ['a'] },
    ];
    expect(applyQuery(a, { tags: { $eq: ['a', 'b'] } })).toEqual([a[0], a[1]]);
    expect(applyQuery(a, { tags: { $ne: ['a', 'b'] } })).toEqual([a[2]]);
  });

  test.concurrent('$eq and $ne deep equality with objects', () => {
    const a = [
      { id: 1, addr: { city: 'NY', zip: 10001 } },
      { id: 2, addr: { city: 'NY', zip: 10001 } },
      { id: 3, addr: { city: 'Boston', zip: 2108 } },
    ];
    expect(applyQuery(a, { addr: { $eq: { city: 'NY', zip: 10001 } } })).toEqual([a[0], a[1]]);
    expect(applyQuery(a, { addr: { $ne: { city: 'NY', zip: 10001 } } })).toEqual([a[2]]);
  });

  test.concurrent('$nin when value not in list and when in list', () => {
    const a = [{ v: 'a' }, { v: 'b' }];
    expect(applyQuery(a, { v: { $nin: ['c'] } })).toEqual([a[0], a[1]]);
    expect(applyQuery(a, { v: { $nin: ['a'] } })).toEqual([a[1]]);
  });

  test.concurrent('$in, $nin and $all compare embedded objects by deep equality', () => {
    const a = [{ value: { x: 1, nested: { y: 2 } }, tags: [{ k: 'v' }] }, { value: { x: 2 }, tags: [] }];
    expect(applyQuery(a, { value: { $in: [{ x: 1, nested: { y: 2 } }] } })).toEqual([a[0]]);
    expect(applyQuery(a, { value: { $nin: [{ x: 1, nested: { y: 2 } }] } })).toEqual([a[1]]);
    expect(applyQuery(a, { tags: { $all: [{ k: 'v' }] } })).toEqual([a[0]]);
  });

  test.concurrent('$all with non-array items returns no match', () => {
    const a = [{ tags: ['x', 'y'] }];
    expect(applyQuery(a, { tags: { $all: 'x' } })).toEqual([]);
  });

  test.concurrent('$size with empty array and non-array', () => {
    const a = [{ tags: [] }, { tags: 'x' }];
    expect(applyQuery(a, { tags: { $size: 0 } })).toEqual([a[0]]);
    expect(applyQuery(a, { tags: { $size: 1 } })).toEqual([]);
  });

  test.concurrent('$elemMatch matches objects inside arrays', () => {
    const a = [{ arr: [{ x: 1 }, { x: 2 }] }, { arr: [{ x: 3 }] }];
    expect(applyQuery(a, { arr: { $elemMatch: { x: { $gt: 1 } } } })).toEqual([a[0], a[1]]);
    expect(applyQuery(a, { arr: { $elemMatch: { x: 2 } } })).toEqual([a[0]]);
  });

  test.concurrent('$type operator filters by type', () => {
    const a = [{ v: 1 }, { v: 's' }, { v: null }, { v: [] }];
    expect(applyQuery(a, { v: { $type: 'number' } })).toEqual([a[0]]);
    expect(applyQuery(a, { v: { $type: ['string', 'null'] } })).toEqual([a[1], a[2]]);
  });

  test.concurrent('$mod operator works for modulo checks', () => {
    const a = [{ n: 5 }, { n: 6 }, { n: '7' }];
    expect(applyQuery(a, { n: { $mod: [2, 1] } })).toEqual([a[0]]);
    expect(applyQuery(a, { n: { $mod: [3, 0] } })).toEqual([a[1]]);
  });







  test.concurrent('$elemMatch with non-array or primitive items returns no match', () => {
    const a1 = [{ arr: 'not-array' }];
    expect(applyQuery(a1, { arr: { $elemMatch: { x: 1 } } })).toEqual([]);
    const a2 = [{ arr: [1, 2] }];
    expect(applyQuery(a2, { arr: { $elemMatch: { x: 1 } } })).toEqual([]);
  });



  test.concurrent('does not use an index when $expr must be evaluated', () => {
    const docs = [{ category: 'books' }];
    const indexManager = new IndexManager(docs);
    indexManager.createIndex({ category: 1 });

    expect(() =>
      applyQuery(
        docs,
        { category: 'missing', $expr: { $unknownExpression: 1 } },
        { indexManager },
      ),
    ).toThrow(/unknown/);
  });

  test.concurrent('validates nested operators before an empty index result can short-circuit matching', () => {
    const docs = [{ category: 'books', comments: [{ likes: 5 }] }];
    const indexManager = new IndexManager(docs);
    indexManager.createIndex({ category: 1 });

    expect(() =>
      applyQuery(
        docs,
        { category: 'missing', comments: { $elemMatch: { likes: { $unknown: 1 } } } },
        { indexManager },
      ),
    ).toThrow(/unknown query operator/);
  });

  test.concurrent('unknown top-level operator throws', () => {
    const a = [{ name: 'Alice' }];
    expect(() => applyQuery(a, { $regex: '^A' })).toThrow(/unknown query operator/);
    expect(() => applyQuery([], { $unknown: 1 })).toThrow(/unknown query operator/);
  });

  test.concurrent('$regex with valid options and short value executes regex', () => {
    const a = [{ name: 'Alice' }, { name: 'Bob' }];
    // pattern is a string, opts is a valid string, value length <= 10000:
    // the length guard branch is not taken and the regex actually runs.
    expect(applyQuery(a, { name: { $regex: '^A', $options: 'i' } })).toEqual([{ name: 'Alice' }]);
    expect(applyQuery(a, { name: { $regex: '^b', $options: 'i' } })).toEqual([{ name: 'Bob' }]);
    // missing field -> value is undefined; early guard in matches() (line 155–161)
    // catches non-string values for $regex conditions before evaluateCondition runs.
    expect(applyQuery(a, { missing: { $regex: '^A', $options: 'i' } })).toEqual([]);
  });

  test.concurrent('$regex without $options works with string values', () => {
    const a = [{ name: 'Alice' }, { name: 'Bob' }, { name: 'Al' }];
    // undefined opts defaults to ''; regex runs with no flags
    expect(applyQuery(a, { name: { $regex: '^A' } })).toEqual([a[0], a[2]]);
    expect(applyQuery(a, { name: { $regex: 'Bob' } })).toEqual([a[1]]);
    // case-sensitive by default
    expect(applyQuery(a, { name: { $regex: '^al' } })).toEqual([]);
    // missing field still returns no match (caught by matches() non-string guard)
    expect(applyQuery(a, { missing: { $regex: '^A' } })).toEqual([]);
  });

  test.concurrent('$regex with non-string pattern returns false', () => {
    const a = [{ name: 'Alice' }];
    // pattern must be a string; non-string pattern yields no match
    expect(applyQuery(a, { name: { $regex: 123 } })).toEqual([]);
    expect(applyQuery(a, { name: { $regex: null } })).toEqual([]);
  });

  test.concurrent('$regex with invalid options flag returns false', () => {
    const a = [{ name: 'Alice' }];
    // options must match /^[gimsuy]*$/; invalid flag yields no match
    expect(applyQuery(a, { name: { $regex: '^a', $options: 'x' } })).toEqual([]);
    expect(applyQuery(a, { name: { $regex: '^a', $options: 5 } })).toEqual([]);
  });

  test.concurrent('$regex with very long non-matching value does not hang (ReDoS guard)', () => {
    const longValue = 'a'.repeat(11000);
    const a = [{ name: longValue }];
    // value longer than 10000 chars is rejected before regex execution -> false, fast
    const start = Date.now();
    const res = applyQuery(a, { name: { $regex: '(a+)+b' } });
    expect(res).toEqual([]);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  test.concurrent('$regex with long value and valid $options triggers length guard', () => {
    const longValue = 'a'.repeat(11000);
    const a = [{ name: longValue }];
    // value > 10000 chars even with valid opts passes line 88, then line 89 rejects it
    const res = applyQuery(a, { name: { $regex: '^a', $options: 'i' } });
    expect(res).toEqual([]);
  });

  test.concurrent('$mod with invalid arg returns no match', () => {
    const a = [{ n: 5 }];
    expect(applyQuery(a, { n: { $mod: 'no' } })).toEqual([]);
  });

  test.concurrent('$mod with non-number divisor or remainder returns no match', () => {
    const a = [{ n: 5 }];
    expect(applyQuery(a, { n: { $mod: ['a', 1] } })).toEqual([]);
    expect(applyQuery(a, { n: { $mod: [2, 'b'] } })).toEqual([]);
  });

  test.concurrent('$mod additional coverage for destructuring branch', () => {
    const a = [{ n: 11 }, { n: 12 }];
    expect(applyQuery(a, { n: { $mod: [5, 1] } })).toEqual([a[0]]);
  });



  test.concurrent('$expr comparison uses field references', () => {
    const a = [
      { id: 1, price: 10, msrp: 20 },
      { id: 2, price: 30, msrp: 25 },
    ];
    const res = applyQuery(a, { $expr: { $lt: ['$price', '$msrp'] } });
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('$expr complex logical and arithmetic', () => {
    const a = [
      { id: 1, a: 2, b: 3, price: 10, msrp: 20 },
      { id: 2, a: 5, b: 1, price: 30, msrp: 25 },
    ];
    const res = applyQuery(a, {
      $expr: { $and: [{ $lt: ['$price', '$msrp'] }, { $eq: [{ $add: ['$a', '$b'] }, 5] }] },
    });
    expect(res).toEqual([a[0]]);
  });

  test.concurrent('$expr string ops $toLower and $concat', () => {
    const a = [{ id: 1, name: 'ALICE', first: 'AL', last: 'ICE' }];
    const res = applyQuery(a, {
      $expr: { $eq: [{ $toLower: '$name' }, { $toLower: { $concat: ['$first', '$last'] } }] },
    });
    expect(res).toEqual([a[0]]);
  });



  test.concurrent('$elemMatch with empty condition object returns no match', () => {
    const a = [{ arr: [{ x: 1 }] }];
    expect(applyQuery(a, { arr: { $elemMatch: {} } })).toEqual([]);
  });













  test.concurrent('$options-only condition does not throw and returns no match', () => {
    const a = [{ name: 'Alice' }];
    // $options is excluded from the dollar-key check, so it is treated as a plain field
    expect(() => applyQuery(a, { name: { $options: 'i' } })).not.toThrow();
    expect(applyQuery(a, { name: { $options: 'i' } })).toEqual([]);
  });

  test.concurrent('date comparisons for $lt/$lte/$gte', () => {
    const a = [{ d: new Date('2020-01-01') }, { d: new Date('2020-01-02') }];
    expect(applyQuery(a, { d: { $lt: new Date('2020-01-02') } })).toEqual([a[0]]);
    expect(applyQuery(a, { d: { $lte: new Date('2020-01-01') } })).toEqual([a[0]]);
    expect(applyQuery(a, { d: { $gte: new Date('2020-01-02') } })).toEqual([a[1]]);
  });

  test.concurrent('nested combinator with non-object element hits matches early-return', () => {
    const a = [{ x: 1 }];
    const res = applyQuery(a, { $and: ['x'] });
    expect(res).toEqual([]);
  });

  test.concurrent('$and non-array in matches returns false', () => {
    expect(matches({ x: 1 }, { $and: { x: 1 } })).toBe(false);
  });

  test.concurrent('$and with failing branch in matches returns false', () => {
    expect(matches({ x: 1 }, { $and: [{ x: 1 }, { x: 2 }] })).toBe(false);
  });

  test.concurrent('$or non-array in matches returns false', () => {
    expect(matches({ x: 1 }, { $or: { x: 1 } })).toBe(false);
  });

  test.concurrent('$or with no matching branch in matches returns false', () => {
    expect(matches({ x: 1 }, { $or: [{ x: 2 }, { x: 3 }] })).toBe(false);
  });

  test.concurrent('$not non-object in matches returns false', () => {
    expect(matches({ x: 1 }, { $not: 1 })).toBe(false);
  });

  test.concurrent('$not with matching inner query in matches returns false', () => {
    expect(matches({ x: 1 }, { $not: { x: 1 } })).toBe(false);
  });

  test.concurrent('$nor non-array in matches returns false', () => {
    expect(matches({ x: 1 }, { $nor: { x: 1 } })).toBe(false);
  });

  test.concurrent('$nor with matching branch in matches returns false', () => {
    expect(matches({ x: 1 }, { $nor: [{ x: 1 }, { x: 2 }] })).toBe(false);
  });

  test.concurrent('plain object field condition uses object equality fallback', () => {
    const a = [{ x: { a: 1, b: 2 } }, { x: { a: 1, b: 3 } }];
    expect(applyQuery(a, { x: { a: 1, b: 2 } })).toEqual([{ x: { a: 1, b: 2 } }]);
  });

  test.concurrent('plain object condition ignores key order and distinguishes undefined', () => {
    const a = [{ x: { a: 1, b: 2 } }];
    expect(applyQuery(a, { x: { b: 2, a: 1 } })).toEqual([a[0]]);

    const b = [{ x: {} }, { x: { a: undefined } }];
    expect(applyQuery(b, { x: { a: undefined } })).toEqual([b[1]]);
  });

  test.concurrent('matches throws on unknown operator', () => {
    expect(() => matches({ x: 1 }, { $unknown: 1 })).toThrow(/unknown query operator/);
  });

  test.concurrent('$regex complexity guard ignores escaped quantifiers and character classes', () => {
    const docs = [{ name: 'a+a+' }, { name: 'abc' }];
    expect(applyQuery(docs, { name: { $regex: '^(a\\+)+$' } })).toEqual([docs[0]]);

    const classDocs = [{ name: 'abc' }, { name: '123' }];
    expect(applyQuery(classDocs, { name: { $regex: '^([a-z+])+$' } })).toEqual([classDocs[0]]);
  });

  test.concurrent('$regex complexity guard detects nested quantified groups and quantified alternation', () => {
    const docs = [{ name: 'aaaa' }];
    expect(applyQuery(docs, { name: { $regex: '^((a+))+$' } })).toEqual([]);
    expect(applyQuery(docs, { name: { $regex: '^(a|aa)+$' } })).toEqual([]);
  });

  test.concurrent('$regex complexity guard handles lookaround group prefixes', () => {
    const docs = [{ name: 'aaa' }];
    expect(applyQuery(docs, { name: { $regex: '^(?=a)a+$' } })).toEqual([docs[0]]);
    expect(applyQuery(docs, { name: { $regex: '^a(?<=a)a+$' } })).toEqual([docs[0]]);
  });


  test.concurrent('$regex complexity guard covers brace quantifiers', () => {
    const docs = [{ name: 'aaaa' }, { name: 'aa' }, { name: 'a{,2}' }];

    // Bounded and unbounded brace quantifiers are recognized after a group.
    expect(applyQuery(docs, { name: { $regex: '^(a+){2,4}$' } })).toEqual([]);
    expect(applyQuery(docs, { name: { $regex: '^(a+){2,}$' } })).toEqual([]);

    // A valid quantifier without a quantified group is allowed.
    expect(applyQuery(docs, { name: { $regex: '^a{2,4}$' } })).toEqual([docs[0], docs[1]]);

    // An invalid quantifier-shaped sequence does not match the quantifier parser.
    expect(applyQuery(docs, { name: { $regex: '^a{,2}$' } })).toEqual([docs[2]]);
  });

  test.concurrent('field paths never resolve through the prototype chain', () => {
    const docs = [{ name: 'abc', meta: { size: 3 } }];

    expect(applyQuery(docs, { constructor: { $exists: true } })).toEqual([]);
    expect(applyQuery(docs, { 'name.length': 3 })).toEqual([]);
    expect(applyQuery(docs, { 'name.0': 'a' })).toEqual([]);
    expect(applyQuery(docs, { 'meta.constructor': { $exists: true } })).toEqual([]);
    expect(applyQuery(docs, { 'meta.toString': { $exists: true } })).toEqual([]);

    // Own properties keep matching normally.
    expect(applyQuery(docs, { 'name.length': { $exists: false } })).toEqual(docs);
    expect(applyQuery(docs, { 'meta.size': 3 })).toEqual(docs);
  });

  test.concurrent('indexing a prototype-chain path does not crash and matches nothing', () => {
    const docs = [{ name: 'abc' }, { meta: {} }];
    const indexManager = new IndexManager(docs);
    indexManager.createIndex({ 'name.length': 1 });
    indexManager.createIndex({ 'meta.constructor': 1 });

    expect(applyQuery(docs, { 'name.length': 3 }, { indexManager })).toEqual([]);
    expect(applyQuery(docs, { 'meta.constructor': { $exists: true } }, { indexManager })).toEqual([]);
    expect(applyQuery(docs, { name: 'abc' }, { indexManager })).toEqual([docs[0]]);
  });

  test.concurrent('null equality class covers missing, undefined and null for $ne, $in and $nin', () => {
    const a = [{ v: null }, { v: undefined }, {}, { v: 1 }];
    expect(applyQuery(a, { v: null })).toEqual([a[0], a[1], a[2]]);
    expect(applyQuery(a, { v: undefined })).toEqual([a[0], a[1], a[2]]);
    expect(applyQuery(a, { v: { $ne: null } })).toEqual([a[3]]);
    expect(applyQuery(a, { v: { $in: [null, 1] } })).toEqual(a);
    expect(applyQuery(a, { v: { $nin: [null] } })).toEqual([a[3]]);
    expect(applyQuery(a, { v: { $eq: null } })).toEqual([a[0], a[1], a[2]]);
  });

  test.concurrent('null equality extends to array elements', () => {
    const a = [{ v: [1, null] }, { v: [1] }];
    expect(applyQuery(a, { v: null })).toEqual([a[0]]);
    expect(applyQuery(a, { v: { $in: [null] } })).toEqual([a[0]]);
    expect(applyQuery(a, { v: { $ne: null } })).toEqual([a[1]]);
  });

  test.concurrent('array fields match by whole array or any single element', () => {
    const a = [{ tags: ['a', 'b'] }, { tags: ['b'] }, { tags: 'b' }, { tags: ['c'] }, { scores: [80, 85] }];
    expect(applyQuery(a, { tags: 'b' })).toEqual([a[0], a[1], a[2]]);
    expect(applyQuery(a, { tags: ['a', 'b'] })).toEqual([a[0]]);
    expect(applyQuery(a, { tags: { $eq: 'b' } })).toEqual([a[0], a[1], a[2]]);
    expect(applyQuery(a, { tags: { $ne: 'b' } })).toEqual([a[3], a[4]]);
    expect(applyQuery(a, { scores: 80 })).toEqual([a[4]]);
  });

  test.concurrent('$exists distinguishes present null from missing field', () => {
    const a = [{ v: null }, {}];
    expect(applyQuery(a, { v: { $exists: true } })).toEqual([a[0]]);
    expect(applyQuery(a, { v: { $exists: false } })).toEqual([a[1]]);
  });

  test.concurrent('range operators match array elements like equality', () => {
    const a = [{ scores: [80, 20] }, { scores: [10] }, { scores: 30 }, { scores: ['x', 5] }];
    expect(applyQuery(a, { scores: { $gte: 50 } })).toEqual([a[0]]);
    expect(applyQuery(a, { scores: { $lt: 25 } })).toEqual([a[0], a[1], a[3]]);
    expect(applyQuery(a, { scores: { $gt: 'a' } })).toEqual([a[3]]);
  });

  test.concurrent('$elemMatch matches scalar elements against operator conditions', () => {
    const a = [{ results: [82, 86] }, { results: [79, 90] }, { results: [70] }];
    expect(applyQuery(a, { results: { $elemMatch: { $gte: 80, $lt: 85 } } })).toEqual([a[0]]);
    expect(applyQuery(a, { results: { $elemMatch: { $gte: 95 } } })).toEqual([]);
  });

  test.concurrent('$elemMatch supports logical operators over elements', () => {
    const a = [
      { items: [{ price: 10, qty: 2 }, { price: 5, qty: 9 }] },
      { items: [{ price: 5, qty: 9 }] },
      { items: [{ price: 10, qty: 9 }] },
    ];
    expect(applyQuery(a, { items: { $elemMatch: { $and: [{ price: 10 }, { qty: { $lt: 5 } }] } } })).toEqual([a[0]]);
    expect(applyQuery(a, { items: { $elemMatch: { $or: [{ price: 10 }, { qty: 2 }] } } })).toEqual([a[0], a[2]]);
    expect(applyQuery(a, { items: { $elemMatch: { $nor: [{ price: 10 }, { qty: 2 }] } } })).toEqual([a[0], a[1]]);
    expect(applyQuery(a, { items: { $elemMatch: { $not: { price: 10 } } } })).toEqual([a[0], a[1]]);
  });

  test.concurrent('$elemMatch supports $regex with $options', () => {
    const a = [{ names: ['Alice', 'bob'] }];
    expect(applyQuery(a, { names: { $elemMatch: { $regex: '^a', $options: 'i' } } })).toEqual([a[0]]);
    expect(applyQuery(a, { names: { $elemMatch: { $regex: '^a' } } })).toEqual([]);
  });

  test.concurrent('$elemMatch malformed logical clauses match nothing', () => {
    const a = [{ items: [{ price: 1 }] }];
    expect(applyQuery(a, { items: { $elemMatch: { $and: { price: 1 } } } })).toEqual([]);
    expect(applyQuery(a, { items: { $elemMatch: { $or: 'price' } } })).toEqual([]);
    expect(applyQuery(a, { items: { $elemMatch: { $not: 'price' } } })).toEqual([]);
    expect(applyQuery(a, { items: { $elemMatch: { $nor: [{ price: 1 }, 'x'] } } })).toEqual([]);
  });

  test.concurrent('$elemMatch validates operators inside logical clauses', () => {
    expect(() => applyQuery([], { items: { $elemMatch: { $unknown: 1 } } })).toThrow(/unknown query operator/);
    expect(() => applyQuery([], { items: { $elemMatch: { $or: [{ price: { $unknown: 1 } }] } } }))
      .toThrow(/unknown query operator/);
    expect(() => applyQuery([], { items: { $elemMatch: { $and: [{ price: { $unknown: 1 } }] } } }))
      .toThrow(/unknown query operator/);
    expect(() => applyQuery([], { items: { $elemMatch: { $nor: [{ price: { $unknown: 1 } }] } } }))
      .toThrow(/unknown query operator/);
    expect(() => applyQuery([], { items: { $elemMatch: { $not: { price: { $unknown: 1 } } } } }))
      .toThrow(/unknown query operator/);
  });

  test.concurrent('$elemMatch field conditions resolve dotted paths', () => {
    const a = [{ items: [{ meta: { score: 9 } }, { meta: { score: 1 } }] }];
    expect(applyQuery(a, { items: { $elemMatch: { 'meta.score': { $gte: 5 } } } })).toEqual([a[0]]);
  });
});
