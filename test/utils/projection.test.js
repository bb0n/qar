import { projectCollection, projectItem } from '../../src/utils/projection.js';

describe('projection utility', () => {
  test('include fields and exclude _id when specified', () => {
    const user = { _id: '1', name: 'Alice', email: 'a@a', role: 'admin' };
    const proj = { name: 1, email: 1, _id: 0 };
    expect(projectItem(user, proj)).toEqual({ name: 'Alice', email: 'a@a' });
  });

  test('exclude password field', () => {
    const u = { id: 1, name: 'Bob', password: 'secret' };
    expect(projectItem(u, { password: 0 })).toEqual({ id: 1, name: 'Bob' });
  });

  test('$slice positive returns first N elements', () => {
    const post = { tags: ['a', 'b', 'c', 'd'] };
    expect(projectItem(post, { tags: { $slice: 2 } })).toEqual({ tags: ['a', 'b'] });
  });

  test('$slice negative returns last N elements', () => {
    const post = { comments: [1, 2, 3, 4, 5] };
    expect(projectItem(post, { comments: { $slice: -2 } })).toEqual({ comments: [4, 5] });
  });

  test('$slice [skip, limit] form skips and limits like MongoDB', () => {
    const post = { tags: [1, 2, 3, 4, 5] };
    expect(projectItem(post, { tags: { $slice: [1, 2] } })).toEqual({ tags: [2, 3] });
    // Negative skip counts from the end, then takes up to limit.
    expect(projectItem(post, { tags: { $slice: [-3, 2] } })).toEqual({ tags: [3, 4] });
    // Skip past the end yields an empty array.
    expect(projectItem(post, { tags: { $slice: [100, 2] } })).toEqual({ tags: [] });
    // Limit beyond the remaining elements returns everything left.
    expect(projectItem(post, { tags: { $slice: [3, 100] } })).toEqual({ tags: [4, 5] });
  });

  test('projections never merge through a own __proto__ key into Object.prototype', () => {
    // Documents deserialized from JSON can carry an own '__proto__' data
    // property. Merging a projected subtree for it must not route through the
    // inherited getter (which returns Object.prototype) or the setter.
    const doc = JSON.parse('{"name":"x","__proto__":{"polluted":true,"x":5}}');
    const res = projectItem(doc, { '__proto__.x': 1 });
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.prototype).not.toHaveProperty('x');
    expect(Object.getPrototypeOf(res)).toBe(Object.prototype);
    expect(res.name).toBeUndefined();
    // The subtree is kept as an own data property, like JSON.parse does.
    expect(Object.prototype.hasOwnProperty.call(res, '__proto__')).toBe(true);
  });

  test('exclusion projection copies a own __proto__ field without swapping the prototype', () => {
    const doc = JSON.parse('{"name":"x","__proto__":{"polluted":true}}');
    const res = projectItem(doc, { name: 0 });
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.getPrototypeOf(res)).toBe(Object.prototype);
    // The field survives the deep copy as an own data property.
    expect(Object.prototype.hasOwnProperty.call(res, '__proto__')).toBe(true);
  });

  test('$slice rejects invalid specs like MongoDB', () => {
    const post = { tags: [1, 2, 3] };
    expect(() => projectItem(post, { tags: { $slice: [1, -2] } })).toThrow(/\$slice/);
    expect(() => projectItem(post, { tags: { $slice: [1] } })).toThrow(/\$slice/);
    expect(() => projectItem(post, { tags: { $slice: 'x' } })).toThrow(/\$slice/);
    expect(() => projectItem(post, { tags: { $slice: [1, 2, 3] } })).toThrow(/\$slice/);
    expect(() => projectItem(post, { tags: { $slice: [true, 2] } })).toThrow(/skip must be a finite number/);
    expect(() => projectItem(post, { tags: { $slice: [1, 'x'] } })).toThrow(/limit must be a positive number/);
  });

  test('$slice operator restrictions match MongoDB', () => {
    const item = { a: [1, 2, 3], b: [4, 5, 6] };
    // $slice cannot be combined with other operators on the same field.
    expect(() => projectItem(item, { a: { $slice: 2, $elemMatch: {} } })).toThrow(/cannot be combined/);
    expect(() => projectItem(item, { a: { $elemMatch: {}, $size: 2 } })).toThrow(/cannot be combined/);
    // $slice is an exclusion operator and cannot appear in an inclusion projection.
    expect(() => projectItem(item, { a: 1, b: { $slice: 2 } })).toThrow(/cannot use \$slice on field "b"/);
    // A positional-projection field must carry a truthy include value.
    expect(() => projectItem(item, { 'a.$': 0 })).toThrow(/unsupported projection value/);
    // A $slice path whose parent is not traversable leaves the document untouched.
    expect(projectItem({ a: 'scalar', b: 1 }, { 'a.slice': { $slice: 2 } })).toEqual({ a: 'scalar', b: 1 });
  });

  test('nested path $slice (exclusion mode) applies to dotted paths', () => {
    const post = { meta: { tags: ['a', 'b', 'c', 'd'], nested: { arr: [1, 2, 3, 4] } } };
    const proj = { 'meta.tags': { $slice: 2 }, 'meta.nested.arr': { $slice: -2 } };
    expect(projectItem(post, proj)).toEqual({ meta: { tags: ['a', 'b'], nested: { arr: [3, 4] } } });
  });

  test('$elemMatch projection returns only first matching element', () => {
    const post = {
      comments: [
        { author: 'Bob', likes: 5 },
        { author: 'Alice', likes: 12 },
        { author: 'Alice', likes: 3 },
      ],
    };
    const res = projectItem(post, { comments: { $elemMatch: { likes: { $gt: 10 } } } });
    expect(res).toEqual({ comments: [{ author: 'Alice', likes: 12 }] });
  });

  test('collection projection maps items', () => {
    const items = [
      { id: 1, v: 'x' },
      { id: 2, v: 'y' },
    ];
    expect(projectCollection(items, { v: 1 })).toEqual([{ v: 'x' }, { v: 'y' }]);
  });

  test('positional $ returns first matching element (simple subfield)', () => {
    const post = {
      comments: [
        { author: 'Bob', likes: 5 },
        { author: 'Alice', likes: 12 },
      ],
    };
    const q = { 'comments.author': 'Alice' };
    const res = projectItem(post, { 'comments.$': 1 }, q);
    expect(res).toEqual({ comments: [{ author: 'Alice', likes: 12 }] });
  });

  test('positional $ with $and combinator', () => {
    const post = {
      comments: [
        { author: 'Bob', likes: 5 },
        { author: 'Alice', likes: 12 },
        { author: 'Alice', likes: 3 },
      ],
    };
    const q = { $and: [{ 'comments.author': 'Alice' }, { 'comments.likes': { $gt: 10 } }] };
    const res = projectItem(post, { 'comments.$': 1 }, q);
    expect(res).toEqual({ comments: [{ author: 'Alice', likes: 12 }] });
  });

  test('positional $ with no matching predicate leaves field out', () => {
    const post = { comments: [{ author: 'X' }] };
    const res = projectItem(post, { 'comments.$': 1 }, {});
    expect(res).toEqual({});
  });

  test('$elemMatch with empty condition yields no match', () => {
    const post = { comments: [{ author: 'A', likes: 1 }] };
    const res = projectItem(post, { comments: { $elemMatch: {} } });
    expect(res).toEqual({});
  });

  test('exclusion nested path deletion', () => {
    const item = { meta: { tags: ['a', 'b'], nested: { x: 1 } }, other: 1 };
    const res = projectItem(item, { 'meta.tags': 0 });
    expect(res).toEqual({ meta: { nested: { x: 1 } }, other: 1 });
  });

  test('dotted-path include traverses arrays of embedded documents', () => {
    // Mirrors the official MongoDB "instock.qty" projection example.
    const item = {
      _id: 1,
      item: 'abc',
      instock: [{ warehouse: 'A', qty: 35 }, { warehouse: 'C', qty: 15 }],
    };
    expect(projectItem(item, { 'instock.qty': 1 })).toEqual({
      _id: 1,
      instock: [{ qty: 35 }, { qty: 15 }],
    });
    // Elements keep their position even when the subfield is absent.
    const sparse = { instock: [{ qty: 1 }, { warehouse: 'B' }, 'scalar'] };
    expect(projectItem(sparse, { 'instock.qty': 1 })).toEqual({ instock: [{ qty: 1 }, {}, {}] });
  });

  test('dotted-path include keeps sibling projections on the shared array', () => {
    const item = { instock: [{ warehouse: 'A', qty: 35, size: 1 }, { warehouse: 'C', qty: 15, size: 2 }] };
    expect(projectItem(item, { 'instock.warehouse': 1, 'instock.qty': 1 })).toEqual({
      instock: [{ warehouse: 'A', qty: 35 }, { warehouse: 'C', qty: 15 }],
    });
  });

  test('dotted-path exclusion removes the subfield from every array element', () => {
    const item = {
      _id: 1,
      instock: [{ warehouse: 'A', qty: 35 }, { warehouse: 'C', qty: 15 }],
    };
    expect(projectItem(item, { 'instock.warehouse': 0 })).toEqual({
      _id: 1,
      instock: [{ qty: 35 }, { qty: 15 }],
    });
  });

  test('dotted-path include addresses array elements by numeric index', () => {
    const item = { instock: [{ qty: 35 }, { qty: 15 }] };
    expect(projectItem(item, { 'instock.0.qty': 1 })).toEqual({ instock: [{ qty: 35 }] });
    // An index past the end omits the field entirely.
    expect(projectItem(item, { 'instock.5.qty': 1 })).toEqual({});
    // A numeric index present but subfield missing also omits the path.
    expect(projectItem(item, { 'instock.0.missing': 1 })).toEqual({});
  });

  test('positional and element-wise projections of the same array combine', () => {
    const item = { instock: [{ qty: 35 }, { qty: 15 }] };
    expect(projectItem(item, { 'instock.0.qty': 1, 'instock.qty': 1 })).toEqual({
      instock: [{ qty: 35 }, { qty: 15 }],
    });
  });

  test('dotted-path exclusion tolerates non-traversable and absent parents', () => {
    // Parent is a scalar: nothing to remove.
    expect(projectItem({ a: 'x', b: 1 }, { 'a.b': 0 })).toEqual({ a: 'x', b: 1 });
    // Parent exists but lacks the subfield: nothing to remove.
    expect(projectItem({ a: { other: 1 }, b: 1 }, { 'a.b': 0 })).toEqual({ a: { other: 1 }, b: 1 });
  });

  test('projectCollection returns non-array unchanged', () => {
    expect(projectCollection(null, { v: 1 })).toBeNull();
  });

  test('projectCollection with falsy projection returns copies', () => {
    const items = [{ a: 1 }];
    expect(projectCollection(items, null)).toEqual([{ a: 1 }]);
  });

  test('projectItem with falsy projection returns copy', () => {
    const item = { a: 1, b: 2 };
    expect(projectItem(item, null)).toEqual({ a: 1, b: 2 });
  });

  test('unsupported projection values throw instead of degrading silently', () => {
    const item = { name: 'A', age: 30 };
    expect(() => projectItem(item, { name: 'foo' })).toThrow(/unsupported projection value/);
    expect(() => projectItem(item, { a: 1, b: 0 })).toThrow(/cannot exclude field "b"/);
    expect(() => projectItem(item, { a: 0, b: 1 })).toThrow(/cannot include field "b"/);
  });

  test('nested object spec is equivalent to the dotted form like MongoDB', () => {
    const item = { name: 'A', addr: { city: 'NY', zip: 10001 } };
    // SERVER-6468: nested inclusion projects only the named subfields.
    expect(projectItem(item, { addr: { city: 1 } })).toEqual({ addr: { city: 'NY' } });
    // An empty sub-projection is invalid in MongoDB.
    expect(() => projectItem(item, { addr: {} })).toThrow(/empty sub-projection/);
  });

  test('sibling dotted projections merge into one nested result', () => {
    const item = { meta: { x: 1, y: 2, z: 3 }, other: true };
    expect(projectItem(item, { 'meta.x': 1, 'meta.y': 1 })).toEqual({ meta: { x: 1, y: 2 } });
    // Nested-object form of the same projection produces the identical result.
    expect(projectItem(item, { meta: { x: 1, y: 1 } })).toEqual({ meta: { x: 1, y: 2 } });
  });

  test('_id has special projection semantics like MongoDB', () => {
    const item = { _id: 1, name: 'A', age: 30 };
    // _id-only projections resolve to their own mode.
    expect(projectItem(item, { _id: 1 })).toEqual({ _id: 1 });
    expect(projectItem(item, { _id: 0 })).toEqual({ name: 'A', age: 30 });
    // _id is included by default in inclusion projections and may be opted out.
    expect(projectItem(item, { name: 1 })).toEqual({ _id: 1, name: 'A' });
    expect(projectItem(item, { name: 1, _id: 0 })).toEqual({ name: 'A' });
    // _id may also be explicitly kept in exclusion projections.
    expect(projectItem(item, { age: 0, _id: 1 })).toEqual({ _id: 1, name: 'A' });
    // Unsupported _id values throw like any other field.
    expect(() => projectItem(item, { _id: 'x' })).toThrow(/unsupported projection value/);
  });

  test('non-zero numeric include values are treated as true like MongoDB', () => {
    const item = { name: 'A', age: 30 };
    expect(projectItem(item, { name: 2 })).toEqual({ name: 'A' });
    expect(projectItem(item, { name: true })).toEqual({ name: 'A' });
    expect(projectItem(item, { name: false })).toEqual({ age: 30 });
    // Mixing an exclusion with an inclusion still throws, regardless of value form.
    expect(() => projectItem(item, { name: false, age: 1 })).toThrow(/cannot include field "age"/);
  });

  test('positional $ with query $elemMatch on query field', () => {
    const post = {
      comments: [
        { author: 'Bob', likes: 5 },
        { author: 'Alice', likes: 12 },
      ],
    };
    const q = { comments: { $elemMatch: { likes: { $gt: 10 } } } };
    const res = projectItem(post, { 'comments.$': 1 }, q);
    expect(res).toEqual({ comments: [{ author: 'Alice', likes: 12 }] });
  });

  test('positional $ with empty $elemMatch in query yields no match', () => {
    const post = { comments: [{ author: 'A', likes: 1 }] };
    const q = { comments: { $elemMatch: {} } };
    const res = projectItem(post, { 'comments.$': 1 }, q);
    expect(res).toEqual({});
  });

  test('positional $ with non-object $elemMatch in query yields no match', () => {
    const post = { comments: [{ author: 'A', likes: 1 }] };
    const q = { comments: { $elemMatch: 'x' } };
    const res = projectItem(post, { 'comments.$': 1 }, q);
    expect(res).toEqual({});
  });

  test('$elemMatch projection with non-object spec yields no match', () => {
    const post = { comments: [{ author: 'A', likes: 1 }] };
    const res = projectItem(post, { comments: { $elemMatch: null } });
    expect(res).toEqual({});
  });

  test('$slice on non-array returns original value', () => {
    const item = { tags: 'not-array' };
    const res = projectItem(item, { tags: { $slice: 2 } });
    expect(res).toEqual({ tags: 'not-array' });
  });

  test('include mode includes _id by default', () => {
    const user = { _id: 'abc', name: 'Zoe' };
    const res = projectItem(user, { name: 1 });
    expect(res).toEqual({ name: 'Zoe', _id: 'abc' });
  });

  test('exclusion mode applies $slice when specified', () => {
    const item = { a: [1, 2, 3], b: [4, 5, 6] };
    const res = projectItem(item, { a: 0, b: { $slice: 1 } });
    expect(res).toEqual({ a: undefined, b: [4] });
  });

  test('$slice alone is an exclusion projection like MongoDB', () => {
    const item = { a: [1, 2, 3], b: 'keep', c: 'also' };
    // $slice by itself returns all other fields.
    const alone = projectItem(item, { a: { $slice: 2 } });
    expect(alone).toEqual({ a: [1, 2], b: 'keep', c: 'also' });
    // _id may still be excluded alongside it.
    const withId = projectItem({ _id: 1, a: [1, 2, 3], b: 'keep' }, { _id: 0, a: { $slice: 1 } });
    expect(withId).toEqual({ a: [1], b: 'keep' });
  });

  test('$elemMatch counts as inclusion and rejects mixing with exclusions', () => {
    const item = { a: [{ v: 1 }, { v: 2 }], b: 3 };
    expect(() => projectItem(item, { b: 0, a: { $elemMatch: { v: 2 } } })).toThrow(/cannot include field "a"/);
  });

  test('$slice with 0 returns empty array', () => {
    const item = { tags: [1, 2, 3] };
    const res = projectItem(item, { tags: { $slice: 0 } });
    expect(res).toEqual({ tags: [] });
  });

  test('positional $ with missing query (null) leaves out field', () => {
    const post = { comments: [{ author: 'X' }] };
    const res = projectItem(post, { 'comments.$': 1 });
    expect(res).toEqual({});
  });

  test('positional $ with invalid $and combinator (non-array) is ignored', () => {
    const post = {
      comments: [
        { author: 'Bob', likes: 5 },
        { author: 'Alice', likes: 12 },
      ],
    };
    const q = { $and: { 'comments.author': 'Alice' } };
    const res = projectItem(post, { 'comments.$': 1 }, q);
    expect(res).toEqual({});
  });

  test('exclusion mode nested $slice applies correctly', () => {
    const item = { meta: { tags: [1, 2, 3] }, other: 1 };
    const res = projectItem(item, { other: 0, 'meta.tags': { $slice: 1 } });
    expect(res).toEqual({ meta: { tags: [1] } });
  });

  test('setByPath rejects __proto__ key to prevent prototype pollution', () => {
    const item = { x: { y: 1 } };
    const res = projectItem(item, { '__proto__.polluted': 1 });
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(res).toEqual({});
  });

  test('setByPath writes legal constructor/prototype data keys instead of dropping them', () => {
    const item = { constructor: { x: 1 } };
    const res = projectItem(item, { 'constructor.x': 1 });
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'x')).toBe(false);
    expect(res).toEqual({ constructor: { x: 1 } });
  });
});
