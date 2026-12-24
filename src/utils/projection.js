import { evaluateCondition } from './applyQuery.js';
import { getByPath, objClone, objValueResolve, setByPath, setOwnProperty } from './object.js';
import { typeOf } from './typeOf.js';

const collectArrayFieldConditions = (query, arrayField, acc = []) => {
  if (!query || typeOf(query) !== 'object') return acc;

  if (typeOf(query.$and) === 'array') {
    for (const q of query.$and) collectArrayFieldConditions(q, arrayField, acc);
    return acc;
  }

  for (const key of Object.keys(query)) {
    if (key === '$and' || key === '$or' || key === '$not' || key === '$nor') {
      continue;
    }

    if (
      key === arrayField &&
      query[key] &&
      typeOf(query[key]) === 'object' &&
      Object.prototype.hasOwnProperty.call(query[key], '$elemMatch')
    ) {
      acc.push({ type: 'elemMatch', cond: query[key].$elemMatch });
    }

    if (key.startsWith(arrayField + '.')) {
      const sub = key.slice(arrayField.length + 1);
      acc.push({ type: 'subfield', subfield: sub, cond: query[key] });
    }
  }

  return acc;
};

const makePositionalPredicate = (query, arrayField) => {
  const conds = collectArrayFieldConditions(query, arrayField);

  if (conds.length === 0) return null;

  return (elem) => {
    for (const c of conds) {
      if (c.type === 'elemMatch') {
        if (typeOf(c.cond) !== 'object') return false;
        const keys = Object.keys(c.cond);
        if (keys.length === 0) return false;
        for (const k of keys) {
          const v = objValueResolve(elem, k);
          if (!evaluateCondition(v, c.cond[k])) return false;
        }
      } else if (c.type === 'subfield') {
        const v = objValueResolve(elem, c.subfield);
        if (!evaluateCondition(v, c.cond)) return false;
      }
    }
    return true;
  };
};

const elementMatchesCondition = (elem, cond) => {
  if (!cond || typeOf(cond) !== 'object') return false;

  const keys = Object.keys(cond);
  if (keys.length === 0) return false;
  for (const k of keys) {
    const v = objValueResolve(elem, k);
    if (!evaluateCondition(v, cond[k])) return false;
  }
  return true;
};

const isIncludeValue = (v) => typeOf(v) === 'number' ? v !== 0 : v === true;
const isExcludeValue = (v) => v === 0 || v === false;

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// MongoDB accepts embedded-field projections in the nested form
// ({ field: { nested: <value> } }), which is equivalent to the dotted form.
// Flatten nested sub-projections into dotted-path specs up front so the rest
// of the projection logic only deals with dotted paths.
const flattenProjection = (projection, prefix = '', out = {}) => {
  for (const key of Object.keys(projection)) {
    const value = projection[key];
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeOf(value) === 'object' && value !== null && !hasOwn(value, '$slice') && !hasOwn(value, '$elemMatch') && !Object.keys(value).some((k) => k.startsWith('$'))) {
      if (Object.keys(value).length === 0) {
        throw new Error(`[projection] an empty sub-projection is not a valid value (at "${path}")`);
      }
      flattenProjection(value, path, out);
      continue;
    }
    out[path] = value;
  }
  return out;
};

// MongoDB $slice projection: single-number form counts from the front (positive)
// or the back (negative); the [skip, limit] form skips first (negative counts
// from the end) and returns up to a positive limit. Non-array values pass through.
const applySlice = (value, spec) => {
  if (typeOf(value) !== 'array') return value;

  let skip = 0;
  let limit;

  if (typeOf(spec) === 'array') {
    if (spec.length !== 2) {
      throw new Error('[projection] invalid $slice spec: expected [skip, limit] with two elements');
    }
    const [rawSkip, rawLimit] = spec;
    if (typeOf(rawSkip) !== 'number' || !Number.isFinite(rawSkip)) {
      throw new Error('[projection] invalid $slice spec: skip must be a finite number');
    }
    if (typeOf(rawLimit) !== 'number' || !Number.isFinite(rawLimit) || rawLimit <= 0) {
      throw new Error('[projection] invalid $slice spec: limit must be a positive number');
    }
    skip = rawSkip;
    limit = rawLimit;
  } else if (typeOf(spec) === 'number' && Number.isFinite(spec)) {
    limit = spec;
  } else {
    throw new Error('[projection] invalid $slice spec: expected a number or [skip, limit]');
  }

  if (limit === 0) return [];
  // Single-number negative form: the last |limit| elements.
  if (limit < 0) return value.slice(limit);
  const length = value.length;
  const start = skip < 0 ? Math.max(length + skip, 0) : Math.min(skip, length);
  return value.slice(start, start + limit);
};

// Applies a $slice spec at a (possibly dotted) path on a mutable clone.
const sliceByPath = (result, path, spec) => {
  const parts = path.split('.');
  const last = parts.pop();
  let parent = parts.length ? getByPath(result, parts.join('.')) : result;
  if (parent != null && typeOf(parent) !== 'object' && typeOf(parent) !== 'array') return;
  if (parent != null && hasOwn(parent, last)) {
    parent[last] = applySlice(parent[last], spec);
  }
};

// Inclusion projection over a (possibly dotted) path. Array-valued segments are
// traversed element-wise like MongoDB's embedded-document array projection:
// every element keeps its position, and elements missing the subfield project
// as empty documents. Returns the projected subtree rooted at the field path,
// or undefined when the path is absent.
const buildInclude = (value, parts) => {
  if (parts.length === 0) return objClone(value);
  const [head, ...rest] = parts;

  if (typeOf(value) === 'array') {
    // A numeric segment addresses an array element positionally; an
    // out-of-range index makes the whole path absent.
    if (/^\d+$/.test(head)) {
      const index = Number(head);
      if (index >= value.length || !hasOwn(value, head)) return undefined;
      const sub = buildInclude(value[index], rest);
      return sub === undefined ? undefined : [sub];
    }
    return value.map((el) => {
      const sub = buildInclude(el, parts);
      return sub === undefined ? {} : sub;
    });
  }

  if (value == null || typeOf(value) !== 'object' || !hasOwn(value, head)) return undefined;
  const sub = buildInclude(value[head], rest);
  return sub === undefined ? undefined : { [head]: sub };
};

// Merges a projected subtree into the result, sharing intermediate objects so
// sibling projections like {'a.b': 1, 'a.c': 1} accumulate on one 'a'. Arrays
// merge element-wise so projections over the same array field combine.
const mergeInclude = (target, source) => {
  for (const key of Object.keys(source)) {
    const value = source[key];
    // Reading through the inherited '__proto__' getter would return
    // Object.prototype for a key the target does not own, and merging into
    // that pollutes every object. Only own properties participate.
    const targetValue = hasOwn(target, key) ? target[key] : undefined;
    const isMergeableObject = (v) => typeOf(v) === 'object' && v !== null && !Array.isArray(v);
    if (Array.isArray(value) && Array.isArray(targetValue) && targetValue.length > 0) {
      for (let i = 0; i < value.length; i++) {
        if (targetValue[i] === undefined) targetValue[i] = value[i];
        else mergeInclude(targetValue[i], value[i]);
      }
    } else if (isMergeableObject(value) && isMergeableObject(targetValue)) {
      mergeInclude(targetValue, value);
    } else {
      setOwnProperty(target, key, value);
    }
  }
};

// Exclusion over a (possibly dotted) path, traversing array segments in place.
const excludeByPath = (value, parts) => {
  const [head, ...rest] = parts;

  if (typeOf(value) === 'array') {
    for (const el of value) excludeByPath(el, parts);
    return;
  }

  if (value == null || typeOf(value) !== 'object') return;
  if (!hasOwn(value, head)) return;
  if (rest.length === 0) {
    delete value[head];
    return;
  }
  excludeByPath(value[head], rest);
};

const projectItem = (item = {}, projection, query = null) => {
  if (!projection || typeOf(projection) !== 'object') return objClone(item);

  projection = flattenProjection(projection);
  const keys = Object.keys(projection);
  let mode = null;

  for (const key of keys) {
    const v = projection[key];

    // _id is the exception to the include/exclude mixing rule: it may be
    // excluded in an inclusion projection and is included by default anyway,
    // so it never decides the projection mode on its own.
    if (key === '_id') {
      if (!isIncludeValue(v) && !isExcludeValue(v)) {
        throw new Error(`[projection] unsupported projection value for "${key}"`);
      }
      continue;
    }

    if (isIncludeValue(v) || (key.endsWith('.$') && !isExcludeValue(v))) {
      if (mode === 'exclude') throw new Error(`[projection] cannot include field "${key}" in an exclusion projection`);
      mode = 'include';
    } else if (isExcludeValue(v)) {
      if (key.endsWith('.$')) throw new Error(`[projection] unsupported projection value for "${key}"`);
      if (mode === 'include') throw new Error(`[projection] cannot exclude field "${key}" in an inclusion projection`);
      mode = 'exclude';
    } else if (typeOf(v) === 'object' && v !== null && hasOwn(v, '$slice')) {
      if (Object.keys(v).length !== 1) throw new Error(`[projection] invalid projection spec for "${key}": $slice cannot be combined with other operators`);
      applySlice([], v.$slice); // validate the slice spec up front
      if (mode === 'include') throw new Error(`[projection] cannot use $slice on field "${key}" in an inclusion projection`);
      mode = 'exclude';
    } else if (typeOf(v) === 'object' && v !== null && hasOwn(v, '$elemMatch')) {
      if (Object.keys(v).length !== 1) throw new Error(`[projection] invalid projection spec for "${key}": $elemMatch cannot be combined with other operators`);
      if (mode === 'exclude') throw new Error(`[projection] cannot include field "${key}" in an exclusion projection`);
      mode = 'include';
    } else {
      throw new Error(`[projection] unsupported projection value for "${key}"`);
    }
  }

  // A projection that only specifies _id keeps that value's mode.
  if (mode === null && keys.length > 0) {
    mode = isExcludeValue(projection._id) ? 'exclude' : 'include';
  }

  const result = {};

  if (mode === 'include') {
    for (const key of keys) {
      if (key === '_id' && isExcludeValue(projection._id)) continue;

      const spec = projection[key];

      if (key.endsWith('.$')) {
        const arrayField = key.slice(0, -2);
        const arr = getByPath(item, arrayField);
        if (typeOf(arr) === 'array') {
          const pred = makePositionalPredicate(query, arrayField);
          if (pred) {
            const found = arr.find((el) => pred(el));
            if (found !== undefined) setByPath(result, arrayField, [found]);
          }
        }
        continue;
      }

      if (isIncludeValue(spec)) {
        const built = buildInclude(item, key.split('.'));
        if (built !== undefined) mergeInclude(result, built);
        continue;
      }

      // $elemMatch projection (inclusion).
      const arr = getByPath(item, key);
      if (typeOf(arr) === 'array') {
        const found = arr.find((el) => elementMatchesCondition(el, spec.$elemMatch));
        if (found !== undefined) setByPath(result, key, [objClone(found)]);
      }
    }

    if (!isExcludeValue(projection._id) && hasOwn(item, '_id')) result._id = objClone(item._id);
    return result;
  }

  for (const key of Object.keys(item)) setOwnProperty(result, key, objClone(item[key]));

  for (const key of keys) {
    const v = projection[key];
    if (isExcludeValue(v)) excludeByPath(result, key.split('.'));
    else if (typeOf(v) === 'object' && v !== null && hasOwn(v, '$slice')) sliceByPath(result, key, v.$slice);
  }
  return result;
};

const projectCollection = (items = [], projection, query = null) => {
  if (typeOf(items) !== 'array') return items;
  if (!projection || typeOf(projection) !== 'object') return items.map((it) => objClone(it));
  return items.map((it) => projectItem(it, projection, query));
};

export { projectCollection, projectItem };
