import { applyQuery } from './applyQuery.js';
import { evaluateExpression, evaluateOperand } from './expressions.js';
import { deepEqual, deleteByPath, isPlainObject, objClone, objValueResolve, setByPath, setOwnProperty, sortDocuments } from './object.js';
import { bsonCompare } from './compare.js';
import { typeOf } from './typeOf.js';

const canonicalKey = (value) => {
  const type = typeOf(value);

  if (type === 'array') {
    const parts = [];
    for (let i = 0; i < value.length; i++) parts.push(canonicalKey(value[i]));
    return `array:[${parts.join(',')}]`;
  }

  if (type === 'object') {
    if (!isPlainObject(value)) throw new Error('[aggregate] unsupported key value: non-plain object');

    return `object:{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalKey(value[key])}`)
      .join(',')}}`;
  }

  if (type === 'date') return `date:${value.getTime()}`;
  if (type === 'string') return `string:${JSON.stringify(value)}`;
  if (type === 'number') return `number:${String(value)}`;
  if (type === 'boolean') return `boolean:${value}`;
  // A missing group key groups together with null, like MongoDB.
  if (type === 'null' || type === 'undefined') return 'null:null';

  throw new Error(`[aggregate] unsupported key value: ${type}`);
};

const parseUnwindSpec = (source) => {
  const type = typeOf(source);
  let path;
  let includeArrayIndex;

  if (type === 'string') path = source;
  else if (type === 'object') {
    path = source.path || source.$path || source.field;
    if (source.includeArrayIndex !== undefined) {
      if (typeOf(source.includeArrayIndex) !== 'string' || !source.includeArrayIndex) {
        throw new Error('[aggregate] invalid $unwind spec: includeArrayIndex must be a non-empty string');
      }
      includeArrayIndex = source.includeArrayIndex;
    }
  }

  if (typeOf(path) !== 'string' || !path || path === '$') {
    throw new Error('[aggregate] invalid $unwind spec: path');
  }

  return { path, preserveNull: !!source.preserveNullAndEmptyArrays, includeArrayIndex };
};

const resolveRefString = (doc, str) => {
  if (str.startsWith('$$')) return evaluateOperand(str, doc);
  return objValueResolve(doc, str.slice(1));
};

const getValueFromSpec = (doc, valSpec) => {
  if (typeOf(valSpec) === 'number') return valSpec;
  if (typeOf(valSpec) === 'string' && valSpec.startsWith('$')) return resolveRefString(doc, valSpec);
  return evaluateExpression(valSpec, doc);
};

const numericValue = (doc, valSpec) => {
  const value = getValueFromSpec(doc, valSpec);
  return typeOf(value) === 'number' && !Number.isNaN(value) ? value : undefined;
};

const unset = Symbol('unset');

const unwindStage = (docs, spec) => {
  const { path: rawPath, preserveNull, includeArrayIndex } = parseUnwindSpec(spec);
  const path = rawPath.startsWith('$') ? rawPath.slice(1) : rawPath;
  const out = [];

  const pushCopy = (doc, value, index) => {
    const copy = objClone(doc);
    setByPath(copy, path, value, true);
    if (includeArrayIndex) setByPath(copy, includeArrayIndex, index, true);
    out.push(copy);
  };

  // MongoDB omits the output field entirely when the path is missing or an
  // empty array under preserveNullAndEmptyArrays; only an actual null value
  // keeps the field, staying null.
  const pushPreserved = (doc) => {
    const copy = objClone(doc);
    deleteByPath(copy, path);
    if (includeArrayIndex) setByPath(copy, includeArrayIndex, null, true);
    out.push(copy);
  };

  for (const doc of docs) {
    const arr = objValueResolve(doc == null ? {} : doc, path);
    const arrType = typeOf(arr);

    if (arrType === 'array' && arr.length > 0) {
      for (let i = 0; i < arr.length; i++) pushCopy(doc, arr[i], i);
    } else if (arrType === 'null') {
      if (preserveNull) pushCopy(doc, null, null);
    } else if (arrType === 'undefined') {
      if (preserveNull) pushPreserved(doc);
    } else if (arrType === 'array') {
      if (preserveNull) pushPreserved(doc);
    } else {
      // MongoDB-style $unwind treats a non-null scalar as a single-element value.
      pushCopy(doc, arr, 0);
    }
  }

  return out;
};

const GROUP_ACCUMULATORS = new Set(['$sum', '$avg', '$min', '$max', '$push', '$first', '$last', '$addToSet', '$count']);

const validateGroupSpec = (spec) => {
  if (typeOf(spec) !== 'object' || spec === null) throw new Error('[aggregate] invalid $group spec');
  if (!Object.prototype.hasOwnProperty.call(spec, '_id')) {
    throw new Error('[aggregate] invalid $group spec: _id is required');
  }
  for (const [field, expr] of Object.entries(spec)) {
    if (field === '_id') continue;
    if (typeOf(expr) !== 'object' || expr === null) {
      throw new Error(`[aggregate] invalid $group accumulator for "${field}"`);
    }
    const keys = Object.keys(expr);
    if (keys.length !== 1) {
      throw new Error(`[aggregate] invalid $group accumulator for "${field}"`);
    }
    if (!GROUP_ACCUMULATORS.has(keys[0])) {
      throw new Error(`[aggregate] unknown group accumulator: ${keys[0]}`);
    }
    if (keys[0] === '$count' && (typeOf(expr[keys[0]]) !== 'object' || Object.keys(expr[keys[0]]).length !== 0)) {
      throw new Error(`[aggregate] invalid $group accumulator for "${field}": $count takes an empty object`);
    }
  }
};

const initializeGroupAccumulator = (idValue, spec) => {
  const init = { _id: idValue };
  for (const [outField, expr] of Object.entries(spec)) {
    if (outField === '_id') continue;
    const op = Object.keys(expr)[0];
    if (op === '$sum') init[outField] = 0;
    else if (op === '$push' || op === '$addToSet') init[outField] = [];
    else if (op === '$avg') init[outField] = { sum: 0, cnt: 0 };
    else if (op === '$max') init[outField] = undefined;
    else if (op === '$min') init[outField] = undefined;
    else if (op === '$first') init[outField] = unset;
    else if (op === '$last') init[outField] = undefined;
    else if (op === '$count') init[outField] = 0;
  }
  return init;
};

const updateGroupAccumulator = (groupAccumulator, doc, spec) => {
  for (const [outField, expr] of Object.entries(spec)) {
    if (outField === '_id') continue;
    const op = Object.keys(expr)[0];
    const valSpec = expr[op];
    if (op === '$sum') {
      const v = numericValue(doc, valSpec);
      if (v !== undefined) groupAccumulator[outField] += v;
    } else if (op === '$push' || op === '$addToSet') {
      const v = getValueFromSpec(doc, valSpec);
      // Missing values are ignored, like MongoDB's $push/$addToSet.
      if (v === undefined) continue;
      if (op === '$addToSet') {
        if (!groupAccumulator[outField].some((el) => deepEqual(el, v))) groupAccumulator[outField].push(v);
      } else {
        groupAccumulator[outField].push(v);
      }
    } else if (op === '$avg') {
      const v = numericValue(doc, valSpec);
      if (v !== undefined) {
        groupAccumulator[outField].sum += v;
        groupAccumulator[outField].cnt += 1;
      }
    } else if (op === '$max') {
      const v = getValueFromSpec(doc, valSpec);
      // null and missing are ignored, like MongoDB's $min/$max.
      if (v === undefined || v === null) continue;
      if (groupAccumulator[outField] === undefined || bsonCompare(v, groupAccumulator[outField]) > 0) groupAccumulator[outField] = v;
    } else if (op === '$min') {
      const v = getValueFromSpec(doc, valSpec);
      if (v === undefined || v === null) continue;
      if (groupAccumulator[outField] === undefined || bsonCompare(v, groupAccumulator[outField]) < 0) groupAccumulator[outField] = v;
    } else if (op === '$first') {
      if (groupAccumulator[outField] === unset) {
        const v = getValueFromSpec(doc, valSpec);
        groupAccumulator[outField] = v;
      }
    } else if (op === '$last') {
      const v = getValueFromSpec(doc, valSpec);
      groupAccumulator[outField] = v;
    } else if (op === '$count') {
      groupAccumulator[outField] += 1;
    }
  }
};

const finalizeGroupResults = (groups, avgFields, nullableFields) => {
  const out = [];
  for (const groupValue of groups.values()) {
    for (const field of avgFields) {
      const { sum, cnt } = groupValue[field];
      groupValue[field] = cnt === 0 ? null : sum / cnt;
    }
    // $first/$last/$min/$max return null when the result is missing, like MongoDB.
    for (const field of nullableFields) {
      if (groupValue[field] === undefined) groupValue[field] = null;
    }
    out.push(groupValue);
  }
  return out;
};

const groupStage = (docs, spec) => {
  validateGroupSpec(spec);
  const groups = new Map();
  const avgFields = [];
  const nullableFields = [];
  for (const [field, expr] of Object.entries(spec)) {
    if (field === '_id') continue;
    const op = Object.keys(expr)[0];
    if (op === '$avg') avgFields.push(field);
    if (op === '$min' || op === '$max' || op === '$first' || op === '$last') nullableFields.push(field);
  }

  for (const d of docs) {
    // A missing group key collapses into the null group, like MongoDB.
    const idValue =
      spec._id === null
        ? null
        : typeOf(spec._id) === 'string' && spec._id.startsWith('$')
          ? resolveRefString(d, spec._id)
          : typeOf(spec._id) === 'object'
            ? evaluateExpression(spec._id, d)
            : spec._id;
    const groupId = idValue === undefined ? null : idValue;

    const key = canonicalKey(groupId);
    if (!groups.has(key)) {
      groups.set(key, initializeGroupAccumulator(groupId, spec));
    }
    const groupAccumulator = groups.get(key);
    updateGroupAccumulator(groupAccumulator, d, spec);
  }
  return finalizeGroupResults(groups, avgFields, nullableFields);
};

const isProjectIncludeValue = (v) => v === 1 || v === true;
const isProjectExcludeValue = (v) => v === 0 || v === false;

const projectStage = (docs, spec) => {
  // MongoDB rejects a non-object $project spec (document_source_project.cpp,
  // 15969), instead of treating it as "keep everything".
  if (typeOf(spec) !== 'object') throw new Error('[aggregate] $project specification must be an object');
  return docs.map((d) => {
    const entries = Object.entries(spec);
    for (const [k, v] of entries) {
      const isOperatorRef = typeOf(v) === 'string' && v.startsWith('$');
      const isComputed = typeOf(v) === 'object' && v !== null;
      if (!isProjectIncludeValue(v) && !isProjectExcludeValue(v) && !isOperatorRef && !isComputed) {
        throw new Error(`[aggregate] unsupported $project value for "${k}"`);
      }
    }
    const hasInclude = entries.some(([, v]) => isProjectIncludeValue(v) || (typeOf(v) === 'string' && v.startsWith('$')) || (typeOf(v) === 'object' && v !== null));
    const out = {};

    if (hasInclude) {
      for (const [k, v] of entries) {
        if (isProjectExcludeValue(v)) {
          // _id may be excluded from an inclusion projection, like MongoDB.
          if (k !== '_id') throw new Error(`[aggregate] cannot exclude field "${k}" in an inclusion $project`);
          continue;
        }
        if (isProjectIncludeValue(v)) {
          const val = objValueResolve(d, k);
          if (val !== undefined) setByPath(out, k, val, true);
        } else if (typeOf(v) === 'string' && v.startsWith('$')) {
          const val = resolveRefString(d, v);
          if (val !== undefined) setByPath(out, k, val, true);
        } else if (typeOf(v) === 'object' && v !== null) {
          // Computed fields resolving to missing are omitted, like MongoDB.
          const val = evaluateExpression(v, d);
          if (val !== undefined) setByPath(out, k, val, true);
        }
      }
      return out;
    }

    // Deep-copy excluded values: deleteByPath below must not reach into the
    // source documents through shared references.
    for (const key of Object.keys(d)) setOwnProperty(out, key, objClone(d[key]));

    for (const [k, v] of entries) {
      deleteByPath(out, k);
    }

    return out;
  });
};

const skipStage = (docs, n) => {
  const normalizedSkip = Math.max(0, parseInt(String(n), 10) || 0);
  return docs.slice(normalizedSkip);
};

const limitStage = (docs, n) => {
  const normalizedLimit = Math.max(0, parseInt(String(n), 10) || 0);
  return docs.slice(0, normalizedLimit);
};

const lookupStage = (docs, spec) => {
  if (typeOf(spec) !== 'object') throw new Error('[aggregate] invalid $lookup spec');

  const { from, localField, foreignField, as } = spec;
  const fromIsArray = typeOf(from) === 'array';
  const fromIsCollection = typeOf(from) === 'object' && typeOf(from._items) === 'array';

  if (!fromIsArray && !fromIsCollection) throw new Error('[aggregate] invalid $lookup spec: from');
  if (typeOf(localField) !== 'string' || !localField) throw new Error('[aggregate] invalid $lookup spec: localField');
  if (typeOf(foreignField) !== 'string' || !foreignField)
    throw new Error('[aggregate] invalid $lookup spec: foreignField');
  if (typeOf(as) !== 'string' || !as) throw new Error('[aggregate] invalid $lookup spec: as');

  const foreignCollection = fromIsArray ? from : from._items;
  const foreignMap = new Map();
  const addToMap = (key, item) => {
    if (!foreignMap.has(key)) foreignMap.set(key, []);
    foreignMap.get(key).push(item);
  };
  for (const item of foreignCollection) {
    const foreignValue = objValueResolve(item, foreignField);
    const clone = objClone(item);
    // A missing or null foreignField is treated as null for matching, like MongoDB.
    if (typeOf(foreignValue) === 'array') {
      // An array foreignField matches through its elements and as a whole
      // value, like MongoDB's $lookup with an array.
      for (const el of foreignValue) addToMap(canonicalKey(el), clone);
      addToMap(canonicalKey(foreignValue), clone);
    } else {
      addToMap(canonicalKey(foreignValue ?? null), clone);
    }
  }

  return docs.map((doc) => {
    const localValue = objValueResolve(doc, localField);
    let matched = [];
    if (typeOf(localValue) === 'array') {
      // An array localField matches through its elements and as a whole
      // value; each match appears once.
      const seen = new Set();
      const tryKey = (key) => {
        if (seen.has(key)) return;
        seen.add(key);
        for (const m of foreignMap.get(key) || []) {
          if (!matched.includes(m)) matched.push(m);
        }
      };
      for (const el of localValue) tryKey(canonicalKey(el));
      tryKey(canonicalKey(localValue));
    } else {
      // A missing localField is treated as null for matching, like MongoDB.
      matched = foreignMap.get(canonicalKey(localValue ?? null)) || [];
    }
    const copy = objClone(doc);
    setByPath(copy, as, matched, true);
    return copy;
  });
};

const aggregate = (docs = [], pipeline = [], indexManager = null) => {
  const initial = typeOf(docs) === 'array' ? docs.slice() : [];
  const result = pipeline.reduce((cur, stage, stageIndex) => {
    const key = Object.keys(stage)[0];
    const spec = stage[key];
    if (key === '$match') return applyQuery(cur, spec, { indexManager: stageIndex === 0 ? indexManager : null });
    if (key === '$unwind') return unwindStage(cur, spec);
    if (key === '$group') return groupStage(cur, spec);
    if (key === '$sort') {
      // MongoDB validates the stage spec itself (document_source_sort.cpp):
      // 15973 for a non-object spec, 15976 for a spec without sort keys.
      if (typeOf(spec) !== 'object') throw new Error('[sort] the $sort key specification must be an object');
      if (Object.keys(spec).length === 0) throw new Error('[sort] $sort stage must have at least one sort key');
      return sortDocuments(cur, spec);
    }
    if (key === '$project') return projectStage(cur, spec);
    if (key === '$limit') return limitStage(cur, spec);
    if (key === '$skip') return skipStage(cur, spec);
    if (key === '$lookup') return lookupStage(cur, spec);
    throw new Error(`[aggregate] unknown pipeline stage: ${key}`);
  }, initial);
  return result.map((doc) => objClone(doc));
};

export { aggregate };
