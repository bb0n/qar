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

const rangeOperators = ['$gt', '$gte', '$lt', '$lte'];
const comparableTypes = new Set(['boolean', 'date', 'number', 'string']);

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

const getRangeQuery = (condition) => {
  if (typeOf(condition) !== 'object' || condition === null) return null;

  const bounds = rangeOperators
    .filter((operator) => Object.prototype.hasOwnProperty.call(condition, operator))
    .map((operator) => ({ operator, value: condition[operator] }));

  if (bounds.length === 0) return null;

  const types = new Set(bounds.map(({ value }) => typeOf(value)));
  if (types.size !== 1) return { impossible: true };

  const [type] = types;
  if (!comparableTypes.has(type)) return null;

  if (
    (type === 'number' && bounds.some(({ value }) => Number.isNaN(value))) ||
    (type === 'date' && bounds.some(({ value }) => Number.isNaN(value.getTime())))
  ) {
    return { impossible: true };
  }

  return { type, bounds };
};

const comparableValue = (value) => (typeOf(value) === 'date' ? value.getTime() : value);

const compareValues = (left, right) => {
  const a = comparableValue(left);
  const b = comparableValue(right);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
};

const lowerBound = (entries, value) => {
  let low = 0;
  let high = entries.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (compareValues(entries[middle].value, value) < 0) low = middle + 1;
    else high = middle;
  }

  return low;
};

const upperBound = (entries, value) => {
  let low = 0;
  let high = entries.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (compareValues(entries[middle].value, value) <= 0) low = middle + 1;
    else high = middle;
  }

  return low;
};

const getRangeCandidates = (index, range) => {
  if (range.impossible) return [];

  const entries = index.sortedEntriesByType.get(range.type) || [];
  let start = 0;
  let end = entries.length;

  for (const { operator, value } of range.bounds) {
    if (operator === '$gt') start = Math.max(start, upperBound(entries, value));
    else if (operator === '$gte') start = Math.max(start, lowerBound(entries, value));
    else if (operator === '$lt') end = Math.min(end, lowerBound(entries, value));
    else if (operator === '$lte') end = Math.min(end, upperBound(entries, value));
  }

  const records = [];
  for (const entry of entries.slice(start, end)) records.push(...entry.records);
  records.sort((left, right) => left.position - right.position);
  return records.map(({ document }) => document);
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
    for (let position = 0; position < this._items.length; position++) {
      const document = this._items[position];
      const value = objValueResolve(document, field);
      const key = canonicalIndexValue(value);
      if (!entries.has(key)) entries.set(key, { value, records: [] });
      entries.get(key).records.push({ position, document });
    }

    const sortedEntriesByType = new Map();
    for (const entry of entries.values()) {
      const type = typeOf(entry.value);
      if (!comparableTypes.has(type)) continue;
      if (type === 'number' && Number.isNaN(entry.value)) continue;
      if (type === 'date' && Number.isNaN(entry.value.getTime())) continue;
      if (!sortedEntriesByType.has(type)) sortedEntriesByType.set(type, []);
      sortedEntriesByType.get(type).push(entry);
    }

    for (const sortedEntries of sortedEntriesByType.values()) {
      sortedEntries.sort((left, right) => compareValues(left.value, right.value));
    }

    this._indexes.set(name, { name, field, direction, entries, sortedEntriesByType });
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

      const condition = query[index.field];
      const equality = getEqualityValue(condition);
      let candidates = null;

      if (equality.supported) {
        let key;
        try {
          key = canonicalIndexValue(equality.value);
        } catch {
          continue;
        }
        const entry = index.entries.get(key);
        candidates = entry ? entry.records.map(({ document }) => document) : [];
      } else {
        const range = getRangeQuery(condition);
        if (range === null) continue;
        candidates = getRangeCandidates(index, range);
      }

      if (bestCandidates === null || candidates.length < bestCandidates.length) {
        bestCandidates = candidates;
      }
      if (bestCandidates.length === 0) return bestCandidates;
    }

    return bestCandidates;
  }
}

export { IndexManager };
