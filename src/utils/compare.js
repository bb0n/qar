import { typeOf } from './typeOf.js';

// MongoDB's canonical type ordering for the value types Qar supports:
// null/missing < numbers < strings < objects < arrays < booleans < dates.
const TYPE_RANK = {
  'null': 0,
  'undefined': 0,
  number: 1,
  string: 2,
  object: 3,
  array: 4,
  boolean: 5,
  date: 6,
};

const typeRank = (value) => {
  const rank = TYPE_RANK[typeOf(value)];
  return rank === undefined ? 7 : rank;
};

// MongoDB compares strings byte-wise (UTF-8), which equals code point order.
const compareCodePoints = (a, b) => {
  const pointsA = Array.from(a, (ch) => ch.codePointAt(0));
  const pointsB = Array.from(b, (ch) => ch.codePointAt(0));
  const shared = Math.min(pointsA.length, pointsB.length);
  for (let i = 0; i < shared; i++) {
    if (pointsA[i] !== pointsB[i]) return pointsA[i] < pointsB[i] ? -1 : 1;
  }
  return pointsA.length === pointsB.length ? 0 : pointsA.length < pointsB.length ? -1 : 1;
};

const compareSameType = (a, b, type) => {
  if (type === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return 0;
    if (Number.isNaN(a)) return -1;
    if (Number.isNaN(b)) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (type === 'string') return compareCodePoints(a, b);
  if (type === 'object') {
    // MongoDB compares embedded objects pair by pair in key order:
    // field type first, then field name, then field value.
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    const shared = Math.min(keysA.length, keysB.length);
    for (let i = 0; i < shared; i++) {
      const typeCmp = typeRank(a[keysA[i]]) - typeRank(b[keysB[i]]);
      if (typeCmp !== 0) return typeCmp < 0 ? -1 : 1;
      if (keysA[i] !== keysB[i]) return keysA[i] < keysB[i] ? -1 : 1;
      const valueCmp = bsonCompare(a[keysA[i]], b[keysB[i]]);
      if (valueCmp !== 0) return valueCmp;
    }
    return keysA.length === keysB.length ? 0 : keysA.length < keysB.length ? -1 : 1;
  }
  if (type === 'array') {
    const shared = Math.min(a.length, b.length);
    for (let i = 0; i < shared; i++) {
      const cmp = bsonCompare(a[i], b[i]);
      if (cmp !== 0) return cmp;
    }
    return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
  }
  if (type === 'boolean') return Number(a) - Number(b);
  if (type === 'date') {
    const timeA = a.getTime();
    return timeA === b.getTime() ? 0 : timeA < b.getTime() ? -1 : 1;
  }
  // Types outside the validated data set (function, symbol, bigint, ...): stable fallback.
  return String(a) === String(b) ? 0 : String(a) < String(b) ? -1 : 1;
};

const bsonCompare = (a, b) => {
  // A missing field compares as null, like in MongoDB.
  if (a === undefined) a = null;
  if (b === undefined) b = null;
  const rankA = typeRank(a);
  const rankB = typeRank(b);
  if (rankA !== rankB) return rankA < rankB ? -1 : 1;
  return compareSameType(a, b, typeOf(a));
};

export { bsonCompare, typeRank };
