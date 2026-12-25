import Qar from '../src/qar.js';
import * as qarModule from '../src/qar.js';

describe('Qar convenience methods', () => {
  test('the module exposes only the default export', () => {
    expect(Object.keys(qarModule)).toEqual(['default']);
    expect(qarModule.default).toBe(Qar);
  });

  test('constructor throws on non-array', () => {
    // @ts-ignore
    expect(() => new Qar({})).toThrow(TypeError);
  });

  const items = [
    { id: 1, cat: 'a', nested: { x: 1 } },
    { id: 2, cat: 'b', nested: { x: 2 } },
    { id: 3, cat: 'a' },
  ];

  test('toArray returns deep copy', () => {
    const q = new Qar(items);
    const out = q.toArray();
    expect(Array.isArray(out)).toBe(true);
    expect(out).toEqual(items);
    // mutating returned array should not change internal items
    // @ts-ignore
    out.push({ id: 4 });
    expect(q.toArray().length).toBe(3);
  });

  test('toArray handles non-array internal items', () => {
    const q = new Qar(items);
    // @ts-ignore
    q._items = null;
    expect(q.toArray()).toEqual([]);
  });

  test('toArray returns deep copy (mutating nested field does not change source)', () => {
    const q = new Qar(items);
    const out = q.toArray();
    // mutate a nested field of the returned copy
    out[0].nested.x = 999;
    // source array must remain unchanged
    expect(q.toArray()[0].nested.x).toBe(1);
  });

  test('toArray rejects circular documents with a clear TypeError instead of crashing', () => {
    const doc = { id: 1 };
    doc.self = doc;

    expect(() => new Qar([doc])).toThrow(/circular reference not allowed/);
  });

  test('toArray keeps an own __proto__ data key without hijacking the copy prototype', () => {
    const doc = {};
    Object.defineProperty(doc, '__proto__', {
      value: { marker: 1 },
      writable: true,
      enumerable: true,
      configurable: true,
    });
    doc.b = 1;

    const out = new Qar([doc]).toArray();

    expect(Object.getPrototypeOf(out[0])).toBe(Object.prototype);
    expect(out[0].b).toBe(1);
    expect(Object.keys(out[0])).toEqual(['__proto__', 'b']);
    expect(out[0].__proto__).toEqual({ marker: 1 });
  });

  test('find results are deep copies', () => {
    const q = new Qar(items);
    const res = q.find({ id: 1 }).toArray();
    res[0].nested.x = 999;
    expect(q.toArray()[0].nested.x).toBe(1);
  });



  test('findOne result is a deep copy', () => {
    const q = new Qar(items);
    const res = q.findOne({ id: 1 });
    res.nested.x = 999;
    expect(q.toArray()[0].nested.x).toBe(1);
  });

  test('distinct returns deep copies of object values', () => {
    const q = new Qar([{ meta: { tag: 'a' } }, { meta: { tag: 'b' } }]);
    const res = q.distinct('meta');
    res[0].tag = 'changed';
    expect(q.toArray()[0].meta.tag).toBe('a');
  });

  test('distinct treats each array element as a separate value like MongoDB', () => {
    const q = new Qar([
      { tags: ['a', 'b'] },
      { tags: ['b', 'c'] },
      { tags: [] },
    ]);
    // The whole array is never emitted; empty arrays contribute nothing.
    expect(q.distinct('tags')).toEqual(['a', 'b', 'c']);
  });

  test('distinct dedupes by deep equality like MongoDB', () => {
    const q = new Qar([
      { meta: { tag: 'a', score: 1 } },
      { meta: { score: 1, tag: 'a' } },
      { meta: { tag: 'a', score: 2 } },
      { v: 5 },
      { v: 5 },
    ]);
    // Embedded objects ignore key order; scalars stay deduped too.
    expect(q.distinct('meta')).toEqual([{ tag: 'a', score: 1 }, { tag: 'a', score: 2 }]);
    expect(q.distinct('v')).toEqual([5]);
  });

  test('distinct flattens one level and keeps nested arrays as values', () => {
    const q = new Qar([
      { v: [[1, 2], 3] },
      { v: [3, 4] },
    ]);
    // MongoDB deconstructs only one level: the nested array itself is a value.
    expect(q.distinct('v')).toEqual([[1, 2], 3, 4]);
  });

  test('distinct keeps missing fields out but includes null values', () => {
    const q = new Qar([
      { v: null },
      { v: 1 },
      { other: 2 },
    ]);
    expect(q.distinct('v')).toEqual([null, 1]);
  });

  test('distinct treats NaN values inside objects and arrays as equal like BSON', () => {
    const q = new Qar([
      { value: { score: NaN }, tags: [NaN, 'js'] },
      { value: { score: NaN }, tags: [NaN, 'js'] },
    ]);
    // BSON treats NaN as equal to itself, in nested objects and arrays alike.
    expect(q.distinct('value')).toEqual([{ score: NaN }]);
    expect(q.distinct('tags')).toEqual([NaN, 'js']);
  });

  test('distinct treats sparse array holes like missing values', () => {
    // A JS hole reads as undefined, and undefined is "missing" for distinct.
    // (In MongoDB a hole serializes to null; here it is skipped, consistent
    // with missing fields being kept out.)
    const q = new Qar([{ value: new Array(1) }, { value: [undefined] }]);
    expect(q.distinct('value')).toEqual([]);
  });

  test('query matching cannot distinguish sparse array holes from explicit undefined', () => {
    // A hole reads as undefined, so [hole] and [undefined] are deep-equal —
    // matching MongoDB, where both serialize to [null] in BSON. Each query
    // matches both documents.
    const q = new Qar([{ value: new Array(1) }, { value: [undefined] }]);
    expect(q.find({ value: new Array(1) }).toArray()).toEqual([{ value: [undefined] }, { value: [undefined] }]);
    expect(q.find({ value: [undefined] }).toArray()).toEqual([{ value: [undefined] }, { value: [undefined] }]);
  });

  test('findOne returns object or null', () => {
    const q = new Qar(items);
    expect(q.findOne({ id: 2 })).toEqual(items[1]);
    expect(q.findOne({ id: 99 })).toBeNull();
  });

  test('count and exists', () => {
    const q = new Qar(items);
    expect(q.count({ cat: 'a' })).toBe(2);
    expect(q.exists({ cat: 'b' })).toBe(true);
    expect(q.exists({ cat: 'z' })).toBe(false);
  });


  test('createIndex accelerates direct equality and $eq lookups without changing results', () => {
    const source = [
      { id: 1, email: 'alice@example.com', address: { city: 'Budapest' } },
      { id: 2, email: 'bob@example.com', address: { city: 'Vienna' } },
      { id: 3, email: 'alice@example.com', address: { city: 'Szeged' } },
    ];
    const q = new Qar(source);

    expect(q.createIndex({ email: 1 })).toBe('email_1');
    expect(q.createIndex({ 'address.city': -1 })).toBe('address.city_-1');
    expect(q.find({ email: 'alice@example.com' }).toArray()).toEqual([source[0], source[2]]);
    expect(q.find({ email: { $eq: 'bob@example.com' } }).toArray()).toEqual([source[1]]);
    expect(q.find({ 'address.city': 'Vienna' }).toArray()).toEqual([source[1]]);
  });



  test('single-field indexes accelerate range queries without changing source order', () => {
    const source = [
      { id: 1, age: 40, active: true },
      { id: 2, age: 10, active: true },
      { id: 3, age: 30, active: true },
      { id: 4, age: 20, active: false },
    ];
    const q = new Qar(source);
    q.createIndex({ age: -1 });

    const query = { age: { $gte: 20, $lt: 40 }, active: true };
    const getCandidates = jest.spyOn(q._indexManager, 'getCandidates');

    expect(q.find(query).toArray()).toEqual([source[2]]);
    expect(q.count({ age: { $gte: 10, $lte: 30 } })).toBe(3);
    expect(q.exists({ age: { $gt: 40 } })).toBe(false);
    expect(getCandidates).toHaveBeenCalledWith(query);
  });

  test('find delegates indexed candidate selection to the Qar-owned index manager', () => {
    const q = new Qar([{ value: 'x' }, { value: 'y' }]);
    q.createIndex({ value: 1 });
    const getCandidates = jest.spyOn(q._indexManager, 'getCandidates');

    expect(q.find({ value: 'x' }).toArray()).toEqual([{ value: 'x' }]);
    expect(getCandidates).toHaveBeenCalledWith({ value: 'x' });
  });

  test('indexed find results are deep copies', () => {
    const source = [{ id: 1, nested: { value: 1 } }];
    const q = new Qar(source);
    q.createIndex({ id: 1 });

    const result = q.find({ id: 1 }).toArray();
    result[0].nested.value = 99;
    expect(source[0].nested.value).toBe(1);
  });

  test('getIndexes returns MongoDB-shaped metadata without exposing internal maps', () => {
    const q = new Qar([{ email: 'alice@example.com' }]);
    q.createIndex({ email: 1 }, { name: 'email_lookup' });

    const indexes = q.getIndexes();
    expect(indexes).toEqual([{ v: 2, key: { email: 1 }, name: 'email_lookup' }]);
    indexes[0].key.email = -1;
    expect(q.getIndexes()[0].key.email).toBe(1);
  });

  test('indexes are used by findOne, count, exists, distinct and first-stage aggregate match', () => {
    const q = new Qar([
      { id: 1, category: 'books', price: 10 },
      { id: 2, category: 'games', price: 20 },
      { id: 3, category: 'books', price: 30 },
    ]);
    q.createIndex({ category: 1 });

    expect(q.findOne({ category: 'games' })).toEqual({ id: 2, category: 'games', price: 20 });
    expect(q.count({ category: 'books' })).toBe(2);
    expect(q.exists({ category: 'games' })).toBe(true);
    expect(q.distinct('price', { category: 'books' })).toEqual([10, 30]);
    expect(q.aggregate([{ $match: { category: 'books' } }])).toEqual([
      { id: 1, category: 'books', price: 10 },
      { id: 3, category: 'books', price: 30 },
    ]);
  });

  test('indexes preserve reference-based data access and can be rebuilt explicitly', () => {
    const source = [{ id: 1, email: 'alice@example.com' }];
    const q = new Qar(source);
    q.createIndex({ email: 1 });

    source.push({ id: 2, email: 'bob@example.com' });
    expect(q.toArray()).toHaveLength(2);

    q.dropIndex('email_1');
    q.createIndex({ email: 1 });
    expect(q.find({ email: 'bob@example.com' }).toArray()).toEqual([source[1]]);
  });

  test('dropIndex accepts a name or key specification and dropIndexes removes all indexes', () => {
    const q = new Qar([{ email: 'alice@example.com', age: 30 }]);
    q.createIndex({ email: 1 });
    q.createIndex({ age: -1 });

    expect(q.dropIndex({ email: 1 })).toEqual({ nIndexesWas: 2, ok: 1 });
    expect(q.getIndexes()).toEqual([{ v: 2, key: { age: -1 }, name: 'age_-1' }]);
    expect(q.dropIndexes()).toEqual({ nIndexesWas: 1, ok: 1 });
    expect(q.getIndexes()).toEqual([]);
  });

  test('distinct field variants', () => {
    const q = new Qar(items);
    // @ts-ignore
    expect(q.distinct()).toEqual([]);
    const cats = q.distinct('cat');
    expect(Array.isArray(cats)).toBe(true);
    expect(cats.sort()).toEqual(['a', 'b'].sort());

    // dotted path
    expect(q.distinct('nested.x').sort()).toEqual([1, 2].sort());

    // $field syntax (leading $)
    expect(q.distinct('$cat').sort()).toEqual(['a', 'b'].sort());
  });

  test('aggregate delegates to runAggregate', () => {
    const q = new Qar(items);
    const res = q.aggregate([{ $match: { cat: 'a' } }, { $group: { _id: '$cat', count: { $sum: 1 } } }]);
    expect(Array.isArray(res)).toBe(true);
    // group should produce an object with _id 'a' and count 2
    const m = {};
    for (const r of res) m[r._id] = r.count;
    expect(m['a']).toBe(2);
  });





  test('distinct with query filter', () => {
    const items = [
      { id: 1, cat: 'a', active: true },
      { id: 2, cat: 'b', active: true },
      { id: 3, cat: 'a', active: false },
    ];
    const q = new Qar(items);
    expect(q.distinct('cat', { active: true }).sort()).toEqual(['a', 'b'].sort());
    expect(q.distinct('cat', { active: false }).sort()).toEqual(['a'].sort());
  });

  test('compound indexes accelerate left-prefix equality and equality-plus-range queries', () => {
    const source = [
      { id: 1, tenant: 'a', status: 'active', age: 20 },
      { id: 2, tenant: 'a', status: 'active', age: 30 },
      { id: 3, tenant: 'b', status: 'active', age: 40 },
      { id: 4, tenant: 'a', status: 'paused', age: 35 },
      { id: 5, tenant: 'a', status: 'active', age: 25 },
    ];
    const q = new Qar(source);
    q.createIndex({ tenant: 1, status: 1, age: -1 });

    const query = { tenant: 'a', status: 'active', age: { $gte: 25, $lt: 35 } };
    const getCandidates = jest.spyOn(q._indexManager, 'getCandidates');

    expect(q.find(query).toArray()).toEqual([source[1], source[4]]);
    expect(q.count({ tenant: 'a' })).toBe(4);
    expect(q.find({ status: 'active' }).toArray()).toEqual([
      source[0], source[1], source[2], source[4],
    ]);
    expect(getCandidates).toHaveBeenCalledWith(query);
    expect(q.getIndexes()).toEqual([{
      v: 2,
      key: { tenant: 1, status: 1, age: -1 },
      name: 'tenant_1_status_1_age_-1',
    }]);
  });

  test('createIndex validates unique constraints and exposes unique metadata', () => {
    const q = new Qar([
      { id: 1, tenant: 'a', email: 'same@example.com' },
      { id: 2, tenant: 'b', email: 'same@example.com' },
    ]);
    expect(q.createIndex({ tenant: 1, email: 1 }, { unique: true })).toBe('tenant_1_email_1');
    expect(q.getIndexes()).toEqual([{
      v: 2,
      key: { tenant: 1, email: 1 },
      name: 'tenant_1_email_1',
      unique: true,
    }]);

    const duplicate = new Qar([{ email: 'same@example.com' }, { email: 'same@example.com' }]);
    expect(() => duplicate.createIndex({ email: 1 }, { unique: true }))
      .toThrow(/duplicate key violates unique index/);
    expect(duplicate.getIndexes()).toEqual([]);
  });
  test('unique index rejects sparse arrays like explicit undefined arrays', () => {
    // A hole reads as undefined, so both documents index the same key — the
    // same duplicate-key violation MongoDB raises (both serialize to [null]).
    const q = new Qar([{ value: new Array(1) }, { value: [undefined] }]);
    expect(() => q.createIndex({ value: 1 }, { unique: true }))
      .toThrow(/duplicate key violates unique index/);
    expect(q.getIndexes()).toEqual([]);
  });
  test('sparse indexes preserve query results when fields are missing', () => {
    const source = [
      { id: 1 },
      { id: 2, email: undefined },
      { id: 3, email: null },
      { id: 4, email: 'alice@example.com' },
    ];
    const q = new Qar(source);
    q.createIndex({ email: 1 }, { sparse: true });
    // Sparse indexes omit the missing-field document, so null-class equality
    // lookups fall back to a full scan and still match every class member
    // (missing, explicit undefined and explicit null) like MongoDB.
    expect(q.find({ email: null }).toArray()).toEqual([source[0], source[1], source[2]]);
    expect(q.find({ email: undefined }).toArray()).toEqual([source[0], source[1], source[2]]);
    expect(q.find({ email: 'alice@example.com' }).toArray()).toEqual([source[3]]);
    expect(q.getIndexes()).toEqual([
      { v: 2, key: { email: 1 }, name: 'email_1', sparse: true },
    ]);
  });
  test('partial indexes are only used when the query includes the filter condition', () => {
    const source = [
      { id: 1, active: true, email: 'a@example.com' },
      { id: 2, active: false, email: 'a@example.com' },
      { id: 3, active: true, email: 'b@example.com' },
    ];
    const q = new Qar(source);
    q.createIndex({ email: 1 }, { partialFilterExpression: { active: true } });
    expect(q.find({ active: true, email: 'a@example.com' }).toArray()).toEqual([source[0]]);
    expect(q.find({ email: 'a@example.com' }).toArray()).toEqual([source[0], source[1]]);
  });
  test('multikey indexes preserve Qar array matching semantics', () => {
    const source = [
      { id: 1, tags: ['a', 'b'] },
      { id: 2, tags: ['b', 'c'] },
      { id: 3, tags: 'c' },
      { id: 4, tags: ['a', 'b', 'a'] },
      { id: 5, tags: [] },
    ];
    const q = new Qar(source);
    q.createIndex({ tags: 1 });
    expect(q.find({ tags: { $in: ['a', 'c'] } }).toArray()).toEqual([source[0], source[1], source[2], source[3]]);
    expect(q.find({ tags: { $all: ['a', 'b'] } }).toArray()).toEqual([source[0], source[3]]);
    // Array fields match when the array itself or any of its elements equals
    // the condition, and the multikey index serves the same element set.
    expect(q.find({ tags: 'a' }).toArray()).toEqual([source[0], source[3]]);
    expect(q.find({ tags: ['a', 'b'] }).toArray()).toEqual([source[0]]);
    expect(q.find({ tags: { $nin: ['a'] } }).toArray()).toEqual([source[1], source[2], source[4]]);
  });

  test('multikey compound indexes retain source result order after membership scans', () => {
    const source = [
      { id: 1, tenant: 'a', tags: ['vip', 'active'] },
      { id: 2, tenant: 'a', tags: ['active'] },
      { id: 3, tenant: 'b', tags: ['vip'] },
      { id: 4, tenant: 'a', tags: 'vip' },
    ];
    const q = new Qar(source);
    q.createIndex({ tenant: 1, tags: 1 });
    expect(q.find({ tenant: 'a', tags: { $in: ['vip'] } }).toArray()).toEqual([source[0], source[3]]);
  });
});
