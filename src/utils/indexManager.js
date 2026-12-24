import { applyQuery } from './applyQuery.js';
import { isPlainObject, objClone, objValueResolve } from './object.js';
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
  if (fields.length === 0) {
    throw new TypeError('[indexManager] index key specification must contain at least one field');
  }

  const directions = fields.map((field) => keys[field]);
  fields.forEach((field, index) => {
    if (!field || field[0] === String.fromCharCode(36) || field.split('.').some((part) => !part)) {
      throw new TypeError('[indexManager] invalid index field path');
    }
    if (directions[index] !== 1 && directions[index] !== -1) {
      throw new TypeError('[indexManager] index direction must be 1 or -1');
    }
  });

  return { fields, directions };
};

const containsExpression = (query) => {
  if (typeOf(query) !== 'object') return false;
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

const normalizePartialFilterExpression = (filter) => {
  if (filter === undefined) return null;
  if (!isPlainObject(filter) || Object.keys(filter).length === 0) {
    throw new TypeError('[indexManager] partialFilterExpression must be a non-empty plain object');
  }

  for (const field of Object.keys(filter)) {
    if (!field || field[0] === String.fromCharCode(36) || field.split('.').some((part) => !part)) {
      throw new TypeError('[indexManager] partialFilterExpression must use field predicates only');
    }
  }

  applyQuery([], filter);
  let key;
  try {
    key = canonicalIndexValue(filter);
  } catch (error) {
    throw new TypeError('[indexManager] partialFilterExpression contains an unsupported value: ' + error.message);
  }

  return { expression: objClone(filter), key };
};

const queryImpliesPartialFilter = (query, filter) => {
  for (const field of Object.keys(filter)) {
    if (!Object.prototype.hasOwnProperty.call(query, field)) return false;

    const queryEquality = getEqualityValue(query[field]);
    const filterEquality = getEqualityValue(filter[field]);
    try {
      if (queryEquality.supported && filterEquality.supported) {
        if (canonicalIndexValue(queryEquality.value) !== canonicalIndexValue(filterEquality.value)) return false;
      } else if (canonicalIndexValue(query[field]) !== canonicalIndexValue(filter[field])) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
};

const getRangeQuery = (condition) => {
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

const hasIndexField = (document, field) => {
  let current = document;
  for (const part of field.split('.')) {
    if (current == null || !Object.prototype.hasOwnProperty.call(current, part)) return false;
    current = current[part];
  }
  return true;
};

const createTrieNode = () => ({
  children: new Map(),
  records: [],
  sortedEntriesByType: new Map(),
});

const finalizeTrie = (node) => {
  for (const child of node.children.values()) {
    finalizeTrie(child);
    const type = typeOf(child.value);
    if (!comparableTypes.has(type)) continue;
    if (type === 'number' && Number.isNaN(child.value)) continue;
    if (type === 'date' && Number.isNaN(child.value.getTime())) continue;
    if (!node.sortedEntriesByType.has(type)) node.sortedEntriesByType.set(type, []);
    node.sortedEntriesByType.get(type).push({ value: child.value, node: child });
  }

  for (const entries of node.sortedEntriesByType.values()) {
    entries.sort((left, right) => compareValues(left.value, right.value));
  }
};

const getRangeRecords = (node, range) => {
  if (range.impossible) return [];

  const entries = node.sortedEntriesByType.get(range.type) || [];
  let start = 0;
  let end = entries.length;

  for (const { operator, value } of range.bounds) {
    if (operator === '$gt') start = Math.max(start, upperBound(entries, value));
    else if (operator === '$gte') start = Math.max(start, lowerBound(entries, value));
    else if (operator === '$lt') end = Math.min(end, lowerBound(entries, value));
    else if (operator === '$lte') end = Math.min(end, upperBound(entries, value));
  }

  const records = [];
  for (const entry of entries.slice(start, end)) records.push(...entry.node.records);
  records.sort((left, right) => left.position - right.position);
  return records;
};

// MongoDB null semantics: a missing field, an explicit undefined and an
// explicit null are one equality class at match time, so lookups for that
// class must consult both index keys (documents are stored under whichever
// key form they actually hold).
const NULL_CLASS_KEYS = ['null:null', 'undefined:undefined'];

const keysForEqualityValue = (value) => {
  if (value === null || value === undefined) return NULL_CLASS_KEYS;
  return [canonicalIndexValue(value)];
};

const collectIndexCandidates = (index, query) => {
  // Frontier of trie nodes: null-class equality can match documents stored
  // under two different keys, so the walk continues under every key form.
  let frontier = [{ node: index.root, prefix: false }];

  for (const field of index.fields) {
    if (!Object.prototype.hasOwnProperty.call(query, field)) break;

    const condition = query[field];
    const equality = getEqualityValue(condition);

    if (equality.supported) {
      const nullClass = equality.value === undefined || equality.value === null;
      // Sparse and unique-sparse indexes omit missing-field documents, so
      // like MongoDB they cannot serve null-class equality lookups.
      if (nullClass && index.sparse) break;

      let keys;
      try {
        keys = keysForEqualityValue(equality.value);
      } catch {
        break;
      }

      const next = [];
      for (const { node } of frontier) {
        for (const key of keys) {
          const child = node.children.get(key);
          if (child) next.push({ node: child, prefix: true });
        }
      }
      if (next.length === 0) return [];
      frontier = next;
      continue;
    }

    const membership = getMembershipCondition(condition);
    if (membership) {
      const hasNullClass = typeOf(membership.values) === 'array'
        && membership.values.some((value) => value === undefined || value === null);
      if (membership.operator === '$in' && hasNullClass && (index.unique || index.sparse)) {
        // Prefix documents are a superset of the null-class matches the
        // matcher accepts; without a prefix the index cannot serve the query.
        const prefixNodes = frontier.filter(({ prefix }) => prefix).map(({ node }) => node);
        return prefixNodes.length > 0 ? collectNodeDocuments(prefixNodes) : null;
      }

      const membershipCandidates = collectMembershipCandidates(frontier, membership);
      if (membershipCandidates !== null) return membershipCandidates;
      const prefixNodes = frontier.filter(({ prefix }) => prefix).map(({ node }) => node);
      if (prefixNodes.length > 0) return collectNodeDocuments(prefixNodes);
      return null;
    }

    const range = getRangeQuery(condition);
    if (range !== null && !index.multikey) {
      return collectRangeCandidates(frontier, range);
    }
    break;
  }

  const prefixNodes = frontier.filter(({ prefix }) => prefix).map(({ node }) => node);
  if (prefixNodes.length === 0) return null;
  return collectNodeDocuments(prefixNodes);
};

const collectMembershipCandidates = (frontier, membership) => {
  const records = new Map();
  for (const { node } of frontier) {
    const nodeRecords = getMembershipRecords(node, membership.values, membership.operator);
    if (nodeRecords === null) return null;
    for (const record of nodeRecords) records.set(record.position, record);
  }
  return recordsToDocuments(records);
};

const collectRangeCandidates = (frontier, range) => {
  const records = new Map();
  for (const { node } of frontier) {
    for (const record of getRangeRecords(node, range)) records.set(record.position, record);
  }
  return recordsToDocuments(records);
};

const mergeRecords = (nodes) => {
  const records = new Map();
  for (const node of nodes) {
    for (const record of node.records) records.set(record.position, record);
  }
  return records;
};

const recordsToDocuments = (records) => Array.from(records.values())
  .sort((left, right) => left.position - right.position)
  .map(({ document }) => document);

const collectNodeDocuments = (nodes) => recordsToDocuments(mergeRecords(nodes));

const getMembershipRecords = (node, values, operator) => {
  if (typeOf(values) !== 'array') return [];
  if (operator === '$all' && values.length === 0) return null;

  const childNodes = [];
  for (const value of values) {
    // $in consults both keys of the null equality class (missing-field
    // documents match a null list entry); $all requires the value as an
    // array element, which is only stored under the canonical value key.
    let keys;
    try {
      keys = operator === '$in' ? keysForEqualityValue(value) : [canonicalIndexValue(value)];
    } catch {
      return null;
    }
    const valueNodes = keys.map((key) => node.children.get(key)).filter(Boolean);
    if (operator === '$in') {
      childNodes.push(...valueNodes);
    } else {
      if (valueNodes.length === 0) return [];
      childNodes.push(...valueNodes);
    }
  }

  if (operator === '$in') return Array.from(mergeRecords(childNodes).values());

  const intersection = new Map(childNodes[0].records.map((record) => [record.position, record]));
  for (const child of childNodes.slice(1)) {
    const positions = new Set(child.records.map(({ position }) => position));
    for (const position of intersection.keys()) {
      if (!positions.has(position)) intersection.delete(position);
    }
  }
  return Array.from(intersection.values());
};

const getMembershipCondition = (condition) => {
  if (Object.prototype.hasOwnProperty.call(condition, '$in')) {
    return { operator: '$in', values: condition.$in };
  }
  if (Object.prototype.hasOwnProperty.call(condition, '$all')) {
    return { operator: '$all', values: condition.$all };
  }
  return null;
};

const buildIndexTrie = (items, fields, options = {}) => {
  const { normalizeMissing = false, sparse = false } = options;
  const root = createTrieNode();
  root.multikey = false;

  for (let position = 0; position < items.length; position++) {
    const document = items[position];
    const record = { position, document };
    const fieldStates = fields.map((field) => ({
      present: hasIndexField(document, field),
      value: objValueResolve(document, field),
    }));
    if (sparse && !fieldStates.some(({ present }) => present)) continue;

    const arrayFields = fieldStates.filter(({ present, value }) => present && typeOf(value) === 'array').length;
    if (arrayFields > 1) {
      throw new Error('[indexManager] compound multikey indexes cannot index more than one array field in a document');
    }
    if (arrayFields > 0) root.multikey = true;

    const valuesByField = fieldStates.map((state) => {
      const value = !state.present && (normalizeMissing || sparse) ? null : state.value;
      if (typeOf(value) !== 'array') return [value];

      const values = [value, ...value];
      const seen = new Set();
      return values.filter((entry) => {
        const key = canonicalIndexValue(entry);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    });

    const insertKeyBranches = (node, fieldIndex) => {
      if (fieldIndex === valuesByField.length) return;
      for (const value of valuesByField[fieldIndex]) {
        const key = canonicalIndexValue(value);
        if (!node.children.has(key)) {
          const child = createTrieNode();
          child.value = value;
          node.children.set(key, child);
        }
        const child = node.children.get(key);
        child.records.push(record);
        insertKeyBranches(child, fieldIndex + 1);
      }
    };

    insertKeyBranches(root, 0);
  }

  finalizeTrie(root);
  return root;
};

const assertUniqueIndex = (root, fieldCount, indexName) => {
  const visit = (node, depth) => {
    if (depth === fieldCount) {
      if (node.records.length > 1) {
        throw new Error('[indexManager] duplicate key violates unique index: ' + indexName);
      }
      return;
    }

    for (const child of node.children.values()) visit(child, depth + 1);
  };

  visit(root, 0);
};

class IndexManager {
  constructor(items = []) {
    this._items = items;
    this._indexes = new Map();
  }

  createIndex(keys, options = {}) {
    const { fields, directions } = normalizeKeySpec(keys);
    const normalizedOptions = options == null ? {} : options;
    if (!isPlainObject(normalizedOptions)) throw new TypeError('[indexManager] index options must be a plain object');
    const unsupportedOptions = Object.keys(normalizedOptions).filter(
      (key) => key !== 'name' && key !== 'unique' && key !== 'sparse' && key !== 'partialFilterExpression',
    );
    if (unsupportedOptions.length > 0) throw new Error('[indexManager] unsupported index option: ' + unsupportedOptions[0]);
    const unique = normalizedOptions.unique === undefined ? false : normalizedOptions.unique;
    const sparse = normalizedOptions.sparse === undefined ? false : normalizedOptions.sparse;
    if (typeOf(unique) !== 'boolean') throw new TypeError('[indexManager] unique option must be a boolean');
    if (typeOf(sparse) !== 'boolean') throw new TypeError('[indexManager] sparse option must be a boolean');
    const partial = normalizePartialFilterExpression(normalizedOptions.partialFilterExpression);
    if (sparse && partial !== null) {
      throw new Error('[indexManager] sparse and partialFilterExpression options cannot be combined');
    }
    const requestedName = normalizedOptions.name;
    if (requestedName !== undefined && (typeOf(requestedName) !== 'string' || !requestedName.trim())) {
      throw new TypeError('[indexManager] index name must be a non-empty string');
    }
    const partialKey = partial?.key ?? null;
    const existing = Array.from(this._indexes.values()).find(
      (index) => index.unique === unique && index.sparse === sparse && index.partialKey === partialKey &&
        index.fields.length === fields.length &&
        index.fields.every((field, position) => field === fields[position] && index.directions[position] === directions[position]),
    );
    if (existing) {
      if (requestedName !== undefined && requestedName !== existing.name) throw new Error('[indexManager] index already exists with a different name');
      return existing.name;
    }
    const name = requestedName || fields.map((field, position) => field + '_' + directions[position]).join('_');
    if (this._indexes.has(name)) throw new Error('[indexManager] index name already exists: ' + name);
    const indexItems = partial === null ? this._items : applyQuery(this._items, partial.expression);
    const root = buildIndexTrie(indexItems, fields, { normalizeMissing: unique, sparse });
    if (unique) assertUniqueIndex(root, fields.length, name);
    this._indexes.set(name, {
      name, fields, directions, unique, sparse, multikey: root.multikey, root,
      partialFilterExpression: partial?.expression ?? null,
      partialKey,
    });
    return name;
  }

  getIndexes() {
    return Array.from(this._indexes.values(), ({ name, fields, directions, unique, sparse, partialFilterExpression }) => {
      const description = {
        v: 2,
        key: Object.fromEntries(fields.map((field, position) => [field, directions[position]])),
        name,
      };
      if (unique) description.unique = true;
      if (sparse) description.sparse = true;
      if (partialFilterExpression !== null) description.partialFilterExpression = objClone(partialFilterExpression);
      return description;
    });
  }

  dropIndex(index) {
    let name;

    if (typeOf(index) === 'string') {
      name = index;
    } else {
      const { fields, directions } = normalizeKeySpec(index);
      const matches = Array.from(this._indexes.values()).filter(
        (entry) =>
          entry.fields.length === fields.length &&
          entry.fields.every((field, position) =>
            field === fields[position] && entry.directions[position] === directions[position],
          ),
      );
      if (matches.length > 1) {
        throw new Error('[indexManager] multiple indexes match key specification; drop by name');
      }
      name = matches[0]?.name;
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
      if (index.partialFilterExpression && !queryImpliesPartialFilter(query, index.partialFilterExpression)) continue;

      const candidates = collectIndexCandidates(index, query);
      if (candidates === null) continue;

      if (bestCandidates === null || candidates.length < bestCandidates.length) {
        bestCandidates = candidates;
      }
      if (bestCandidates.length === 0) return bestCandidates;
    }

    return bestCandidates;
  }
}

export { IndexManager };
