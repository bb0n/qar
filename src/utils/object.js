import { typeOf } from './typeOf.js';
import { bsonCompare } from './compare.js';

const isSafeKey = (key) => {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
};

const isOwnProperty = (obj, key) => {
  return Object.prototype.hasOwnProperty.call(obj, key);
};

const canTraverse = (value) => {
  const type = typeOf(value);
  return type === 'object' || type === 'array';
};

const objValueResolve = (obj = {}, key = '') => {
  if (key.includes('.')) return objPathResolve(obj, key);
  if (obj == null) return undefined;
  if (!canTraverse(obj)) return undefined;
  if (!isOwnProperty(obj, key)) return undefined;
  return obj[key];
};

const objPathResolve = (obj = {}, path = '') => {
  if (!path) return obj;

  obj = obj || {};

  const properties = path.split('.');
  const result = properties.reduce((cur, prop) => {
    if (cur == null || !canTraverse(cur) || !isOwnProperty(cur, prop)) return undefined;
    return cur[prop];
  }, obj);

  return result;
};

const getByPath = (obj, path) => {
  const parts = path.split('.');
  return parts.reduce((acc, p) => {
    if (acc == null || !Object.prototype.hasOwnProperty.call(acc, p)) return undefined;
    return acc[p];
  }, obj);
};

const deleteByPath = (obj, path) => {
  const parts = path.split('.');
  const last = parts.pop();
  // setByPath refuses '__proto__' too: a delete of it can never be legitimate
  // document field work, and refusing keeps prototype objects untouchable.
  if (last === '__proto__') return;
  const parent = parts.length ? getByPath(obj, parts.join('.')) : obj;
  if (parent != null && Object.prototype.hasOwnProperty.call(parent, last)) delete parent[last];
};

const setByPath = (obj, path, value, strict = false) => {
  const parts = path.split('.');
  const last = parts.pop();
  if (last === '__proto__' || (strict && !isSafeKey(last))) return;
  let cur = obj;

  for (const part of parts) {
    if (part === '__proto__' || (strict && !isSafeKey(part))) return;
    if (cur == null) return;
    if (cur[part] == null || typeOf(cur[part]) !== 'object') cur[part] = {};
    cur = cur[part];
  }

  if (cur == null) return;
  cur[last] = value;
};

// MongoDB sorts an array field by its smallest element on ascending sorts and
// its largest element on descending sorts, and places an empty array before
// null/missing. The sentinel lets the empty array outrank every value in the
// comparator; the direction multiplier then reverses it on descending sorts.
const EMPTY_ARRAY_SORT = Symbol('qar:empty-array-sort');

const arraySortValue = (value, dir) => {
  if (typeOf(value) !== 'array') return value;
  if (value.length === 0) return EMPTY_ARRAY_SORT;
  let best = value[0];
  for (let i = 1; i < value.length; i++) {
    const cmp = bsonCompare(value[i], best);
    if (dir === -1 ? cmp > 0 : cmp < 0) best = value[i];
  }
  return best;
};

const sortValueCompare = (a, b) => {
  if (a === EMPTY_ARRAY_SORT || b === EMPTY_ARRAY_SORT) {
    if (a === EMPTY_ARRAY_SORT && b === EMPTY_ARRAY_SORT) return 0;
    return a === EMPTY_ARRAY_SORT ? -1 : 1;
  }
  return bsonCompare(a, b);
};

const sortDocuments = (docs, spec) => {
  if (!spec || typeOf(spec) !== 'object' || typeOf(docs) !== 'array') return docs;
  const keys = Object.keys(spec);
  for (const k of keys) {
    // Find and aggregation validate sort directions the same way (sort_pattern.cpp):
    // 15974 for non-numeric values, 15975 for numbers other than 1 / -1.
    if (typeof spec[k] !== 'number') {
      throw new Error(`[sort] Illegal key in $sort specification: ${k}: ${JSON.stringify(spec[k])}`);
    }
    if (spec[k] !== 1 && spec[k] !== -1) {
      throw new Error('[sort] $sort key ordering must be 1 (for ascending) or -1 (for descending)');
    }
  }
  return docs.slice().sort((a, b) => {
    for (const k of keys) {
      const dir = spec[k];
      const cmp = sortValueCompare(arraySortValue(objValueResolve(a, k), dir), arraySortValue(objValueResolve(b, k), dir));
      if (cmp !== 0) return cmp * dir;
    }
    return 0;
  });
};

// Assigns a value as an own data property. A doc-controlled '__proto__' key
// would otherwise trigger the inherited setter and swap the target's
// prototype (Object.assign and plain assignment both do).
const setOwnProperty = (target, key, value) => {
  if (key === '__proto__') {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
    return;
  }
  target[key] = value;
};

const objClone = (obj, seen = new WeakMap()) => {
  if (obj == null) {
    return obj;
  }

  if (typeOf(obj) === 'array') {
    if (seen.has(obj)) return seen.get(obj);
    const clone = [];
    seen.set(obj, clone);
    for (let i = 0; i < obj.length; i++) {
      clone[i] = objClone(obj[i], seen);
    }
    return clone;
  }

  if (isPlainObject(obj)) {
    if (seen.has(obj)) return seen.get(obj);
    const clone = {};
    seen.set(obj, clone);
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      setOwnProperty(clone, key, objClone(obj[key], seen));
    }
    return clone;
  }

  return obj;
};

const isPlainObject = (value) => {
  const type = typeOf(value);
  if (type !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const deepEqual = (a, b) => {
  if (a === b) return true;
  if (a == null || b == null) return a === b;

  const typeA = typeOf(a);
  const typeB = typeOf(b);
  if (typeA !== typeB) return false;

  // BSON treats NaN as equal to itself.
  if (typeA === 'number' && Number.isNaN(a) && Number.isNaN(b)) return true;

  if (typeA === 'array') {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (typeA === 'object') {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!deepEqual(a[key], b[key])) return false;
    }
    return true;
  }

  if (typeA === 'date') {
    return a.getTime() === b.getTime();
  }

  return false;
};

export {
  deepEqual,
  deleteByPath,
  getByPath,
  isPlainObject,
  isSafeKey,
  objClone,
  objPathResolve,
  objValueResolve,
  setByPath,
  setOwnProperty,
  sortDocuments,
};
