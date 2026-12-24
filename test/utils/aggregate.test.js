import Qar from '../../src/qar.js';
import { aggregate } from '../../src/utils/aggregate.js';
import { projectCollection } from '../../src/utils/projection.js';

describe('aggregation helpers', () => {
  const products = new Qar([
    { id: 1, category: 'electronics', price: 100 },
    { id: 2, category: 'clothing', price: 30 },
    { id: 3, category: 'electronics', price: 200 },
    { id: 4, category: 'books', price: 15 },
  ]);

  test('distinct categories', () => {
    const cats = products.distinct('category');
    expect(Array.isArray(cats)).toBe(true);
    expect(cats.sort()).toEqual(['books', 'clothing', 'electronics'].sort());
  });

  test('group by category count via $sum', () => {
    const res = products.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]);
    // convert to map for easier assertions
    const map = {};
    for (const r of res) map[r._id] = r.count;
    expect(map['electronics']).toBe(2);
    expect(map['clothing']).toBe(1);
    expect(map['books']).toBe(1);
  });

  test('aggregate with $match + $group', () => {
    const res = products.aggregate([
      { $match: { price: { $gt: 50 } } },
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]);
    const map = {};
    for (const r of res) map[r._id] = r.count;
    expect(map['electronics']).toBe(2);
    expect(map['clothing']).toBeUndefined();
  });
});

describe('aggregate extended', () => {
  const items = new Qar([
    { id: 1, tags: ['a', 'b'], cat: 'x', val: 10 },
    { id: 2, tags: ['b', 'c'], cat: 'x', val: 20 },
    { id: 3, tags: ['a'], cat: 'y', val: 5 },
  ]);

  test('$unwind then $group $sum', () => {
    const res = items.aggregate([
      { $unwind: '$tags' },
      { $group: { _id: '$tags', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
    const map = {};
    for (const r of res) map[r._id] = r.count;
    expect(map['a']).toBe(2);
    expect(map['b']).toBe(2);
    expect(map['c']).toBe(1);
  });

  test('$group $avg $max $min $first $last', () => {
    const res = items.aggregate([
      {
        $group: {
          _id: '$cat',
          avgVal: { $avg: '$val' },
          maxVal: { $max: '$val' },
          minVal: { $min: '$val' },
          firstId: { $first: '$id' },
          lastId: { $last: '$id' },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    const map = {};
    for (const r of res) map[r._id] = r;
    expect(map['x'].avgVal).toBe(15);
    expect(map['x'].maxVal).toBe(20);
    expect(map['x'].minVal).toBe(10);
    expect(map['x'].firstId).toBe(1);
    expect(map['x'].lastId).toBe(2);
  });

  test('$group $min/$max use the BSON type order for mixed values', () => {
    const mixed = new Qar([
      { g: 1, v: 'abc' },
      { g: 1, v: 10 },
      { g: 1, v: true },
    ]);
    const res = mixed.aggregate([{ $group: { _id: '$g', lo: { $min: '$v' }, hi: { $max: '$v' } } }]);
    expect(res[0].lo).toBe(10);
    expect(res[0].hi).toBe(true);
  });

  test('$project expressions and $limit', () => {
    const res = items.aggregate([{ $project: { id: 1, doubled: { $multiply: ['$val', 2] } } }, { $limit: 2 }]);
    expect(res.length).toBe(2);
    expect(res[0]).toHaveProperty('doubled');
  });

  test('project supports string field references in include mode', () => {
    const docs = new Qar([{ id: 1, name: 'a', tags: ['x'] }]);
    const res = docs.aggregate([{ $project: { id: 1, tagRef: '$tags' } }]);
    expect(res.length).toBe(1);
    expect(res[0].tagRef).toEqual(['x']);
  });

  test('project cannot mix exclusion with computed inclusion like MongoDB', () => {
    const docs = new Qar([{ id: 1, name: 'b', tags: ['y'], val: 2 }]);
    // MongoDB rejects mixing an exclusion into an inclusion $project.
    expect(() => docs.aggregate([{ $project: { val: 0, tagRef: '$tags' } }])).toThrow(
      /cannot exclude field "val"/,
    );
    // Pure exclusion with a computed value is not a thing: exclusion $project keeps
    // every field except the excluded ones.
    const res = docs.aggregate([{ $project: { val: 0 } }]);
    expect(res).toEqual([{ id: 1, name: 'b', tags: ['y'] }]);
  });

  test('unwind preserveNull and group with object _id and null _id', () => {
    const docs = new Qar([{ id: 1, cat: 'a' }, { id: 2 }]);

    // unwind non-array with preserveNull keeps each doc and omits the missing field
    const unwound = docs.aggregate([{ $unwind: { path: '$tags', preserveNullAndEmptyArrays: true } }]);
    expect(Array.isArray(unwound)).toBe(true);
    expect(unwound).toHaveLength(2);
    expect(unwound.every((d) => !Object.prototype.hasOwnProperty.call(d, 'tags'))).toBe(true);

    // group with object _id should produce distinct groups for distinct evaluated object keys
    const g1 = new Qar([
      { id: 1, x: 1 },
      { id: 2, x: 1 },
      { id: 3, x: 2 },
    ]);
    const resObjId = g1.aggregate([{ $group: { _id: { x: '$x' }, count: { $sum: 1 } } }]);
    expect(resObjId).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ _id: { x: 1 }, count: 2 }),
        expect.objectContaining({ _id: { x: 2 }, count: 1 }),
      ]),
    );
    expect(resObjId.length).toBe(2);

    // group with _id null should produce single group
    const gNull = g1.aggregate([{ $group: { _id: null, total: { $sum: '$x' } } }]);
    expect(gNull.length).toBe(1);
  });

  test('unknown group accumulators throw like MongoDB', () => {
    const data = new Qar([{ a: 1 }, { a: 2 }]);
    expect(() => data.aggregate([{ $group: { _id: null, weird: { $unknown: '$a' } } }])).toThrow(
      /unknown group accumulator: \$unknown/,
    );
    // Non-object accumulator specs throw too (typo safety).
    expect(() => data.aggregate([{ $group: { _id: null, n: '$a' } }])).toThrow(/invalid \$group accumulator for "n"/);
    expect(() => data.aggregate([{ $group: { _id: null, n: 1 } }])).toThrow(/invalid \$group accumulator for "n"/);
    // A missing _id is rejected, like MongoDB.
    expect(() => data.aggregate([{ $group: { n: { $sum: 1 } } }])).toThrow(/_id is required/);
    // A non-object or null $group spec is rejected.
    expect(() => data.aggregate([{ $group: null }])).toThrow(/invalid \$group spec/);
    // An accumulator must contain exactly one operator.
    expect(() => data.aggregate([{ $group: { _id: null, n: { $sum: '$a', $avg: '$a' } } }])).toThrow(
      /invalid \$group accumulator for "n"/,
    );
  });

  test('$addToSet and $count accumulators work like MongoDB', () => {
    const data = new Qar([
      { k: 'a', v: 1 },
      { k: 'a', v: 2 },
      { k: 'a', v: 1 },
      { k: 'b' },
      { k: 'b', v: 3 },
    ]);
    const res = data.aggregate([{ $group: { _id: '$k', set: { $addToSet: '$v' }, n: { $count: {} } } }]);
    expect(res).toStrictEqual([
      { _id: 'a', set: [1, 2], n: 3 },
      { _id: 'b', set: [3], n: 2 },
    ]);
    // Objects dedupe by deep equality, keeping first-seen order.
    const objRes = new Qar([
      { k: 'g', o: { a: 1 } },
      { k: 'g', o: { a: 1 } },
      { k: 'g', o: { a: 2 } },
    ]).aggregate([{ $group: { _id: '$k', set: { $addToSet: '$o' } } }]);
    expect(objRes).toStrictEqual([{ _id: 'g', set: [{ a: 1 }, { a: 2 }] }]);
    // $count requires an empty object operand.
    expect(() => new Qar([{ a: 1 }]).aggregate([{ $group: { _id: null, n: { $count: 1 } } }])).toThrow(/\$count/);
  });

  test('unwind getPath variants and empty spec rejection, sort null, project exclusion with expressions', () => {
    const docs = new Qar([
      { id: 1, tags: ['x', 'y'], val: 2 },
      { id: 2, val: 3 },
    ]);

    // unwind with object path field
    const unwound1 = docs.aggregate([{ $unwind: { path: '$tags' } }]);
    expect(Array.isArray(unwound1)).toBe(true);
    // unwind with $path property
    const unwound2 = docs.aggregate([{ $unwind: { $path: '$tags' } }]);
    expect(unwound2.length).toBeGreaterThanOrEqual(1);
    // unwind with 'field' property
    const unwound3 = docs.aggregate([{ $unwind: { field: '$tags' } }]);
    expect(unwound3.length).toBeGreaterThanOrEqual(1);

    // unwind with empty object spec is rejected
    expect(() => docs.aggregate([{ $unwind: {} }])).toThrow(/invalid \$unwind spec/);

    // sort with a non-object spec is rejected, like MongoDB (15973), and so is
    // an empty sort spec (15976)
    expect(() => docs.aggregate([{ $sort: null }])).toThrow(/the \$sort key specification must be an object/);
    expect(() => docs.aggregate([{ $sort: {} }])).toThrow(/\$sort stage must have at least one sort key/);

    // projection exclusion mode deletes only the excluded fields; mixing an
    // exclusion with a computed value throws, like MongoDB
    const proj = docs.aggregate([{ $project: { val: 0 } }]);
    expect(proj.every((p) => p.val === undefined)).toBe(true);
    expect(proj).toEqual([
      { id: 1, tags: ['x', 'y'] },
      { id: 2 },
    ]);
    expect(() => docs.aggregate([{ $project: { val: 0, doubled: { $multiply: ['$val', 2] } } }])).toThrow(
      /cannot exclude field "val"/,
    );
  });

  test('unwind string shorthand and unknown pipeline stage', () => {
    const docs = new Qar([{ id: 1, tags: ['a'] }, { id: 2 }]);
    const s1 = docs.aggregate([{ $unwind: '$tags' }]);
    expect(Array.isArray(s1)).toBe(true);

    // unknown stages are rejected instead of silently ignored
    expect(() => docs.aggregate([{ $foo: { a: 1 } }])).toThrow(/unknown pipeline stage/);
  });

  test('group with numeric literal _id', () => {
    const g = new Qar([{ a: 1 }, { a: 2 }]);
    const res = g.aggregate([{ $group: { _id: 1, total: { $sum: '$a' } } }]);
    expect(res.length).toBe(1);
    expect(res[0].total).toBe(3);
  });

  test('group $push, $avg numeric literal and $sum with expression', () => {
    const data = new Qar([
      { k: 'a', v: 1 },
      { k: 'a', v: 2 },
      { k: 'b', v: 3 },
    ]);
    const resPush = data.aggregate([{ $group: { _id: '$k', vals: { $push: '$v' } } }]);
    expect(resPush.some((r) => Array.isArray(r.vals))).toBe(true);

    // avg with numeric literal
    const resAvg = data.aggregate([{ $group: { _id: '$k', litAvg: { $avg: 5 } } }]);
    expect(resAvg.length).toBeGreaterThan(0);

    // sum with expression object
    const resSumExpr = data.aggregate([{ $group: { _id: null, total: { $sum: { $multiply: ['$v', 2] } } } }]);
    expect(resSumExpr[0].total).toBe((1 + 2 + 3) * 2);
  });

  test('sort descending, project non-object spec, limit with invalid n and aggregate direct call', () => {
    const data = new Qar([{ id: 1 }, { id: 3 }, { id: 2 }]);
    const sortedDesc = data.aggregate([{ $sort: { id: -1 } }]);
    expect(sortedDesc[0].id).toBe(3);

    // Invalid sort directions are rejected like MongoDB (sort_pattern.cpp, 15975).
    expect(() => data.aggregate([{ $sort: { id: 2 } }])).toThrow(
      /\$sort key ordering must be 1 \(for ascending\) or -1 \(for descending\)/,
    );

    // A non-object $project spec is rejected, like MongoDB (15969), instead of
    // being treated as "keep everything".
    expect(() => data.aggregate([{ $project: null }])).toThrow(/\$project specification must be an object/);

    // @ts-ignore
    const lim = data.aggregate([{ $limit: 'nope' }]);
    expect(lim.length).toBe(0);

    // call aggregate util directly with non-array docs
    const direct = aggregate(null, [{ $project: { id: 1 } }]);
    expect(Array.isArray(direct)).toBe(true);
    expect(direct.length).toBe(0);
  });

  test('group with expression-valued accumulators ($push/$max/$min/$first/$last)', () => {
    const data = new Qar([
      { k: 'a', v: 1 },
      { k: 'a', v: 5 },
      { k: 'b', v: 2 },
    ]);

    const res = data.aggregate([
      {
        $group: {
          _id: '$k',
          pushed: { $push: { $multiply: ['$v', 2] } },
          maxExpr: { $max: { $multiply: ['$v', 2] } },
          minExpr: { $min: { $multiply: ['$v', 2] } },
          firstExpr: { $first: { $add: ['$v', 1] } },
          lastExpr: { $last: { $add: ['$v', 1] } },
        },
      },
    ]);

    expect(res.some((r) => Array.isArray(r.pushed))).toBe(true);
    const a = res.find((r) => r._id === 'a');
    expect(a.maxExpr).toBe(10);
    expect(a.minExpr).toBe(2);
    expect(a.firstExpr).toBe(2);
    expect(a.lastExpr).toBe(6);
  });

  test('unwind handles null document and numeric/unknown getPath forms', () => {
    const docs = new Qar([null, {}]);
    // use nested path so reduce callback is invoked (parts.slice(0,-1) non-empty)
    const res = docs.aggregate([{ $unwind: { path: '$a.b', preserveNullAndEmptyArrays: true } }]);
    // should include the null copy for the first element
    expect(res.some((r) => r === null)).toBe(true);

    // numeric spec is rejected
    // @ts-ignore
    expect(() => docs.aggregate([{ $unwind: 5 }])).toThrow(/invalid \$unwind spec/);
  });

  test('group $avg with missing field yields null result (cnt === 0)', () => {
    const data = new Qar([{ k: 'a' }, { k: 'a' }]);
    const res = data.aggregate([{ $group: { _id: '$k', avgMissing: { $avg: '$missing' } } }]);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].avgMissing).toBeNull();
  });

  test('$avg with expression object computes correctly', () => {
    const data = new Qar([
      { k: 'x', v: 1 },
      { k: 'x', v: 3 },
    ]);
    const res = data.aggregate([{ $group: { _id: '$k', exprAvg: { $avg: { $multiply: ['$v', 2] } } } }]);
    expect(res.length).toBe(1);
    expect(res[0].exprAvg).toBe((1 * 2 + 3 * 2) / 2);
  });

  test('$avg ignores non-numeric values instead of coercing them to zero', () => {
    const res = aggregate(
      [
        { k: 'a', v: 10 },
        { k: 'a', v: null },
        { k: 'a', v: '' },
        { k: 'a', v: '30' },
        { k: 'a', v: false },
        { k: 'a', v: NaN },
        { k: 'a', v: 20 },
      ],
      [{ $group: { _id: '$k', avg: { $avg: '$v' }, total: { $sum: '$v' } } }],
    );
    expect(res[0].avg).toBe(15);
    expect(res[0].total).toBe(30);
  });

  test('$first and $last return null for missing and undefined values like MongoDB', () => {
    const res = aggregate(
      [
        { k: 'explicit', v: undefined, id: 1 },
        { k: 'explicit', v: 5, id: 2 },
        { k: 'missing', id: 3 },
        { k: 'missing', v: 7, id: 4 },
      ],
      [{ $group: { _id: '$k', first: { $first: '$v' }, last: { $last: '$v' } } }],
    );
    // 'explicit': first document has an undefined value → null; last document has v=5.
    // 'missing': only the last document has a value → first is null, last is 7.
    expect(res).toStrictEqual([
      { _id: 'explicit', first: null, last: 5 },
      { _id: 'missing', first: null, last: 7 },
    ]);
  });

  test('$min and $max ignore null and missing values like MongoDB', () => {
    const res = aggregate(
      [
        { k: 'mixed', v: 5 },
        { k: 'mixed', v: null },
        { k: 'mixed' },
        { k: 'null-only', v: null },
        { k: 'null-only' },
        { k: 'max-null', v: null },
        { k: 'max-null', v: 3 },
      ],
      [{ $group: { _id: '$k', lo: { $min: '$v' }, hi: { $max: '$v' } } }],
    );
    expect(res).toStrictEqual([
      { _id: 'mixed', lo: 5, hi: 5 },
      { _id: 'null-only', lo: null, hi: null },
      { _id: 'max-null', lo: 3, hi: 3 },
    ]);
  });

  test('$push and $addToSet ignore missing values like MongoDB', () => {
    const res = aggregate(
      [
        { k: 'a', v: 1 },
        { k: 'a' },
        { k: 'a', v: null },
      ],
      [{ $group: { _id: '$k', pushed: { $push: '$v' }, set: { $addToSet: '$v' } } }],
    );
    // Missing values are skipped; explicit null values are kept.
    expect(res).toStrictEqual([{ _id: 'a', pushed: [1, null], set: [1, null] }]);
  });

  test('sort comparator returns 0 for equal keys', () => {
    const data = new Qar([{ id: 1 }, { id: 1 }]);
    const res = data.aggregate([{ $sort: { id: 1 } }]);
    expect(res.length).toBe(2);
  });

  test('unwind rejects null, empty and non-string paths', () => {
    const docs = new Qar([{ id: 1, tags: ['a'] }, { id: 2 }]);
    expect(() => docs.aggregate([{ $unwind: null }])).toThrow(/invalid \$unwind spec/);
    // @ts-ignore
    expect(() => docs.aggregate([{ $unwind: 0 }])).toThrow(/invalid \$unwind spec/);
    expect(() => docs.aggregate([{ $unwind: '' }])).toThrow(/invalid \$unwind spec/);
    expect(() => docs.aggregate([{ $unwind: '$' }])).toThrow(/invalid \$unwind spec/);
    // @ts-ignore
    expect(() => docs.aggregate([{ $unwind: { path: 5 } }])).toThrow(/invalid \$unwind spec/);
  });

  test('group by object _id creates separate groups via JSON.stringify', () => {
    const data = new Qar([{ x: { a: 1 } }, { x: { a: 2 } }, { x: { a: 1 } }]);
    const res = data.aggregate([{ $group: { _id: '$x', count: { $sum: 1 } } }]);
    // expect groups for {a:1} and {a:2}
    const map = {};
    for (const r of res) map[JSON.stringify(r._id)] = r.count;
    expect(map[JSON.stringify({ a: 1 })]).toBe(2);
    expect(map[JSON.stringify({ a: 2 })]).toBe(1);
  });

  test('sort handles va==null && vb==null, va==null and vb==null branches', () => {
    // @ts-ignore
    const docs = new Qar([{ id: 1 }, { id: 2 }]);
    // both missing key
    const bothMissing = new Qar([{}, {}]).aggregate([{ $sort: { z: 1 } }]);
    expect(bothMissing.length).toBe(2);

    // one missing, one present
    const mixed = new Qar([{ id: 1 }, {}]).aggregate([{ $sort: { id: 1 } }]);
    expect(mixed.length).toBe(2);
  });

  test('unwind accepts non-$ string shorthand', () => {
    const docs = new Qar([{ tags: ['a', 'b'] }, { tags: ['c'] }]);
    const res = docs.aggregate([{ $unwind: 'tags' }]);
    expect(res.length).toBe(3);
  });

  test('$sum ignores non-numeric values', () => {
    const data = new Qar([
      { k: 'x' },
      { k: 'x', v: 'not-a-number' },
      { k: 'x', v: '5' },
      { k: 'x', v: null },
      { k: 'x', v: true },
    ]);
    const res = data.aggregate([{ $group: { _id: '$k', total: { $sum: '$v' } } }]);
    expect(res.length).toBe(1);
    expect(res[0].total).toBe(0);
  });

  test('sort returns 1*dir when vb is null', () => {
    const data = new Qar([{}, { id: 2 }]);
    const res = data.aggregate([{ $sort: { id: 1 } }]);
    expect(res.length).toBe(2);
  });

  test('unwind preserveNull omits empty nested array field like MongoDB', () => {
    const docs = new Qar([{ id: 1, meta: { tags: [] } }]);
    const res = docs.aggregate([{ $unwind: { path: '$meta.tags', preserveNullAndEmptyArrays: true } }]);
    expect(res).toEqual([{ id: 1, meta: {} }]);
  });

  test('unwind does not partially write through an unsafe path segment', () => {
    const doc = { a: { constructor: { b: [1, 2] } } };
    const res = new Qar([doc]).aggregate([{ $unwind: '$a.constructor.b' }]);
    expect(res).toEqual([doc, doc]);
    expect(Object.prototype.hasOwnProperty.call(res[0].a, 'b')).toBe(false);
  });

  test('aggregate $project builds nested output from dotted include path', () => {
    const docs = [{ profile: { name: 'Anna' } }];

    const res = aggregate(docs, [{ $project: { 'profile.name': 1 } }]);

    expect(res).toEqual([{ profile: { name: 'Anna' } }]);
  });

  test('aggregate $project builds nested aliased output from source path', () => {
    const docs = [{ user: { name: 'Anna', city: 'BP' } }];

    const res = aggregate(docs, [
      {
        $project: {
          'profile.name': '$user.name',
          'profile.city': '$user.city',
        },
      },
    ]);

    expect(res).toEqual([{ profile: { name: 'Anna', city: 'BP' } }]);
  });

  test('aggregate $project builds nested computed output', () => {
    const docs = [{ price: 10, tax: 2 }];

    const res = aggregate(docs, [
      {
        $project: {
          'stats.total': { $add: ['$price', '$tax'] },
        },
      },
    ]);

    expect(res).toEqual([{ stats: { total: 12 } }]);
  });

  test('aggregate $project exclusion removes top-level field', () => {
    const res = aggregate([{ a: 1, b: 2 }], [{ $project: { b: 0 } }]);
    expect(res).toEqual([{ a: 1 }]);
  });

  test('aggregate $project exclusion removes nested field', () => {
    const res = aggregate([{ meta: { x: 1, y: 2 }, a: 1 }], [{ $project: { 'meta.x': 0 } }]);
    expect(res).toEqual([{ meta: { y: 2 }, a: 1 }]);
  });

  test('aggregate $project exclusion deep-copies values, so the source stays untouched', () => {
    const src = [{ meta: { x: 1, y: 2 }, a: 1 }];
    const res = aggregate(src, [{ $project: { 'meta.x': 0 } }]);
    expect(res).toEqual([{ meta: { y: 2 }, a: 1 }]);
    // The exclusion must not reach the source through shared references.
    expect(src).toEqual([{ meta: { x: 1, y: 2 }, a: 1 }]);
  });

  test('aggregate $project exclusion keeps a own __proto__ field without prototype swap', () => {
    const docs = [JSON.parse('{"name":"x","__proto__":{"polluted":true}}')];
    const res = aggregate(docs, [{ $project: { name: 0 } }]);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(res.length).toBe(1);
    expect(Object.getPrototypeOf(res[0])).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(res[0], '__proto__')).toBe(true);
  });

  test('aggregate $project exclusion breaks on null parent path', () => {
    const res = aggregate([{ a: null, keep: 1 }], [{ $project: { 'a.b.c': 0 } }]);
    expect(res).toEqual([{ a: null, keep: 1 }]);
  });

  test('setByPath rejects __proto__ intermediate and last key', () => {
    const res = aggregate([{}], [{ $project: { '__proto__.polluted': 1 } }]);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(res).toEqual([{}]);
    const res2 = aggregate([{ x: 1 }], [{ $project: { 'x.__proto__': 1 } }]);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(res2).toEqual([{}]);
  });

  test('setByPath rejects __proto__ in intermediate key via expression', () => {
    const res = aggregate([{ name: 'test' }], [{ $project: { '__proto__.x': { $toString: '$name' } } }]);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'x')).toBe(false);
    expect(res).toEqual([{}]);
  });

  test('$skip stage skips N documents', () => {
    const data = new Qar([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]);
    const res = data.aggregate([{ $skip: 2 }, { $limit: 2 }]);
    expect(res.length).toBe(2);
    expect(res[0].id).toBe(3);
    expect(res[1].id).toBe(4);
  });

  test('$skip handles string and zero', () => {
    const data = new Qar([{ id: 1 }, { id: 2 }]);
    expect(data.aggregate([{ $skip: '1' }])[0].id).toBe(2);
    expect(data.aggregate([{ $skip: 0 }]).length).toBe(2);
    expect(data.aggregate([{ $skip: -5 }]).length).toBe(2);
  });

  test('$lookup stage performs left join', () => {
    const orders = new Qar([
      { orderId: 1, userId: 10 },
      { orderId: 2, userId: 20 },
    ]);
    const users = new Qar([
      { _id: 10, name: 'Alice' },
      { _id: 20, name: 'Bob' },
    ]);
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    expect(res.length).toBe(2);
    expect(res[0].user).toEqual([{ _id: 10, name: 'Alice' }]);
    expect(res[1].user).toEqual([{ _id: 20, name: 'Bob' }]);
  });

  test('$lookup with array as from', () => {
    const orders = new Qar([{ orderId: 1, userId: 10 }]);
    const users = [{ _id: 10, name: 'Alice' }];
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    expect(res[0].user).toEqual([{ _id: 10, name: 'Alice' }]);
  });

  test('$lookup with missing local field returns empty array', () => {
    const orders = new Qar([{ orderId: 1 }]);
    const users = new Qar([{ _id: 10, name: 'Alice' }]);
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    expect(res[0].user).toEqual([]);
  });

  test('$lookup resolves dotted localField and foreignField paths', () => {
    const orders = new Qar([{ id: 1, customer: { ref: { userId: 10 } } }]);
    const profiles = [{ profile: { id: 10 }, name: 'Alice' }];
    const res = orders.aggregate([
      { $lookup: { from: profiles, localField: 'customer.ref.userId', foreignField: 'profile.id', as: 'owner' } },
    ]);
    expect(res[0].owner).toEqual([{ profile: { id: 10 }, name: 'Alice' }]);
  });

  test('$lookup matches documents and arrays structurally', () => {
    const orders = new Qar([
      { id: 1, key: { a: 1, b: [2, 3] } },
      { id: 2, key: { b: [2, 3], a: 1 } },
      { id: 3, key: [] },
    ]);
    const targets = [
      { _id: { b: [2, 3], a: 1 }, label: 'match' },
      { _id: [], label: 'empty' },
    ];
    const res = orders.aggregate([{ $lookup: { from: targets, localField: 'key', foreignField: '_id', as: 'hit' } }]);
    expect(res[0].hit).toEqual([{ _id: { b: [2, 3], a: 1 }, label: 'match' }]);
    expect(res[1].hit).toEqual([{ _id: { b: [2, 3], a: 1 }, label: 'match' }]);
    expect(res[2].hit).toEqual([{ _id: [], label: 'empty' }]);
  });

  test('$lookup does not match different primitive types', () => {
    const orders = new Qar([{ id: 1, key: 1 }]);
    const targets = [{ _id: '1', label: 'string' }];
    const res = orders.aggregate([{ $lookup: { from: targets, localField: 'key', foreignField: '_id', as: 'hit' } }]);
    expect(res[0].hit).toEqual([]);
  });

  test('$lookup rejects invalid specs', () => {
    const orders = new Qar([{ orderId: 1, userId: 10 }]);
    const users = new Qar([{ _id: 10, name: 'Alice' }]);
    const invalidSpecs = [
      null,
      { from: users },
      { from: users, localField: 'userId', foreignField: '_id' },
      { from: users, localField: 'userId', as: 'user' },
      { from: users, foreignField: '_id', as: 'user' },
      { from: users, localField: '', foreignField: '_id', as: 'user' },
      { from: users, localField: 'userId', foreignField: '', as: 'user' },
      { from: users, localField: 'userId', foreignField: '_id', as: '' },
      { from: {}, localField: 'userId', foreignField: '_id', as: 'user' },
      { from: { _items: 'not-an-array' }, localField: 'userId', foreignField: '_id', as: 'user' },
    ];

    for (const spec of invalidSpecs) {
      expect(() => orders.aggregate([{ $lookup: spec }])).toThrow(/invalid \$lookup spec/);
    }
  });

  test('$match-only pipeline returns deep copies', () => {
    const source = [{ id: 1, nested: { v: 1 } }];
    const docs = new Qar(source);
    const res = docs.aggregate([{ $match: { id: 1 } }]);
    res[0].nested.v = 99;
    expect(source[0].nested.v).toBe(1);
  });

  test('$lookup with Qar instance uses _items', () => {
    const orders = new Qar([{ orderId: 1, userId: 10 }]);
    const users = new Qar([{ _id: 10, name: 'Alice' }]);
    // from is Qar instance, should use users._items
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    expect(res[0].user).toEqual([{ _id: 10, name: 'Alice' }]);
  });

  test('$lookup with missing local field and non-null foreign values returns empty array', () => {
    const orders = new Qar([{ orderId: 1 }]);
    const users = new Qar([{ _id: 10, name: 'Alice' }]);
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    expect(res[0].user).toEqual([]);
  });

  test('$lookup with missing or null foreign values matches like MongoDB', () => {
    const orders = new Qar([{ orderId: 1 }, { orderId: 2, userId: null }]);
    const users = [
      { _id: 10, name: 'NullRef', ref: null },
      { _id: 11, name: 'NoRef' },
    ];
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: 'ref', as: 'u' } }]);
    // Missing local matches null and missing foreign values; explicit null matches too.
    expect(res[0].u).toEqual([{ _id: 10, name: 'NullRef', ref: null }, { _id: 11, name: 'NoRef' }]);
    expect(res[1].u).toEqual([{ _id: 10, name: 'NullRef', ref: null }, { _id: 11, name: 'NoRef' }]);
  });

  test('$lookup array fields match element-wise in both directions like MongoDB', () => {
    const orders = new Qar([
      { id: 1, tags: ['x', 'y'] },
      { id: 2, tag: 'x' },
    ]);
    const targets = [
      { _id: 10, name: 'TagX', keys: ['x'] },
      { _id: 11, name: 'TagY', key: 'y' },
      { _id: 12, name: 'Whole', keys: ['x', 'y'] },
    ];
    // Array localField matches scalar and array foreign fields through elements.
    const res = orders.aggregate([{ $lookup: { from: targets, localField: 'tags', foreignField: 'key', as: 'hit' } }]);
    expect(res[0].hit).toEqual([{ _id: 11, name: 'TagY', key: 'y' }]);
    // Duplicate elements in the local array do not duplicate matches.
    const dupRes = new Qar([{ id: 9, tags: ['x', 'x', 'y'] }]).aggregate([
      { $lookup: { from: [{ _id: 1, name: 'X', key: 'x' }], localField: 'tags', foreignField: 'key', as: 'hit' } },
    ]);
    expect(dupRes[0].hit).toEqual([{ _id: 1, name: 'X', key: 'x' }]);
    // Scalar localField matches array foreign fields through their elements.
    const res2 = orders.aggregate([{ $lookup: { from: targets, localField: 'tag', foreignField: 'keys', as: 'hit' } }]);
    expect(res2[1].hit).toEqual([{ _id: 10, name: 'TagX', keys: ['x'] }, { _id: 12, name: 'Whole', keys: ['x', 'y'] }]);
  });

  test('$lookup dotted as creates a nested output field like MongoDB', () => {
    const orders = new Qar([{ id: 1, userId: 10 }]);
    const users = [{ _id: 10, name: 'Alice' }];
    const res = orders.aggregate([
      { $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'owner.user' } },
    ]);
    expect(res[0]).toEqual({ id: 1, userId: 10, owner: { user: [{ _id: 10, name: 'Alice' }] } });
  });

  test('$project accepts true as an include value and omits missing computed fields', () => {
    const docs = [{ id: 1, name: 'A', nested: { score: 10 } }];
    expect(aggregate(docs, [{ $project: { id: 1, name: true } }])).toEqual([{ id: 1, name: 'A' }]);
    // false excludes, like 0 (pure exclusion projection).
    expect(aggregate(docs, [{ $project: { name: false } }])).toEqual([{ id: 1, nested: { score: 10 } }]);
    // _id may still be excluded from an inclusion projection.
    expect(aggregate(docs, [{ $project: { id: true, name: 1, _id: 0 } }])).toEqual([{ id: 1, name: 'A' }]);
    // A computed field resolving to missing is omitted, like MongoDB's $$REMOVE.
    expect(aggregate(docs, [{ $project: { id: 1, gone: { $cond: [false, '$$REMOVE', '$$REMOVE'] } } }])).toEqual([
      { id: 1 },
    ]);
    // Unsupported values throw instead of being silently dropped.
    expect(() => aggregate(docs, [{ $project: { id: 1, name: 2 } }])).toThrow(/unsupported \$project value/);
    expect(() => aggregate(docs, [{ $project: { id: 'x' } }])).toThrow(/unsupported \$project value/);
    expect(() => aggregate(docs, [{ $project: { id: null } }])).toThrow(/unsupported \$project value/);
  });

  test('$lookup with localValue not in foreignMap returns empty array', () => {
    const orders = new Qar([{ orderId: 1, userId: 999 }]); // userId not in users
    const users = new Qar([{ _id: 10, name: 'Alice' }]);
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    expect(res[0].user).toEqual([]);
  });

  test('$lookup result is a deep copy (mutating joined nested field does not change from collection)', () => {
    const orders = new Qar([{ orderId: 1, userId: 10 }]);
    const users = new Qar([{ _id: 10, name: 'Alice', profile: { age: 30 } }]);
    const res = orders.aggregate([{ $lookup: { from: users, localField: 'userId', foreignField: '_id', as: 'user' } }]);
    // mutate a nested field of the joined document
    res[0].user[0].profile.age = 99;
    // source collection must be unchanged
    expect(users.toArray()[0].profile.age).toBe(30);
  });

  test('$group with object _id of different key order produces a single group', () => {
    const data = new Qar([
      { a: 1, b: 2, v: 10 },
      { b: 2, a: 1, v: 20 },
      { a: 1, b: 3, v: 5 },
    ]);
    const res = data.aggregate([{ $group: { _id: { a: '$a', b: '$b' }, total: { $sum: '$v' } } }]);
    // {a:1,b:2} and {b:2,a:1} are the same group (key order normalized)
    const map = {};
    for (const r of res) map[JSON.stringify(r._id)] = r.total;
    expect(map[JSON.stringify({ a: 1, b: 2 })]).toBe(30);
    expect(map[JSON.stringify({ a: 1, b: 3 })]).toBe(5);
    expect(res.length).toBe(2);
  });

  test('$group with object _id containing nested array normalizes key order', () => {
    const data = new Qar([
      { a: 1, tags: ['x', 'y'], v: 10 },
      { tags: ['x', 'y'], a: 1, v: 20 },
      { a: 1, tags: ['y', 'x'], v: 5 },
    ]);
    // canonicalKey sorts object keys; {a:1,tags:['x','y']} and {tags:['x','y'],a:1}
    // are the same group, but a different array order is a different group.
    const res = data.aggregate([{ $group: { _id: { a: '$a', tags: '$tags' }, total: { $sum: '$v' } } }]);
    const map = {};
    for (const r of res) map[JSON.stringify(r._id)] = r.total;
    expect(map[JSON.stringify({ a: 1, tags: ['x', 'y'] })]).toBe(30);
    expect(map[JSON.stringify({ a: 1, tags: ['y', 'x'] })]).toBe(5);
    expect(res.length).toBe(2);
  });

  test('$group with object _id containing null value groups null separately', () => {
    const data = new Qar([
      { a: 1, tag: null, v: 10 },
      { a: 1, tag: null, v: 20 },
      { a: 1, tag: 'x', v: 5 },
    ]);
    const res = data.aggregate([{ $group: { _id: { a: '$a', tag: '$tag' }, total: { $sum: '$v' } } }]);
    const map = {};
    for (const r of res) map[JSON.stringify(r._id)] = r.total;
    expect(map[JSON.stringify({ a: 1, tag: null })]).toBe(30);
    expect(map[JSON.stringify({ a: 1, tag: 'x' })]).toBe(5);
    expect(res.length).toBe(2);
  });

  test('$group object _id with own __proto__ key is a distinct group', () => {
    // Build an object with __proto__ as an own property (object literal __proto__ key
    // triggers the prototype setter; Object.create(null) avoids that).
    const unsafeObj = Object.create(null);
    unsafeObj.__proto__ = { x: 1 };
    unsafeObj.b = 2;
    expect(Object.keys(unsafeObj).sort()).toEqual(['__proto__', 'b']);
    const data = new Qar([
      { a: 1, nested: unsafeObj, v: 10 },
      { a: 1, nested: { b: 2 }, v: 20 },
    ]);
    // canonicalKey only reads own keys, so the unsafe key still distinguishes the groups.
    const res = data.aggregate([{ $group: { _id: { a: '$a', n: '$nested' }, total: { $sum: '$v' } } }]);
    expect(res.map((r) => r.total).sort((x, y) => x - y)).toEqual([10, 20]);
  });

  test('$group with array _id normalizes element order', () => {
    const data = new Qar([
      { tags: ['x', 'y'], v: 10 },
      { tags: ['y', 'x'], v: 20 },
      { tags: ['x', 'y'], v: 5 },
    ]);
    // canonicalKey encodes arrays element-by-element, so element order is preserved.
    const res = data.aggregate([{ $group: { _id: '$tags', total: { $sum: '$v' } } }]);
    const map = {};
    for (const r of res) map[JSON.stringify(r._id)] = r.total;
    expect(map[JSON.stringify(['x', 'y'])]).toBe(15);
    expect(map[JSON.stringify(['y', 'x'])]).toBe(20);
    expect(res.length).toBe(2);
  });

  test('$group keys keep primitive types and arrays distinct', () => {
    const res = aggregate(
      [
        { k: 1, v: 1 },
        { k: '1', v: 2 },
        { k: true, v: 4 },
        { k: 'true', v: 8 },
        { k: ['a', 'b'], v: 16 },
        { k: 'a,b', v: 32 },
      ],
      [{ $group: { _id: '$k', total: { $sum: '$v' } } }],
    );
    expect(res.length).toBe(6);
    expect(res.map((r) => r.total).sort((a, b) => a - b)).toEqual([1, 2, 4, 8, 16, 32]);
  });

  test('$group groups equal dates by timestamp and keeps them distinct from strings', () => {
    const iso = '2020-01-01T00:00:00.000Z';
    const res = aggregate(
      [
        { k: new Date(iso), v: 1 },
        { k: new Date(iso), v: 2 },
        { k: iso, v: 4 },
      ],
      [{ $group: { _id: '$k', total: { $sum: '$v' } } }],
    );
    expect(res.length).toBe(2);
    expect(res.find((r) => r._id instanceof Date).total).toBe(3);
    expect(res.find((r) => typeof r._id === 'string').total).toBe(4);
  });

  test('$group keeps object groups with undefined values distinct from missing keys', () => {
    const res = aggregate(
      [
        { k: { a: undefined }, v: 1 },
        { k: {}, v: 2 },
      ],
      [{ $group: { _id: '$k', total: { $sum: '$v' } } }],
    );
    expect(res.map((r) => r.total).sort((a, b) => a - b)).toEqual([1, 2]);
  });

  test('$group keys keep undefined, NaN and Infinity distinct from lookalike strings', () => {
    const res = aggregate(
      [
        { k: undefined, v: 1 },
        { k: 'undefined', v: 2 },
        { k: NaN, v: 4 },
        { k: 'NaN', v: 8 },
        { k: Infinity, v: 16 },
        { k: 'Infinity', v: 32 },
        { k: null, v: 64 },
        { k: 'null', v: 128 },
      ],
      [{ $group: { _id: '$k', total: { $sum: '$v' } } }],
    );
    // A missing key groups together with null, like MongoDB.
    expect(res.length).toBe(7);
    const nullGroup = res.find((r) => r._id === null);
    expect(nullGroup.total).toBe(65);
    expect(res.map((r) => r.total).sort((a, b) => a - b)).toEqual([2, 4, 8, 16, 32, 65, 128]);
  });

  test('$group collapses a missing _id field into the null group like MongoDB', () => {
    const res = aggregate(
      [
        { k: null, v: 1 },
        { v: 2 },
        { k: undefined, v: 4 },
      ],
      [{ $group: { _id: '$k', total: { $sum: '$v' } } }],
    );
    expect(res).toEqual([{ _id: null, total: 7 }]);
  });

  test('$group object keys are escape-safe for delimiter-heavy strings', () => {
    const res = aggregate(
      [
        { k: { a: 'x",b:string:"y' }, v: 1 },
        { k: { a: 'x', b: 'y' }, v: 2 },
      ],
      [{ $group: { _id: '$k', total: { $sum: '$v' } } }],
    );
    expect(res.length).toBe(2);
  });

  test('$group rejects key values outside the plain-data model', () => {
    expect(() => aggregate([{ k: BigInt(1) }], [{ $group: { _id: '$k', n: { $sum: 1 } } }])).toThrow(
      /unsupported key value: bigint/,
    );
    expect(() => aggregate([{ k: /x/ }], [{ $group: { _id: '$k', n: { $sum: 1 } } }])).toThrow(
      /unsupported key value: non-plain object/,
    );
  });

  test('aggregate $project nested object spec is equivalent to the dotted form', () => {
    const docs = [{ id: 1, addr: { city: 'NY', zip: 10001, country: 'US' } }];
    // SERVER-6468: nested inclusion projects only the named subfields.
    const res = projectCollection(docs, { addr: { city: 1 } });
    expect(res).toEqual([{ addr: { city: 'NY' } }]);
  });
  test('$unwind treats non-null scalar values as a single element', () => {
    const docs = [{ _id: 1, value: 'scalar' }, { _id: 2, value: 7 }, { _id: 3, value: null }, { _id: 4 }];
    expect(aggregate(docs, [{ $unwind: '$value' }])).toEqual([
      { _id: 1, value: 'scalar' },
      { _id: 2, value: 7 },
    ]);
    expect(aggregate(docs, [{ $unwind: { path: '$value', preserveNullAndEmptyArrays: true } }])).toEqual([
      { _id: 1, value: 'scalar' },
      { _id: 2, value: 7 },
      { _id: 3, value: null },
      // A missing path omits the field entirely, like MongoDB.
      { _id: 4 },
    ]);
  });

  test('$unwind includeArrayIndex tracks element positions like MongoDB', () => {
    const docs = [
      { _id: 1, items: ['a', 'b'] },
      { _id: 2, value: 'scalar' },
      { _id: 3, value: null },
      { _id: 4 },
      { _id: 5, items: [] },
    ];
    expect(
      aggregate(docs, [{ $unwind: { path: '$items', includeArrayIndex: 'idx', preserveNullAndEmptyArrays: true } }]),
    ).toEqual([
      { _id: 1, items: 'a', idx: 0 },
      { _id: 1, items: 'b', idx: 1 },
      { _id: 2, value: 'scalar', idx: null },
      { _id: 3, value: null, idx: null },
      { _id: 4, idx: null },
      { _id: 5, idx: null },
    ]);
    // Without preserveNull, missing/empty/null paths produce no output document.
    expect(aggregate(docs, [{ $unwind: { path: '$items', includeArrayIndex: 'idx' } }])).toEqual([
      { _id: 1, items: 'a', idx: 0 },
      { _id: 1, items: 'b', idx: 1 },
    ]);
    // A scalar unwind gets index 0.
    expect(aggregate(docs, [{ $unwind: { path: '$value', includeArrayIndex: 'i' } }])).toEqual([
      { _id: 2, value: 'scalar', i: 0 },
    ]);
    // A non-string includeArrayIndex is rejected.
    expect(() => aggregate(docs, [{ $unwind: { path: '$items', includeArrayIndex: 3 } }])).toThrow(
      /includeArrayIndex must be a non-empty string/,
    );
  });

  test('system variables work in $project, $group and accumulators', () => {
    const docs = [
      { id: 1, name: 'A', nested: { score: 10 } },
      { id: 2, name: 'B', nested: { score: 20 } },
    ];

    expect(aggregate(docs, [{ $project: { id: '$$CURRENT.id', score: '$$ROOT.nested.score' } }])).toEqual([
      { id: 1, score: 10 },
      { id: 2, score: 20 },
    ]);

    // $$REMOVE omits the field from $project output
    expect(aggregate(docs, [{ $project: { id: 1, name: '$$REMOVE' } }])).toEqual([{ id: 1 }, { id: 2 }]);

    expect(aggregate(docs, [{ $group: { _id: '$$ROOT.name', total: { $sum: '$$CURRENT.nested.score' } } }])).toEqual([
      { _id: 'A', total: 10 },
      { _id: 'B', total: 20 },
    ]);
  });

});
