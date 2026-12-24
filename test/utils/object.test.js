import {
  deleteByPath,
  getByPath,
  isSafeKey,
  objClone,
  objPathResolve,
  objValueResolve,
  setByPath,
  setOwnProperty,
  sortDocuments,
  deepEqual,
  isPlainObject,
} from '../../src/utils/object.js';

describe('object helpers', () => {
  test('setByPath tolerates null root without throwing', () => {
    expect(() => setByPath(null, 'a.b', 1)).not.toThrow();
    expect(() => setByPath(null, 'a', 1)).not.toThrow();
    expect(setByPath(null, 'a', 1)).toBeUndefined();
  });

  test('setByPath writes legal constructor/prototype keys as own data properties', () => {
    const obj = {};
    setByPath(obj, 'constructor', 1);
    setByPath(obj, 'prototype', true);
    expect(obj.constructor).toBe(1);
    expect(obj.prototype).toBe(true);
  });

  test('setByPath nests through legal constructor/prototype segments without root fallback', () => {
    const obj = {};
    setByPath(obj, 'x.constructor.y', 5);
    expect(obj).toEqual({ x: { constructor: { y: 5 } } });
    expect(Object.prototype.hasOwnProperty.call(obj, 'y')).toBe(false);
  });

  test('setByPath aborts the whole write when the path contains __proto__', () => {
    const obj = { x: {} };
    setByPath(obj, 'x.__proto__.y', 1);
    setByPath(obj, 'x.__proto__', 1);
    setByPath(obj, '__proto__.y', 1);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'y')).toBe(false);
    expect(obj).toEqual({ x: {} });
  });

  test('setByPath strict mode keeps rejecting constructor/prototype segments', () => {
    const obj = { a: { constructor: { b: 1 } } };
    setByPath(obj, 'a.constructor.b', 2, true);
    expect(obj).toEqual({ a: { constructor: { b: 1 } } });
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'b')).toBe(false);
  });

  test('setByPath aborts __proto__ last key, writes unsafe names as data keys otherwise', () => {
    const obj = { a: 1, x: {} };
    setByPath(obj, 'x.__proto__', 1);
    setByPath(obj, '__proto__', 1);
    expect(obj).toEqual({ a: 1, x: {} });
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);

    // Non-strict mode treats constructor/prototype as legal own data keys;
    // the own property only shadows the inherited one and cannot pollute.
    setByPath(obj, 'constructor', 1);
    setByPath(obj, 'prototype', 2);
    expect(obj).toEqual({ a: 1, x: {}, constructor: 1, prototype: 2 });

    const strictObj = { a: 1 };
    setByPath(strictObj, 'constructor', 1, true);
    expect(strictObj).toEqual({ a: 1 });
  });

  test('getByPath returns undefined for missing path', () => {
    expect(getByPath({}, 'missing.path')).toBeUndefined();
  });

  test('deleteByPath removes top-level and nested own keys, ignores missing paths', () => {
    const obj = { a: { b: 1 }, c: 2, nil: null };
    deleteByPath(obj, 'a.b');
    expect(obj).toEqual({ a: {}, c: 2, nil: null });
    deleteByPath(obj, 'a.missing');
    expect(obj).toEqual({ a: {}, c: 2, nil: null });
    deleteByPath(obj, 'c');
    expect(obj).toEqual({ a: {}, nil: null });
    deleteByPath(obj, 'nil.x');
    expect(obj).toEqual({ a: {}, nil: null });
  });

  test('deleteByPath never touches prototypes, even through a own __proto__ data key', () => {
    // Plain objects report '__proto__' as not own, so the delete is a no-op.
    const plain = { a: 1 };
    deleteByPath(plain, '__proto__.polluted');
    expect(Object.prototype).not.toHaveProperty('polluted');

    // Documents deserialized from JSON can carry an own '__proto__' data
    // property; deleting through it must stay scoped to that object.
    const jdoc = JSON.parse('{"a": {"__proto__": {"polluted": true}}}');
    deleteByPath(jdoc, 'a.__proto__.polluted');
    expect(Object.prototype).not.toHaveProperty('polluted');

    // setByPath refuses '__proto__' writes, so the delete of one is refused too.
    const doc = { a: { b: 1 } };
    deleteByPath(doc, 'a.__proto__');
    deleteByPath(doc, '__proto__');
    expect(doc).toEqual({ a: { b: 1 } });
    expect(Object.prototype).not.toHaveProperty('polluted');
  });

  test('setOwnProperty stores doc-controlled keys as own data properties', () => {
    const target = {};
    setOwnProperty(target, 'name', 1);
    setOwnProperty(target, '__proto__', { x: 1 });
    expect(Object.keys(target)).toContain('__proto__');
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
    expect(target.name).toBe(1);
  });

  const pathResolveCases = [
    [{ a: { b: 2 } }, 'a.b', 2],
    [{ a: { b: { c: 3 } } }, 'a.b.c', 3],
    [{}, 'x', undefined],
    [undefined, 'a.b', undefined],
    [{ foo: 'bar' }, '', { foo: 'bar' }],
  ];

  test.concurrent.each(pathResolveCases)('%p, %s -> %p', async (obj, path, expected) => {
    // @ts-ignore
    expect(objPathResolve(obj, path)).toEqual(expected);
  });

  test('objPathResolve returns undefined when intermediate property is null', () => {
    const obj = { a: null };
    expect(objPathResolve(obj, 'a.b')).toBeUndefined();
  });

  test('objPathResolve handles null/undefined roots', () => {
    // function defaults obj to {} when undefined, so empty path returns {}
    expect(objPathResolve(undefined, '')).toEqual({});
    expect(objPathResolve(undefined, 'a')).toBeUndefined();
    expect(objPathResolve(null, 'a')).toBeUndefined();
  });

  const pathValueCases = [
    [{ a: 1 }, 'a', 1],
    [{ a: { b: 2 } }, 'a.b', 2],
    [{}, '', undefined],
    [undefined, 'a', undefined],
  ];

  test.concurrent.each(pathValueCases)('%p, %s -> %p', async (obj, key, expected) => {
    // @ts-ignore
    expect(objValueResolve(obj, key)).toEqual(expected);
  });

  test('objValueResolve reads only own properties, never the prototype chain', () => {
    expect(objValueResolve({ a: 1 }, 'constructor')).toBeUndefined();
    expect(objValueResolve({ a: 1 }, 'toString')).toBeUndefined();
    expect(objValueResolve({ name: 'abc' }, 'name.length')).toBeUndefined();
    expect(objValueResolve({ name: 'abc' }, 'name.0')).toBeUndefined();
  });

  test('objValueResolve returns undefined for null receiver and reads array indices', () => {
    expect(objValueResolve(null, 'a')).toBeUndefined();
    expect(objValueResolve('abc', 'length')).toBeUndefined();
    expect(objValueResolve(42, 'toFixed')).toBeUndefined();
    expect(objValueResolve(['x'], '0')).toBe('x');
  });

  test('objPathResolve does not resolve prototype-chain paths', () => {
    const doc = { name: 'abc', meta: {} };
    expect(objPathResolve(doc, 'constructor.name')).toBeUndefined();
    expect(objPathResolve(doc, 'meta.constructor')).toBeUndefined();
    expect(objPathResolve(doc, 'name.length')).toBeUndefined();
    expect(objPathResolve(doc, 'name.0')).toBeUndefined();
    expect(objPathResolve(doc, 'meta.toString')).toBeUndefined();
  });

  test('objPathResolve still resolves own properties and array indices', () => {
    expect(objPathResolve({ a: [{ b: 2 }] }, 'a.0.b')).toBe(2);
    expect(objPathResolve({ a: { '': 1 } }, 'a.')).toBe(1);
  });

  test('returns primitives and null/undefined unchanged', () => {
    expect(objClone(1)).toBe(1);
    expect(objClone('a')).toBe('a');
    expect(objClone(true)).toBe(true);
    expect(objClone(null)).toBeNull();
    expect(objClone(undefined)).toBeUndefined();
  });

  test('deep clones arrays and nested objects', () => {
    const original = [1, { a: 2 }, [3]];
    const c = objClone(original);
    expect(c).toEqual(original);
    expect(c).not.toBe(original);
    // mutate original nested value
    // @ts-ignore
    original[1].a = 99;
    expect(c[1].a).toBe(2);
  });

  test('clones plain objects', () => {
    const original = { x: { y: 1 }, z: [1, 2] };
    const c = objClone(original);
    expect(c).toEqual(original);
    expect(c).not.toBe(original);
    original.x.y = 5;
    expect(c.x.y).toBe(1);
  });

  test('clones an own __proto__ data key without hijacking the clone prototype', () => {
    const original = {};
    Object.defineProperty(original, '__proto__', {
      value: { marker: 1 },
      writable: true,
      enumerable: true,
      configurable: true,
    });
    original.b = 1;

    const c = objClone(original);

    expect(Object.getPrototypeOf(c)).toBe(Object.prototype);
    expect(c.b).toBe(1);
    expect(Object.keys(c)).toEqual(['__proto__', 'b']);
    expect(c.__proto__).toEqual({ marker: 1 });
  });

  test('preserves circular object references instead of crashing', () => {
    const doc = { name: 'root' };
    doc.self = doc;

    const c = objClone(doc);

    expect(c.name).toBe('root');
    expect(c.self).toBe(c);
    expect(c).not.toBe(doc);
  });

  test('preserves circular array references instead of crashing', () => {
    const arr = [1];
    arr.push(arr);

    const c = objClone(arr);

    expect(c[0]).toBe(1);
    expect(c[1]).toBe(c);
  });

  test('clones shared references once and keeps them shared in the clone', () => {
    const shared = { x: 1 };
    const original = { a: shared, b: shared };

    const c = objClone(original);

    expect(c.a).toBe(c.b);
    expect(c.a).not.toBe(shared);
  });

  test('rejects __proto__, constructor, prototype', () => {
    expect(isSafeKey('__proto__')).toBe(false);
    expect(isSafeKey('constructor')).toBe(false);
    expect(isSafeKey('prototype')).toBe(false);
  });

  test('accepts normal keys', () => {
    expect(isSafeKey('name')).toBe(true);
    expect(isSafeKey('address.zip')).toBe(true);
    expect(isSafeKey('0')).toBe(true);
    expect(isSafeKey('')).toBe(true);
  });

  test('sortDocuments returns docs unchanged when no sort spec', () => {
    const docs = [{ a: 1 }];
    expect(sortDocuments(docs, null)).toBe(docs);
    expect(sortDocuments(docs, 'a')).toBe(docs);
    // {} is a valid spec (with no keys) so it returns a new sorted array
    expect(sortDocuments(docs, {})).toEqual(docs);
  });

  test('sortDocuments returns non-array inputs unchanged when sort spec present', () => {
    expect(sortDocuments(null, { a: 1 })).toBeNull();
    expect(sortDocuments(undefined, { a: 1 })).toBeUndefined();
    expect(sortDocuments('not-array', { a: 1 })).toBe('not-array');
  });

  test('sortDocuments orders mixed types by the MongoDB BSON type order', () => {
    const docs = [{ v: 'abc' }, { v: 10 }, { v: null }, { v: true }, { v: { x: 1 } }];
    const sorted = sortDocuments(docs, { v: 1 }).map((d) => JSON.stringify(d.v));
    expect(sorted).toEqual(['null', '10', '"abc"', '{"x":1}', 'true']);
    expect(sortDocuments(docs, { v: -1 }).map((d) => JSON.stringify(d.v))).toEqual(sorted.slice().reverse());
    // missing field sorts like null, at the front in ascending order
    expect(sortDocuments([{ v: 1 }, {}], { v: 1 }).map((d) => d.v)).toEqual([undefined, 1]);
  });

  test('sortDocuments sorts array fields by their smallest or largest element', () => {
    const docs = [{ v: [5] }, { v: [10, 0] }, { v: [2, 9] }];
    // Ascending compares the smallest elements: 0 < 2 < 5.
    expect(sortDocuments(docs, { v: 1 }).map((d) => JSON.stringify(d.v))).toEqual(['[10,0]', '[2,9]', '[5]']);
    // Descending compares the largest elements: 10 > 9 > 5.
    expect(sortDocuments(docs, { v: -1 }).map((d) => JSON.stringify(d.v))).toEqual(['[10,0]', '[2,9]', '[5]']);
  });

  test('sortDocuments places an empty array before null and missing fields', () => {
    const docs = [{ v: null }, { v: [] }, {}, { v: [3] }];
    expect(sortDocuments(docs, { v: 1 }).map((d) => JSON.stringify(d.v ?? null))).toEqual(['[]', 'null', 'null', '[3]']);
    // Descending reverses everything: the empty array ends up last.
    expect(sortDocuments(docs, { v: -1 }).map((d) => JSON.stringify(d.v ?? null))).toEqual(['[3]', 'null', 'null', '[]']);
    // Two empty arrays compare equal and keep their relative order.
    expect(sortDocuments([{ v: [] }, { v: [] }], { v: 1 })).toEqual([{ v: [] }, { v: [] }]);
  });

  test('sortDocuments rejects direction values other than 1 and -1, like MongoDB', () => {
    const docs = [{ v: 1 }];
    // Numbers other than ±1 fail with MongoDB's 15975 message.
    for (const dir of [0, 2, -2, NaN]) {
      expect(() => sortDocuments(docs, { v: dir })).toThrow(
        /\$sort key ordering must be 1 \(for ascending\) or -1 \(for descending\)/,
      );
    }
    // Non-numeric values fail with the 15974 message.
    expect(() => sortDocuments(docs, { v: 'asc' })).toThrow(/Illegal key in \$sort specification: v: "asc"/);
    expect(() => sortDocuments(docs, { v: null })).toThrow(/Illegal key in \$sort specification: v: null/);
    expect(() => sortDocuments(docs, { v: { meta: 'textScore' } })).toThrow(
      /Illegal key in \$sort specification: v: /,
    );
    // A valid spec still sorts, including multi-key specs.
    expect(sortDocuments([{ v: 2 }, { v: 1 }], { v: 1, w: -1 }).map((d) => d.v)).toEqual([1, 2]);
  });

  describe('deepEqual', () => {
    test('returns true for identical primitives', () => {
      expect(deepEqual(1, 1)).toBe(true);
      expect(deepEqual('a', 'a')).toBe(true);
      expect(deepEqual(true, true)).toBe(true);
      expect(deepEqual(null, null)).toBe(true);
      expect(deepEqual(undefined, undefined)).toBe(true);
    });

    test('returns false for different primitives', () => {
      expect(deepEqual(1, 2)).toBe(false);
      expect(deepEqual('a', 'b')).toBe(false);
      expect(deepEqual(true, false)).toBe(false);
      expect(deepEqual(null, undefined)).toBe(false);
    });

    test('returns true for identical arrays', () => {
      expect(deepEqual([1, 2, 3], [1, 2, 3])).toBe(true);
      expect(deepEqual([{ a: 1 }, [2, 3]], [{ a: 1 }, [2, 3]])).toBe(true);
    });

    test('returns false for different arrays', () => {
      expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
      expect(deepEqual([1, 2], [1, 3])).toBe(false);
      expect(deepEqual([], [1])).toBe(false);
    });

    test('returns true for identical plain objects', () => {
      expect(deepEqual({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
      expect(deepEqual({ a: { b: 1 } }, { a: { b: 1 } })).toBe(true);
    });

    test('returns false for different plain objects', () => {
      expect(deepEqual({ a: 1 }, { a: 2 })).toBe(false);
      expect(deepEqual({ a: 1 }, { b: 1 })).toBe(false);
      expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    });

    test('handles nested structures', () => {
      const obj1 = { arr: [{ obj: { a: 1 } }] };
      const obj2 = { arr: [{ obj: { a: 1 } }] };
      expect(deepEqual(obj1, obj2)).toBe(true);
    });

    test('returns false for different types', () => {
      expect(deepEqual({}, [])).toBe(false);
      expect(deepEqual(1, '1')).toBe(false);
      expect(deepEqual(null, {})).toBe(false);
    });

    test('handles Date objects (for query values)', () => {
      const d1 = new Date('2020-01-01T00:00:00Z');
      const d2 = new Date('2020-01-01T00:00:00Z');
      const d3 = new Date('2021-01-01T00:00:00Z');
      expect(deepEqual(d1, d2)).toBe(true);
      expect(deepEqual(d1, d3)).toBe(false);
      expect(deepEqual(d1, '2020-01-01')).toBe(false);
    });
  });

  describe('isPlainObject', () => {
    test('returns true for plain objects', () => {
      expect(isPlainObject({})).toBe(true);
      expect(isPlainObject({ a: 1 })).toBe(true);
      expect(isPlainObject(Object.create(null))).toBe(true);
    });

    test('returns false for non-plain objects', () => {
      expect(isPlainObject(null)).toBe(false);
      expect(isPlainObject(undefined)).toBe(false);
      expect(isPlainObject([])).toBe(false);
      expect(isPlainObject(new Date())).toBe(false);
      expect(isPlainObject(/regex/)).toBe(false);
      expect(isPlainObject(new Map())).toBe(false);
      expect(isPlainObject(new Set())).toBe(false);
      expect(isPlainObject(function() {})).toBe(false);
      expect(isPlainObject(1)).toBe(false);
      expect(isPlainObject('str')).toBe(false);
    });

    test('returns false for class instances', () => {
      class Custom {}
      expect(isPlainObject(new Custom())).toBe(false);
    });
  });
});
