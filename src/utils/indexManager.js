import { isPlainObject, objValueResolve } from './object.js';
import { typeOf } from './typeOf.js';

const queryOperators = new Set([
  '$eq',
  '$ne',
  '$in',
  '$nin',
  '$exists',
  '$size',
  '$all',
  '$elemMatch',
  '$type',
  '$mod',
  '$lt',
  '$lte',
  '$gt',
  '$gte',
  '$regex',
]);

const canonicalIndexValue = (value, ancestors = new WeakSet()) => {
  const type = typeOf(value);

  if (type === 'array') {
    if (ancestors.has(value)) throw new TypeError('[indexManager] circular index value');
    ancestors.add(value);
    const parts = [];
    for (let i = 0; i < value.length; i++) parts.push(canonicalIndexValue(value[i], ancestors));
    ancestors.delete(value);
    return 'array:[' + parts.join(',') + ']';
  }

  if (type === 'object') {
    if (!isPlainObject(value)) throw new TypeError('[indexManager] unsupported index value: non-plain object');
    if (ancestors.has(value)) throw new TypeError('[indexManager] circular index value');
    ancestors.add(value);
    const parts = Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ':' + canonicalIndexValue(value[key], ancestors));
    ancestors.delete(value);
    return 'object:{' + parts.join(',') + '}';
  }

  if (type === 'date') return 'date:' + value.getTime();
  if (type === 'string') return 'string:' + JSON.stringify(value);
  if (type === 'number') return 'number:' + String(value);
  if (type === 'boolean') return 'boolean:' + value;
  if (type === 'null' || type === 'undefined') return type + ':' + type;

  throw new TypeError('[indexManager] unsupported index value: ' + type);
};

const normalizeKeySpec = (keys) => {
  if (typeOf(keys) !== 'object' || keys === null || !isPlainObject(keys)) {
    throw new TypeError('[indexManager] index key specification must be a plain object');
  }

  const fields = Object.keys(keys);
  if (fields.length !== 1) {
    throw new TypeError('[indexManager] only single-field indexes are supported');
  }

  const field = fields[0];
  const direction = keys[field];
  if (!field || field.startsWith('$') || field.split('.').some((part) => !part)) {
    throw new TypeError('[indexManager] invalid index field path');
  }
  if (direction !== 1 && direction !== -1) {
    throw new TypeError('[indexManager] index direction must be 1 or -1');
  }

  return { field, direction };
};

const containsExpression = (query) => {
  if (typeOf(query) !== 'object' || query === null) return false;
  if (Object.prototype.hasOwnProperty.call(query, '$expr')) return true;

  for (const key of ['$and', '$or', '$nor']) {
    if (typeOf(query[key]) === 'array' && query[key].some(containsExpression)) return true;
  }

  return typeOf(query.$not) === 'object' && query.$not !== null && containsExpression(query.$not);
};

const getEqualityValue = (condition) => {
  if (typeOf(condition) !== 'object' || condition === null) {
    return { supported: true, value: condition };
  }

  const keys = Object.keys(condition);
  if (keys.some((key) => key.startsWith('$') && key !== '$options' && !queryOperators.has(key))) {
    return { supported: false };
  }

  const operatorKeys = keys.filter((key) => queryOperators.has(key));
  if (operatorKeys.length === 0) return { supported: true, value: condition };
  if (Object.prototype.hasOwnProperty.call(condition, '$eq')) {
    return { supported: true, value: condition.$eq };
  }

  return { supported: false };
};

class IndexManager {
  constructor(items = []) {
    this._items = items;
    this._indexes = new Map();
  }

  createIndex(keys, options = {}) {
    const { field, direction } = normalizeKeySpec(keys);
    const normalizedOptions = options == null ? {} : options;

    if (!isPlainObject(normalizedOptions)) {
      throw new TypeError('[indexManager] index options must be a plain object');
    }

    const unsupportedOptions = Object.keys(normalizedOptions).filter((key) => key !== 'name');
    if (unsupportedOptions.length > 0) {
      throw new Error('[indexManager] unsupported index option: ' + unsupportedOptions[0]);
    }

    const requestedName = normalizedOptions.name;
    if (requestedName !== undefined && (typeOf(requestedName) !== 'string' || !requestedName.trim())) {
      throw new TypeError('[indexManager] index name must be a non-empty string');
    }

    const existing = Array.from(this._indexes.values()).find(
      (index) => index.field === field && index.direction === direction,
    );
    if (existing) {
      if (requestedName !== undefined && requestedName !== existing.name) {
        throw new Error('[indexManager] index already exists with a different name');
      }
      return existing.name;
    }

    const name = requestedName || field + '_' + direction;
    if (this._indexes.has(name)) {
      throw new Error('[indexManager] index name already exists: ' + name);
    }

    const entries = new Map();
    for (const item of this._items) {
      const value = objValueResolve(item, field);
      const key = canonicalIndexValue(value);
      if (!entries.has(key)) entries.set(key, []);
      entries.get(key).push(item);
    }

    this._indexes.set(name, { name, field, direction, entries });
    return name;
  }

  getIndexes() {
    return Array.from(this._indexes.values(), ({ name, field, direction }) => ({
      v: 2,
      key: { [field]: direction },
      name,
    }));
  }

  dropIndex(index) {
    let name;

    if (typeOf(index) === 'string') {
      name = index;
    } else {
      const { field, direction } = normalizeKeySpec(index);
      const existing = Array.from(this._indexes.values()).find(
        (entry) => entry.field === field && entry.direction === direction,
      );
      name = existing?.name;
    }

    if (!name || !this._indexes.has(name)) {
      throw new Error('[indexManager] index not found: ' + String(name ?? index));
    }

    const nIndexesWas = this._indexes.size;
    this._indexes.delete(name);
    return { nIndexesWas, ok: 1 };
  }

  dropIndexes() {
    const nIndexesWas = this._indexes.size;
    this._indexes.clear();
    return { nIndexesWas, ok: 1 };
  }

  getCandidates(query) {
    if (typeOf(query) !== 'object' || query === null) return null;
    if (containsExpression(query)) return null;

    let bestCandidates = null;

    for (const index of this._indexes.values()) {
      if (!Object.prototype.hasOwnProperty.call(query, index.field)) continue;

      const lookup = getEqualityValue(query[index.field]);
      if (!lookup.supported) continue;

      let key;
      try {
        key = canonicalIndexValue(lookup.value);
      } catch {
        continue;
      }

      const candidates = index.entries.get(key) || [];
      if (bestCandidates === null || candidates.length < bestCandidates.length) {
        bestCandidates = candidates;
      }
      if (bestCandidates.length === 0) return bestCandidates;
    }

    return bestCandidates;
  }
}

export { IndexManager };
