import { IndexManager } from '../../src/utils/indexManager.js';

describe('IndexManager', () => {
  test('builds scalar, missing, null, object, array and dotted-path entries', () => {
    const items = [
      { id: 1, value: 'same', nested: { city: 'Budapest' }, meta: { a: 1, b: 2 }, tags: ['a', 'b'] },
      { id: 2, value: 'same', nested: { city: 'Vienna' }, meta: { b: 2, a: 1 }, tags: ['a', 'b'] },
      { id: 3, value: null, nested: {}, meta: { a: 2 }, tags: [] },
      { id: 4 },
    ];
    const manager = new IndexManager(items);

    manager.createIndex({ value: 1 });
    manager.createIndex({ 'nested.city': 1 });
    manager.createIndex({ meta: 1 });
    manager.createIndex({ tags: 1 });
    manager.createIndex({ missing: 1 });
    const sparse = new Array(2);
    sparse[1] = 'x';
    items.push({ id: 5, sparse });
    manager.createIndex({ sparse: 1 });

    expect(manager.getCandidates({ value: 'same' })).toEqual([items[0], items[1]]);
    expect(manager.getCandidates({ 'nested.city': 'Vienna' })).toEqual([items[1]]);
    expect(manager.getCandidates({ meta: { b: 2, a: 1 } })).toEqual([items[0], items[1]]);
    expect(manager.getCandidates({ tags: ['a', 'b'] })).toEqual([items[0], items[1]]);
    // null equality covers documents with an explicit null and documents
    // where the field is missing (one MongoDB null equality class)
    expect(manager.getCandidates({ value: null })).toEqual([items[2], items[3]]);
    expect(manager.getCandidates({ value: undefined })).toEqual([items[2], items[3]]);
    expect(manager.getCandidates({ missing: undefined })).toEqual([items[0], items[1], items[2], items[3]]);
    expect(manager.getCandidates({ sparse: [undefined, 'x'] })).toEqual([items[4]]);
  });


  test('uses numeric range bounds and preserves source document order', () => {
    const items = [
      { id: 1, score: 40 },
      { id: 2, score: 10 },
      { id: 3, score: 30 },
      { id: 4, score: 20 },
      { id: 5, score: 40 },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ score: 1 });

    expect(manager.getCandidates({ score: { $gt: 10, $lt: 40 } })).toEqual([items[2], items[3]]);
    expect(manager.getCandidates({ score: { $gte: 20, $lte: 40 } })).toEqual([
      items[0], items[2], items[3], items[4]
    ]);
    expect(manager.getCandidates({ score: { $gt: 40 } })).toEqual([]);
  });



  test('uses boolean range bounds', () => {
    const items = [{ active: true }, { active: false }, { active: true }];
    const manager = new IndexManager(items);
    manager.createIndex({ active: 1 });

    expect(manager.getCandidates({ active: { $gt: false } })).toEqual([items[0], items[2]]);
    expect(manager.getCandidates({ active: { $lte: false } })).toEqual([items[1]]);
  });

  test('excludes NaN and invalid dates from sorted range entries', () => {
    const items = [
      { value: NaN },
      { value: 3 },
      { value: 1 },
      { value: new Date('invalid') },
      { value: new Date('2024-01-01') },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ value: 1 });

    expect(manager.getCandidates({ value: { $gte: 1 } })).toEqual([items[1], items[2]]);
  });

  test('uses string and date range bounds', () => {
    const items = [
      { name: 'zoe', createdAt: new Date('2024-03-01') },
      { name: 'alice', createdAt: new Date('2024-01-01') },
      { name: 'maria', createdAt: new Date('2024-02-01') },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ name: 1 });
    manager.createIndex({ createdAt: -1 });

    expect(manager.getCandidates({ name: { $gte: 'm', $lt: 'zoo' } })).toEqual([items[0], items[2]]);
    expect(manager.getCandidates({ createdAt: { $gt: new Date('2024-01-01') } })).toEqual([
      items[0], items[2]
    ]);
  });

  test('skips range optimization for unsupported or inconsistent bound types', () => {
    const items = [{ value: 1 }, { value: '2' }, { value: 3 }];
    const manager = new IndexManager(items);
    manager.createIndex({ value: 1 });

    expect(manager.getCandidates({ value: { $gt: { amount: 1 } } })).toBeNull();
    expect(manager.getCandidates({ value: { $gt: 1, $lt: '3' } })).toEqual([]);
    expect(manager.getCandidates({ value: { $gt: NaN } })).toEqual([]);
    expect(manager.getCandidates({ value: { $gt: new Date('invalid') } })).toEqual([]);
  });

  test('returns an empty range candidate set when the index has no values of that type', () => {
    const manager = new IndexManager([{ value: '10' }, { value: '20' }]);
    manager.createIndex({ value: 1 });
    expect(manager.getCandidates({ value: { $gt: 5 } })).toEqual([]);
  });

  test('combines range candidates with additional query conditions', () => {
    const items = [
      { id: 1, age: 20, active: false },
      { id: 2, age: 25, active: true },
      { id: 3, age: 35, active: true },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ age: 1 });

    const candidates = manager.getCandidates({ age: { $gte: 18, $lt: 30 }, active: true });
    expect(candidates).toEqual([items[0], items[1]]);
  });

  test('uses $eq lookups and skips non-equality conditions', () => {
    const items = [{ value: 1 }, { value: 2 }, { value: 3 }];
    const manager = new IndexManager(items);
    manager.createIndex({ value: 1 });

    expect(manager.getCandidates({ value: { $eq: 2 } })).toEqual([items[1]]);
    expect(manager.getCandidates({ value: { $gt: 1 } })).toEqual([items[1], items[2]]);
    expect(manager.getCandidates({ value: { $unknown: 1 } })).toBeNull();
    expect(manager.getCandidates({ other: 2 })).toBeNull();
    expect(manager.getCandidates({ $or: [{ value: 1 }] })).toBeNull();
    expect(manager.getCandidates(null)).toBeNull();
  });

  test('skips index planning for root and nested expression queries', () => {
    const manager = new IndexManager([{ value: 1 }]);
    manager.createIndex({ value: 1 });
    const expression = { $gt: ['$value', 0] };

    expect(manager.getCandidates({ $expr: expression })).toBeNull();
    expect(manager.getCandidates({ $and: [{ $expr: expression }] })).toBeNull();
    expect(manager.getCandidates({ $or: [{ $expr: expression }] })).toBeNull();
    expect(manager.getCandidates({ $nor: [{ $expr: expression }] })).toBeNull();
    expect(manager.getCandidates({ $not: { $expr: expression } })).toBeNull();
    expect(manager.getCandidates({ $not: { value: 1 } })).toBeNull();
    expect(manager.getCandidates({ $and: [null] })).toBeNull();
  });

  test('selects the most selective candidate set among indexed equality fields', () => {
    const items = [
      { a: 'x', b: 'common' },
      { a: 'x', b: 'common' },
      { a: 'y', b: 'rare' },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ a: 1 });
    manager.createIndex({ b: 1 });

    expect(manager.getCandidates({ a: 'x', b: 'rare' })).toEqual([items[2]]);
    expect(manager.getCandidates({ a: 'y', b: 'missing' })).toEqual([]);
  });

  test('creates an index with a custom name and is idempotent for the same key pattern', () => {
    const manager = new IndexManager([{ email: 'a' }]);

    expect(manager.createIndex({ email: 1 }, { name: 'email_lookup' })).toBe('email_lookup');
    expect(manager.createIndex({ email: 1 })).toBe('email_lookup');
    expect(manager.createIndex({ email: 1 }, { name: 'email_lookup' })).toBe('email_lookup');
    expect(manager.getIndexes()).toEqual([{ v: 2, key: { email: 1 }, name: 'email_lookup' }]);
    expect(() => manager.createIndex({ email: 1 }, { name: 'another_name' })).toThrow(/different name/);
  });


  test('indexes boolean and date values without coercion', () => {
    const items = [{ active: true, createdAt: new Date(0) }, { active: false, createdAt: new Date(1) }];
    const manager = new IndexManager(items);
    manager.createIndex({ active: 1 });
    manager.createIndex({ createdAt: 1 });

    expect(manager.getCandidates({ active: true })).toEqual([items[0]]);
    expect(manager.getCandidates({ createdAt: new Date(1) })).toEqual([items[1]]);
  });

  test('falls back to a scan when a query value cannot be encoded as an index key', () => {
    const manager = new IndexManager([{ value: 'x' }]);
    manager.createIndex({ value: 1 });

    expect(manager.getCandidates({ value: () => 'x' })).toBeNull();
  });

  test('accepts null options as the default index options object', () => {
    const manager = new IndexManager([{ value: 1 }]);
    expect(manager.createIndex({ value: 1 }, null)).toBe('value_1');
  });
  test('validates key specifications and directions', () => {
    const manager = new IndexManager([]);
    expect(() => manager.createIndex(null)).toThrow(/plain object/);
    expect(() => manager.createIndex(new Map())).toThrow(/plain object/);
    expect(() => manager.createIndex({})).toThrow(/at least one field/);
    expect(manager.createIndex({ a: 1, b: 1 })).toBe('a_1_b_1');
    expect(() => manager.createIndex({ 'a..b': 1 })).toThrow(/field path/);
    expect(() => manager.createIndex({ '': 1 })).toThrow(/field path/);
    expect(() => manager.createIndex({ $field: 1 })).toThrow(/field path/);
    expect(() => manager.createIndex({ a: 0 })).toThrow(/direction/);
  });

  test('validates options and index names', () => {
    const manager = new IndexManager([]);
    expect(() => manager.createIndex({ a: 1 }, [])).toThrow(/options must be a plain object/);
    expect(() => manager.createIndex({ a: 1 }, { hidden: true })).toThrow(/unsupported index option/);
    expect(() => manager.createIndex({ a: 1 }, { name: '' })).toThrow(/non-empty string/);
    expect(() => manager.createIndex({ a: 1 }, { name: 12 })).toThrow(/non-empty string/);
    expect(() => manager.createIndex({ a: 1 }, { unique: 'yes' })).toThrow(/unique option must be a boolean/);
    expect(() => manager.createIndex({ a: 1 }, { sparse: 'yes' })).toThrow(/sparse option must be a boolean/);
    manager.createIndex({ a: 1 }, { name: 'custom' });
    expect(() => manager.createIndex({ b: 1 }, { name: 'custom' })).toThrow(/name already exists/);
  });

  test('rejects unsupported and circular values while building an index', () => {
    const unsupported = new IndexManager([{ value: () => 1 }]);
    expect(() => unsupported.createIndex({ value: 1 })).toThrow(/unsupported index value/);

    const circularValue = {};
    circularValue.self = circularValue;
    const circular = new IndexManager([{ value: circularValue }]);
    expect(() => circular.createIndex({ value: 1 })).toThrow(/circular index value/);

    const nonPlain = new IndexManager([{ value: new Map() }]);
    expect(() => nonPlain.createIndex({ value: 1 })).toThrow(/non-plain object/);

    const circularArrayValue = [];
    circularArrayValue.push(circularArrayValue);
    const circularArray = new IndexManager([{ value: circularArrayValue }]);
    expect(() => circularArray.createIndex({ value: 1 })).toThrow(/circular index value/);
  });

  test('returns an empty index list and validates missing drop targets', () => {
    const manager = new IndexManager([]);
    expect(manager.getIndexes()).toEqual([]);
    expect(() => manager.dropIndex('missing_1')).toThrow(/index not found/);
    expect(() => manager.dropIndex({ a: 1 })).toThrow(/index not found/);
    expect(() => manager.dropIndex({})).toThrow(/at least one field/);
    expect(() => manager.dropIndex(1)).toThrow(/plain object/);
  });

  test('drops indexes by name and key pattern and clears all remaining indexes', () => {
    const manager = new IndexManager([{ a: 1, b: 2 }]);
    manager.createIndex({ a: 1 });
    manager.createIndex({ b: -1 });

    expect(manager.dropIndex('a_1')).toEqual({ nIndexesWas: 2, ok: 1 });
    expect(manager.dropIndex({ b: -1 })).toEqual({ nIndexesWas: 1, ok: 1 });
    expect(manager.dropIndexes()).toEqual({ nIndexesWas: 0, ok: 1 });

    manager.createIndex({ a: -1 });
    expect(manager.dropIndexes()).toEqual({ nIndexesWas: 1, ok: 1 });
  });

  test('builds ordered compound key patterns and supports equality prefixes', () => {
    const items = [
      { id: 1, tenant: 'a', status: 'active', age: 20 },
      { id: 2, tenant: 'a', status: 'active', age: 30 },
      { id: 3, tenant: 'b', status: 'active', age: 40 },
      { id: 4, tenant: 'a', status: 'paused', age: 35 },
      { id: 5, tenant: 'a', status: 'active', age: 25 },
    ];
    const manager = new IndexManager(items);

    expect(manager.createIndex({ tenant: 1, status: 1, age: -1 })).toBe('tenant_1_status_1_age_-1');
    expect(manager.getIndexes()).toEqual([{
      v: 2,
      key: { tenant: 1, status: 1, age: -1 },
      name: 'tenant_1_status_1_age_-1',
    }]);
    expect(manager.getCandidates({ tenant: 'a' })).toEqual([items[0], items[1], items[3], items[4]]);
    expect(manager.getCandidates({ tenant: 'a', status: 'active' })).toEqual([
      items[0], items[1], items[4],
    ]);
    expect(manager.getCandidates({ status: 'active' })).toBeNull();
  });

  test('uses a range scan on the next field after an equality prefix', () => {
    const items = [
      { id: 1, tenant: 'a', status: 'active', age: 20 },
      { id: 2, tenant: 'a', status: 'active', age: 30 },
      { id: 3, tenant: 'b', status: 'active', age: 40 },
      { id: 4, tenant: 'a', status: 'paused', age: 35 },
      { id: 5, tenant: 'a', status: 'active', age: 25 },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tenant: 1, status: 1, age: -1 });

    expect(manager.getCandidates({
      tenant: 'a',
      status: 'active',
      age: { $gte: 25, $lt: 35 },
    })).toEqual([items[1], items[4]]);
  });

  test('supports range scans on the leading field of a compound index', () => {
    const items = [
      { id: 1, score: 40, category: 'a' },
      { id: 2, score: 10, category: 'b' },
      { id: 3, score: 30, category: 'a' },
      { id: 4, score: 20, category: 'b' },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ score: -1, category: 1 });

    expect(manager.getCandidates({ score: { $gte: 20, $lt: 40 } })).toEqual([
      items[2], items[3],
    ]);
  });

  test('matches compound index patterns by ordered fields and directions', () => {
    const manager = new IndexManager([{ a: 1, b: 2 }]);
    manager.createIndex({ a: 1, b: -1 });

    expect(manager.createIndex({ a: 1, b: -1 })).toBe('a_1_b_-1');
    expect(manager.createIndex({ b: -1, a: 1 })).toBe('b_-1_a_1');
    expect(manager.getIndexes().map(({ key }) => key)).toEqual([
      { a: 1, b: -1 },
      { b: -1, a: 1 },
    ]);
    expect(manager.dropIndex({ a: 1, b: -1 })).toEqual({ nIndexesWas: 2, ok: 1 });
    expect(manager.getIndexes()).toEqual([{
      v: 2,
      key: { b: -1, a: 1 },
      name: 'b_-1_a_1',
    }]);
  });

  test('rejects duplicate values when building a unique single-field index', () => {
    const manager = new IndexManager([
      { id: 1, email: 'same@example.com' },
      { id: 2, email: 'same@example.com' },
    ]);

    expect(() => manager.createIndex({ email: 1 }, { unique: true })).toThrow(/duplicate key violates unique index/);
    expect(manager.getIndexes()).toEqual([]);
    expect(manager.createIndex({ email: 1 })).toBe('email_1');
  });

  test('unique compound indexes validate the complete key tuple', () => {
    const items = [
      { tenant: 'a', email: 'shared@example.com' },
      { tenant: 'b', email: 'shared@example.com' },
      { tenant: 'a', email: 'other@example.com' },
    ];
    const manager = new IndexManager(items);

    expect(manager.createIndex({ tenant: 1, email: 1 }, { unique: true })).toBe('tenant_1_email_1');
    expect(manager.getIndexes()).toEqual([{
      v: 2,
      key: { tenant: 1, email: 1 },
      name: 'tenant_1_email_1',
      unique: true,
    }]);

    const duplicateTuple = new IndexManager([
      { tenant: 'a', email: 'same@example.com' },
      { tenant: 'a', email: 'same@example.com' },
    ]);
    expect(() => duplicateTuple.createIndex({ tenant: 1, email: 1 }, { unique: true }))
      .toThrow(/duplicate key violates unique index/);
  });

  test('unique indexes treat missing and null values as the same key', () => {
    const duplicate = new IndexManager([
      { id: 1, email: null },
      { id: 2 },
    ]);
    expect(() => duplicate.createIndex({ email: 1 }, { unique: true }))
      .toThrow(/duplicate key violates unique index/);

    const missingOnly = new IndexManager([{ id: 1 }]);
    missingOnly.createIndex({ email: 1 }, { unique: true });
    expect(missingOnly.getCandidates({ email: undefined })).toEqual([{ id: 1 }]);
    expect(missingOnly.getCandidates({ email: null })).toEqual([{ id: 1 }]);
  });

  test('allows basic and unique indexes with the same key pattern but requires name for ambiguous drop', () => {
    const manager = new IndexManager([{ email: 'a@example.com' }]);
    manager.createIndex({ email: 1 }, { name: 'email_basic' });
    manager.createIndex({ email: 1 }, { name: 'email_unique', unique: true });

    expect(manager.getIndexes()).toEqual([
      { v: 2, key: { email: 1 }, name: 'email_basic' },
      { v: 2, key: { email: 1 }, name: 'email_unique', unique: true },
    ]);
    expect(() => manager.dropIndex({ email: 1 })).toThrow(/multiple indexes match/);
    expect(manager.dropIndex('email_unique')).toEqual({ nIndexesWas: 2, ok: 1 });
  });
  test('sparse indexes omit missing paths but retain explicit undefined and null', () => {
    const items = [
      { id: 1 },
      { id: 2, email: undefined },
      { id: 3, email: null },
      { id: 4, profile: {} },
      { id: 5, profile: { email: undefined } },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ email: 1 }, { sparse: true });
    manager.createIndex({ 'profile.email': 1 }, { sparse: true });
    expect(manager.getIndexes()).toEqual([
      { v: 2, key: { email: 1 }, name: 'email_1', sparse: true },
      { v: 2, key: { 'profile.email': 1 }, name: 'profile.email_1', sparse: true },
    ]);
    // Sparse indexes omit documents where every indexed path is missing, and
    // missing fields belong to the null equality class, so sparse indexes
    // cannot serve null-class equality lookups (candidates must stay a
    // superset of the matcher's matches) and the caller falls back to a scan.
    expect(manager.getCandidates({ email: null })).toBeNull();
    expect(manager.getCandidates({ email: undefined })).toBeNull();
    expect(manager.getCandidates({ 'profile.email': undefined })).toBeNull();
    expect(manager.getCandidates({ 'profile.email': null })).toBeNull();
  });

  test('sparse compound indexes include a document when at least one indexed path exists', () => {
    const items = [
      { id: 1 },
      { id: 2, tenant: 'a' },
      { id: 3, status: 'active' },
      { id: 4, tenant: 'a', status: 'active' },
      { id: 5, tenant: null },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tenant: 1, status: 1 }, { sparse: true });
    expect(manager.getCandidates({ tenant: 'a' })).toEqual([items[1], items[3]]);
    expect(manager.getCandidates({ status: 'active' })).toBeNull();
    expect(manager.getCandidates({ tenant: null })).toBeNull();
  });

  test('unique sparse indexes enforce uniqueness only among indexed documents', () => {
    const manager = new IndexManager([{ id: 1 }, { id: 2 }, { id: 3, email: 'same@example.com' }]);
    manager.createIndex({ email: 1 }, { unique: true, sparse: true });
    expect(manager.getIndexes()).toEqual([
      { v: 2, key: { email: 1 }, name: 'email_1', unique: true, sparse: true },
    ]);
    const duplicatePresent = new IndexManager([
      { id: 1, email: 'same@example.com' },
      { id: 2, email: 'same@example.com' },
      { id: 3 },
    ]);
    expect(() => duplicatePresent.createIndex({ email: 1 }, { unique: true, sparse: true }))
      .toThrow(/duplicate key violates unique index/);
    const duplicateMissingInCompound = new IndexManager([
      { id: 1, tenant: 'a' },
      { id: 2, tenant: 'a' },
    ]);
    expect(() => duplicateMissingInCompound.createIndex({ tenant: 1, email: 1 }, { unique: true, sparse: true }))
      .toThrow(/duplicate key violates unique index/);
  });

  test('unique sparse indexes refuse null-class equality lookups like sparse ones', () => {
    const manager = new IndexManager([{ id: 1 }, { id: 2, email: undefined }, { id: 3, email: null }]);
    manager.createIndex({ email: 1 }, { unique: true, sparse: true });
    expect(manager.getCandidates({ email: undefined })).toBeNull();
    expect(manager.getCandidates({ email: null })).toBeNull();
    expect(manager.getCandidates({ email: 'x@example.com' })).toEqual([]);
  });

  test('serves null-class equality and membership from both key forms on regular indexes', () => {
    const items = [{ id: 1, v: null }, { id: 2, v: undefined }, { id: 3 }, { id: 4, v: 1 }];
    const manager = new IndexManager(items);
    manager.createIndex({ v: 1 });
    expect(manager.getCandidates({ v: null })).toEqual([items[0], items[1], items[2]]);
    expect(manager.getCandidates({ v: undefined })).toEqual([items[0], items[1], items[2]]);
    expect(manager.getCandidates({ v: { $in: [null, 'x'] } })).toEqual([items[0], items[1], items[2]]);
  });

  test('deduplicates documents appearing under both null-class array element keys', () => {
    const items = [{ id: 1, v: [null, undefined] }];
    const manager = new IndexManager(items);
    manager.createIndex({ v: 1 });
    expect(manager.getCandidates({ v: { $in: [null] } })).toEqual([items[0]]);
    expect(manager.getCandidates({ v: null })).toEqual([items[0]]);
  });

  test('falls back to prefix documents when a later field is a null-class equality', () => {
    const items = [
      { id: 1, tenant: 'a', v: null },
      { id: 2, tenant: 'a' },
      { id: 3, tenant: 'b', v: null },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tenant: 1, v: 1 });
    expect(manager.getCandidates({ tenant: 'a', v: null })).toEqual([items[0], items[1]]);
  });

  test('walks a multi-node null-class frontier into later membership and range fields', () => {
    const items = [
      { id: 1, tenant: null, v: 5 },
      { id: 2, tenant: null },
      { id: 3, tenant: 'b', v: 9 },
      { id: 4, tenant: null, v: [null, 7] },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tenant: 1, v: 1 });
    // The tenant null class spans two key forms; membership walks every
    // frontier node. The range field is not served on a multikey index, so it
    // falls back to the null-class prefix documents (a superset the matcher
    // filters down to the true matches).
    expect(manager.getCandidates({ tenant: null, v: { $in: [5, 7] } })).toEqual([items[0], items[3]]);
    expect(manager.getCandidates({ tenant: null, v: { $gt: 0 } })).toEqual([items[0], items[1], items[3]]);
  });

  test('unique index cannot serve membership with null-class entries without a prefix', () => {
    const manager = new IndexManager([{ id: 1, v: null }, { id: 2, v: 'x' }]);
    manager.createIndex({ v: 1 }, { unique: true });
    expect(manager.getCandidates({ v: { $in: [null] } })).toBeNull();
  });
  test('partial indexes contain only documents matching their filter', () => {
    const items = [
      { id: 1, active: true, email: 'a@example.com' },
      { id: 2, active: false, email: 'a@example.com' },
      { id: 3, active: true, email: 'b@example.com' },
      { id: 4, active: true },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ email: 1 }, { partialFilterExpression: { active: true } });
    expect(manager.getIndexes()).toEqual([
      { v: 2, key: { email: 1 }, name: 'email_1', partialFilterExpression: { active: true } },
    ]);
    expect(manager.getCandidates({ active: true, email: 'a@example.com' })).toEqual([items[0]]);
    expect(manager.getCandidates({ email: 'a@example.com' })).toBeNull();
  });

  test('partial index planner requires a provable exact filter implication', () => {
    const manager = new IndexManager([
      { id: 1, active: true, age: 30, email: 'a@example.com' },
      { id: 2, active: true, age: 40, email: 'b@example.com' },
      { id: 3, active: false, age: 50, email: 'c@example.com' },
    ]);
    manager.createIndex({ email: 1 }, { partialFilterExpression: { active: true, age: { $gt: 20 } } });
    expect(manager.getCandidates({
      active: true, age: { $gt: 20 }, email: 'a@example.com',
    })).toEqual([{ id: 1, active: true, age: 30, email: 'a@example.com' }]);
    expect(manager.getCandidates({ active: true, age: { $gt: 25 }, email: 'a@example.com' })).toBeNull();
    expect(manager.getCandidates({ active: true, email: 'a@example.com' })).toBeNull();
    expect(manager.getCandidates({ active: false, email: 'a@example.com' })).toBeNull();
  });

  test('unique partial indexes validate only documents inside the partial filter', () => {
    const manager = new IndexManager([
      { id: 1, active: true, email: 'same@example.com' },
      { id: 2, active: false, email: 'same@example.com' },
    ]);
    manager.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { active: true } });
    expect(manager.getIndexes()).toEqual([
      { v: 2, key: { email: 1 }, name: 'email_1', unique: true, partialFilterExpression: { active: true } },
    ]);
    const duplicate = new IndexManager([
      { active: true, email: 'same@example.com' },
      { active: true, email: 'same@example.com' },
    ]);
    expect(() => duplicate.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { active: true } }))
      .toThrow(/duplicate key violates unique index/);
  });

  test('validates partial filter definitions and prevents sparse/partial combinations', () => {
    const manager = new IndexManager([{ active: true, email: 'a@example.com' }]);
    expect(() => manager.createIndex({ email: 1 }, { partialFilterExpression: {} }))
      .toThrow(/non-empty plain object/);
    expect(() => manager.createIndex({ email: 1 }, { partialFilterExpression: { $or: [{ active: true }] } }))
      .toThrow(/field predicates only/);
    expect(() => manager.createIndex({ email: 1 }, { partialFilterExpression: { active: { $unknown: true } } }))
      .toThrow(/unknown query operator/);
    expect(() => manager.createIndex({ email: 1 }, { sparse: true, partialFilterExpression: { active: true } }))
      .toThrow(/cannot be combined/);
  });
  
  test('wraps unsupported partial-filter values in an index definition error', () => {
    const manager = new IndexManager([{ active: true, email: 'a@example.com' }]);
    expect(() => manager.createIndex({ email: 1 }, {
      partialFilterExpression: { active: new Map() },
    })).toThrow(/partialFilterExpression contains an unsupported value/);
  });

  test('falls back when a query cannot be compared safely with a partial filter', () => {
    const manager = new IndexManager([{ active: true, email: 'a@example.com' }]);
    manager.createIndex({ email: 1 }, { partialFilterExpression: { active: true } });
    expect(manager.getCandidates({ active: () => true, email: 'a@example.com' })).toBeNull();
  });

  test('multikey indexes union array elements for $in and intersect them for $all', () => {
    const items = [
      { id: 1, tags: ['a', 'b'] },
      { id: 2, tags: ['b', 'c'] },
      { id: 3, tags: 'c' },
      { id: 4, tags: ['a', 'b', 'a'] },
      { id: 5, tags: [] },
      { id: 6 },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tags: 1 });
    expect(manager.getCandidates({ tags: { $in: ['a', 'c'] } })).toEqual([items[0], items[1], items[2], items[3]]);
    expect(manager.getCandidates({ tags: { $all: ['a', 'b'] } })).toEqual([items[0], items[3]]);
    expect(manager.getCandidates({ tags: ['a', 'b'] })).toEqual([items[0]]);
    expect(manager.getCandidates({ tags: { $nin: ['a'] } })).toBeNull();
    expect(manager.getCandidates({ tags: { $all: [] } })).toBeNull();
  });

  test('handles invalid and non-overlapping multikey membership operands', () => {
    const items = [
      { id: 1, tags: ['a'] },
      { id: 2, tags: ['b'] },
      { id: 3, tags: ['a', 'b'] },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tags: 1 });

    expect(manager.getCandidates({ tags: { $in: 'a' } })).toEqual([]);
    expect(manager.getCandidates({ tags: { $all: 'a' } })).toEqual([]);
    expect(manager.getCandidates({ tags: { $all: ['missing'] } })).toEqual([]);
    expect(manager.getCandidates({ tags: { $all: ['a', 'b'] } })).toEqual([items[2]]);
  });
  
  test('falls back when a membership operand cannot be encoded as an index key', () => {
    const manager = new IndexManager([{ tags: ['a', 'b'] }]);
    manager.createIndex({ tags: 1 });
    expect(manager.getCandidates({ tags: { $in: [new Map()] } })).toBeNull();
  });

  test('uses the equality-prefix candidates when membership lookup must fall back', () => {
    const items = [
      { id: 1, tenant: 'a', tags: ['x'] },
      { id: 2, tenant: 'a', tags: ['y'] },
      { id: 3, tenant: 'b', tags: ['x'] },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tenant: 1, tags: 1 });

    expect(manager.getCandidates({ tenant: 'a', tags: { $in: [new Map()] } }))
      .toEqual([items[0], items[1]]);
  });

  test('uses equality-prefix candidates when unique or sparse $in includes undefined', () => {
    const uniqueItems = [
      { id: 1, tenant: 'a', email: 'alice@example.com' },
      { id: 2, tenant: 'a' },
      { id: 3, tenant: 'b', email: 'bob@example.com' },
    ];
    const unique = new IndexManager(uniqueItems);
    unique.createIndex({ tenant: 1, email: 1 }, { unique: true });
    expect(unique.getCandidates({
      tenant: 'a',
      email: { $in: [undefined, 'alice@example.com'] },
    })).toEqual([uniqueItems[0], uniqueItems[1]]);

    const sparseItems = [
      { id: 1, tenant: 'a', email: 'alice@example.com' },
      { id: 2, tenant: 'a' },
      { id: 3, tenant: 'b', email: 'bob@example.com' },
    ];
    const sparse = new IndexManager(sparseItems);
    sparse.createIndex({ tenant: 1, email: 1 }, { sparse: true });
    expect(sparse.getCandidates({
      tenant: 'a',
      email: { $in: [undefined, 'alice@example.com'] },
    })).toEqual([sparseItems[0], sparseItems[1]]);
  });


  test('compound multikey indexes support membership after an equality prefix', () => {
    const items = [
      { id: 1, tenant: 'a', tags: ['vip', 'active'] },
      { id: 2, tenant: 'b', tags: ['vip'] },
      { id: 3, tenant: 'a', tags: ['active'] },
      { id: 4, tenant: 'a', tags: 'vip' },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tenant: 1, tags: 1 });
    expect(manager.getCandidates({ tenant: 'a', tags: { $in: ['vip'] } })).toEqual([items[0], items[3]]);
    expect(manager.getCandidates({ tags: { $in: ['vip'] } })).toBeNull();
  });

  test('multikey indexes preserve direct array equality and do not accelerate range scans', () => {
    const items = [
      { id: 1, tags: ['a', 'b'] },
      { id: 2, tags: ['a'] },
      { id: 3, tags: 'a' },
    ];
    const manager = new IndexManager(items);
    manager.createIndex({ tags: 1 });
    expect(manager.getCandidates({ tags: ['a', 'b'] })).toEqual([items[0]]);
    expect(manager.getCandidates({ tags: { $gt: 'a' } })).toBeNull();
  });

  test('unique multikey indexes deduplicate repeated elements within a document but reject cross-document duplicates', () => {
    const manager = new IndexManager([{ tags: ['a', 'a'] }, { tags: ['b'] }]);
    manager.createIndex({ tags: 1 }, { unique: true });
    const duplicate = new IndexManager([{ tags: ['a', 'b'] }, { tags: ['c', 'a'] }]);
    expect(() => duplicate.createIndex({ tags: 1 }, { unique: true }))
      .toThrow(/duplicate key violates unique index/);
  });

  test('compound multikey indexes reject documents with arrays in multiple indexed fields', () => {
    const manager = new IndexManager([{ tags: ['a'], roles: ['admin'] }]);
    expect(() => manager.createIndex({ tags: 1, roles: 1 }))
      .toThrow(/more than one array field/);
    expect(manager.getIndexes()).toEqual([]);
  });
});
