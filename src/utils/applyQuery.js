import { evaluateExpression } from './expressions.js';
import { deepEqual, objValueResolve } from './object.js';
import { typeOf } from './typeOf.js';

const throwError = (...args) => {
  throw new Error(args.join(' '));
};

const queryOperators = ['$and', '$or', '$nor', '$not', '$expr'];

const assertKnownQueryKeys = (query) => {
  for (const key of Object.keys(query)) {
    if (key.startsWith('$') && !queryOperators.includes(key)) {
      throwError('[applyQuery] unknown query operator:', key);
    }
  }
};

const isQuantifierAt = (pattern, index) => {
  const char = pattern[index];
  if (char === '*' || char === '+' || char === '?') return 1;
  if (char !== '{') return 0;
  const match = pattern.slice(index).match(/^\{\d+(?:,\d*)?\}/);
  return match ? match[0].length : 0;
};

const getGroupPrefixLength = (pattern, index) => {
  if (
    pattern.startsWith('(?:', index) ||
    pattern.startsWith('(?=', index) ||
    pattern.startsWith('(?!', index)
  ) {
    return 2;
  }
  if (pattern.startsWith('(?<=', index) || pattern.startsWith('(?<!', index)) return 3;
  return 0;
};

const isUnsafeGroup = (group, quantifierLength) =>
  quantifierLength > 0 && (group.hasQuantifier || group.hasAlternation);

const isPotentiallyUnsafeRegex = (pattern) => {
  if (pattern.length > 256) return true;

  const groups = [];
  let inCharacterClass = false;

  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];

    if (char === '\\') {
      i++;
      continue;
    }

    if (inCharacterClass) {
      if (char === ']') inCharacterClass = false;
      continue;
    }

    if (char === '[') {
      inCharacterClass = true;
      continue;
    }

    if (char === '(') {
      groups.push({ hasQuantifier: false, hasAlternation: false });
      i += getGroupPrefixLength(pattern, i);
      continue;
    }

    if (char === '|') {
      if (groups.length) groups[groups.length - 1].hasAlternation = true;
      continue;
    }

    if (char === ')') {
      const group = groups.pop();
      if (!group) continue;
      const quantifierLength = isQuantifierAt(pattern, i + 1);
      if (isUnsafeGroup(group, quantifierLength)) return true;
      if (groups.length) {
        const parent = groups[groups.length - 1];
        parent.hasQuantifier ||= group.hasQuantifier || quantifierLength > 0;
        parent.hasAlternation ||= group.hasAlternation;
      }
      continue;
    }

    const quantifierLength = isQuantifierAt(pattern, i);
    if (quantifierLength && groups.length) groups[groups.length - 1].hasQuantifier = true;
    if (quantifierLength > 1) i += quantifierLength - 1;
  }

  return false;
};

const isElemMatchLogicalKey = (key) => key === '$and' || key === '$or' || key === '$nor' || key === '$not';

// MongoDB equality semantics for the query matcher: missing fields, explicit
// undefined and null form one equality class, and an array field matches when
// the array itself or any of its elements equals the condition.
const equalityMatches = (value, condition) => {
  if (value === undefined || value === null) {
    return condition === undefined || condition === null;
  }
  if (typeOf(value) === 'array') {
    return deepEqual(value, condition) || value.some((element) => deepEqual(element, condition));
  }
  return deepEqual(value, condition);
};

const boundCheck = (value, bound, compare) => {
  if (typeOf(value) === 'date' && typeOf(bound) === 'date') return compare(value.getTime(), bound.getTime());
  if (typeOf(value) !== typeOf(bound)) return false;
  return compare(value, bound);
};

const compareBound = (value, bound, compare) => {
  if (typeOf(value) === 'array') return value.some((element) => boundCheck(element, bound, compare));
  return boundCheck(value, bound, compare);
};

const elemMatchElement = (element, condition, keys) => {
  for (const key of keys) {
    const clause = condition[key];
    if (!isElemMatchLogicalKey(key)) continue;
    if (key === '$not') {
      if (typeOf(clause) !== 'object' || clause === null) return false;
      if (elemMatchElement(element, clause, Object.keys(clause))) return false;
      continue;
    }
    if (typeOf(clause) !== 'array') return false;
    const clauseResults = clause.map((sub) => typeOf(sub) === 'object' && sub !== null && elemMatchElement(element, sub, Object.keys(sub)));
    if (key === '$and' && !clauseResults.every(Boolean)) return false;
    if (key === '$or' && !clauseResults.some(Boolean)) return false;
    if (key === '$nor' && clauseResults.some(Boolean)) return false;
  }

  const operatorKeys = keys.filter((key) => key.startsWith('$') && key !== '$options' && !isElemMatchLogicalKey(key));
  if (operatorKeys.length > 0) {
    const operatorCondition = {};
    for (const key of operatorKeys) operatorCondition[key] = condition[key];
    if (keys.includes('$options')) operatorCondition.$options = condition.$options;
    if (!evaluateCondition(element, operatorCondition)) return false;
  }

  for (const key of keys) {
    if (key.startsWith('$')) continue;
    if (typeOf(element) !== 'object' || element === null) return false;
    if (!evaluateCondition(objValueResolve(element, key), condition[key])) return false;
  }

  return true;
};

const operators = Object.freeze({
  $eq: (value, expected) => equalityMatches(value, expected),

  $ne: (value, expected) => !equalityMatches(value, expected),

  $in: (value, list) => {
    if (typeOf(list) !== 'array') return false;
    return list.some((item) => equalityMatches(value, item));
  },

  $nin: (value, list) => {
    if (typeOf(list) !== 'array') return false;
    return !list.some((item) => equalityMatches(value, item));
  },

  $exists: (value, shouldExist) => (value !== undefined) === shouldExist,

  $size: (value, size) => typeOf(value) === 'array' && value.length === size,

  $all: (value, items) => {
    if (typeOf(value) !== 'array' || typeOf(items) !== 'array') return false;
    return items.every((item) => value.some((entry) => deepEqual(entry, item)));
  },

  $elemMatch: (value, condition) => {
    if (typeOf(value) !== 'array' || typeOf(condition) !== 'object') return false;
    const keys = Object.keys(condition);
    if (keys.length === 0) return false;
    return value.some((item) => elemMatchElement(item, condition, keys));
  },

  $type: (value, expectedType) => {
    if (typeOf(expectedType) === 'array') return expectedType.some((t) => typeOf(value) === t);
    return typeOf(value) === expectedType;
  },

  $mod: (value, arr) => {
    if (typeOf(value) !== 'number' || typeOf(arr) !== 'array' || arr.length < 2) return false;
    const divisor = arr[0];
    const remainder = arr[1];
    if (typeOf(divisor) !== 'number' || typeOf(remainder) !== 'number') return false;
    return value % divisor === remainder;
  },

  $lt: (value, bound) => compareBound(value, bound, (a, b) => a < b),

  $lte: (value, bound) => compareBound(value, bound, (a, b) => a <= b),

  $gt: (value, bound) => compareBound(value, bound, (a, b) => a > b),

  $gte: (value, bound) => compareBound(value, bound, (a, b) => a >= b),

  $regex: (value, pattern, opts) => {
    if (typeOf(pattern) !== 'string' || isPotentiallyUnsafeRegex(pattern)) return false;
    if (opts !== undefined && (typeOf(opts) !== 'string' || !/^[gimsuy]*$/.test(opts))) return false;
    if (String(value).length > 1024) return false;
    try {
      return new RegExp(pattern, opts || '').test(String(value));
    } catch (e) {
      return false;
    }
  },
});

const assertElemMatchKeys = (condition) => {
  for (const key of Object.keys(condition)) {
    if (isElemMatchLogicalKey(key)) {
      if (key === '$not') {
        if (typeOf(condition[key]) === 'object' && condition[key] !== null) assertElemMatchKeys(condition[key]);
        continue;
      }
      if (typeOf(condition[key]) === 'array') {
        condition[key].forEach((clause) => {
          if (typeOf(clause) === 'object' && clause !== null) assertElemMatchKeys(clause);
        });
      }
      continue;
    }
    if (key.startsWith('$') && key !== '$options' && !Object.prototype.hasOwnProperty.call(operators, key)) {
      throwError('[applyQuery] unknown query operator:', key);
    }
    if (typeOf(condition[key]) === 'object' && condition[key] !== null) {
      assertKnownConditionKeys(condition[key]);
    }
  }
};

const assertKnownConditionKeys = (condition) => {
  if (typeOf(condition) !== 'object' || condition === null) return;

  for (const key of Object.keys(condition)) {
    if (key.startsWith('$') && key !== '$options' && !Object.prototype.hasOwnProperty.call(operators, key)) {
      throwError('[applyQuery] unknown query operator:', key);
    }

    if (key === '$elemMatch' && typeOf(condition[key]) === 'object' && condition[key] !== null) {
      assertElemMatchKeys(condition[key]);
    }
  }
};

const assertKnownQueryConditions = (query) => {
  if (typeOf(query) !== 'object' || query === null) return;

  assertKnownQueryKeys(query);

  for (const key of Object.keys(query)) {
    const condition = query[key];

    if (key === '$and' || key === '$or' || key === '$nor') {
      if (typeOf(condition) === 'array') condition.forEach(assertKnownQueryConditions);
    } else if (key === '$not') {
      if (typeOf(condition) === 'object' && condition !== null) assertKnownQueryConditions(condition);
    } else if (!queryOperators.includes(key)) {
      assertKnownConditionKeys(condition);
    }
  }
};

const evaluateCondition = (value, condition) => {
  if (typeOf(condition) !== 'object' || condition == null) {
    return equalityMatches(value, condition);
  }

  assertKnownConditionKeys(condition);
  const keys = Object.keys(condition);
  const operatorKeys = keys.filter((k) => Object.prototype.hasOwnProperty.call(operators, k));

  if (operatorKeys.length === 0) {
    return equalityMatches(value, condition);
  }

  return operatorKeys.every((operatorKey) => {
    if (operatorKey === '$regex') {
      return operators[operatorKey](value, condition[operatorKey], condition.$options);
    }
    return operators[operatorKey](value, condition[operatorKey]);
  });
};

const matches = (el, query) => {
  if (typeOf(query) !== 'object' || query == null) return false;

  assertKnownQueryKeys(query);

  if (query.$and !== undefined) {
    if (typeOf(query.$and) !== 'array') return false;
    if (!query.$and.every((q) => matches(el, q))) return false;
  }

  if (query.$or !== undefined) {
    if (typeOf(query.$or) !== 'array') return false;
    if (!query.$or.some((q) => matches(el, q))) return false;
  }

  if (query.$not !== undefined) {
    if (typeOf(query.$not) !== 'object') return false;
    if (matches(el, query.$not)) return false;
  }

  if (query.$nor !== undefined) {
    if (typeOf(query.$nor) !== 'array') return false;
    if (query.$nor.some((q) => matches(el, q))) return false;
  }

  if (query.$expr !== undefined) {
    if (!Boolean(evaluateExpression(query.$expr, el))) return false;
  }

  for (const key of Object.keys(query)) {
    if (queryOperators.includes(key)) continue;

    const condition = query[key];
    const value = objValueResolve(el, key);

    if (
      typeOf(condition) === 'object' &&
      Object.prototype.hasOwnProperty.call(condition, '$regex') &&
      typeOf(value) !== 'string'
    ) {
      return false;
    }

    if (!evaluateCondition(value, condition)) return false;
  }

  return true;
};

const applyQuery = (collection = [], query, options = {}) => {
  const dataSet = collection || [];

  if (typeOf(query) !== 'object' || query == null) return [];

  assertKnownQueryKeys(query);

  if (query.$and !== undefined && typeOf(query.$and) !== 'array') {
    throwError('[applyQuery] $and should be an array, ignoring as combinator:', query.$and);
  }

  if (query.$or !== undefined && typeOf(query.$or) !== 'array') {
    throwError('[applyQuery] $or should be an array, ignoring as combinator:', query.$or);
  }

  if (query.$nor !== undefined && typeOf(query.$nor) !== 'array') {
    throwError('[applyQuery] $nor should be an array, ignoring as combinator:', query.$nor);
  }

  if (query.$not !== undefined && typeOf(query.$not) !== 'object') {
    throwError('[applyQuery] $not should be an object, ignoring as combinator:', query.$not);
  }

  assertKnownQueryConditions(query);

  const candidates = options?.indexManager?.getCandidates?.(query);
  if (candidates !== null && candidates !== undefined) {
    return candidates.filter((el) => matches(el, query));
  }

  return dataSet.filter((el) => matches(el, query));
};

export { applyQuery, evaluateCondition, matches };
