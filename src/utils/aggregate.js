import { applyQuery } from './applyQuery.js';
import { evaluateExpression, evaluateOperand } from './expressions.js';
import { deleteByPath, isPlainObject, objClone, objValueResolve, setByPath, sortDocuments } from './object.js';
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
  if (type === 'null' || type === 'undefined') return `${type}:${type}`;

  throw new Error(`[aggregate] unsupported key value: ${type}`);
};

const parseUnwindSpec = (source) => {
  const type = typeOf(source);
  let path;

  if (type === 'string') path = source;
  else if (type === 'object') path = source.path || source.$path || source.field;

  if (typeOf(path) !== 'string' || !path || path === '$') {
    throw new Error('[aggregate] invalid $unwind spec: path');
  }

  return { path, preserveNull: !!source.preserveNullAndEmptyArrays };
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
  const { path: rawPath, preserveNull } = parseUnwindSpec(spec);
  const path = rawPath.startsWith('$') ? rawPath.slice(1) : rawPath;
  const out = [];

  const pushCopy = (doc, value) => {
    const copy = objClone(doc);
    setByPath(copy, path, value, true);
    out.push(copy);
  };

  for (const doc of docs) {
    const arr = objValueResolve(doc == null ? {} : doc, path);
    const arrType = typeOf(arr);

    if (arrType === 'null' || arrType === 'undefined' || (arrType === 'array' && arr.length === 0)) {
      if (preserveNull) pushCopy(doc, null);
      continue;
    }

    if (arrType === 'array') {
      for (const el of arr) pushCopy(doc, el);
    } else {
      // MongoDB-style $unwind treats a non-null scalar as a single-element value.
      pushCopy(doc, arr);
    }
  }

  return out;
};

const initializeGroupAccumulator = (idValue, spec) => {
  const init = { _id: idValue };
  for (const [outField, expr] of Object.entries(spec)) {
    if (outField === '_id') continue;
    const op = Object.keys(expr)[0];
    if (op === '$sum') init[outField] = 0;
    else if (op === '$push') init[outField] = [];
    else if (op === '$avg') init[outField] = { sum: 0, cnt: 0 };
    else if (op === '$max') init[outField] = undefined;
    else if (op === '$min') init[outField] = undefined;
    else if (op === '$first') init[outField] = unset;
    else if (op === '$last') init[outField] = undefined;
    else init[outField] = null;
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
    } else if (op === '$push') {
      const v = getValueFromSpec(doc, valSpec);
      groupAccumulator[outField].push(v);
    } else if (op === '$avg') {
      const v = numericValue(doc, valSpec);
      if (v !== undefined) {
        groupAccumulator[outField].sum += v;
        groupAccumulator[outField].cnt += 1;
      }
    } else if (op === '$max') {
      const v = getValueFromSpec(doc, valSpec);
      if (groupAccumulator[outField] === undefined || bsonCompare(v, groupAccumulator[outField]) > 0) groupAccumulator[outField] = v;
    } else if (op === '$min') {
      const v = getValueFromSpec(doc, valSpec);
      if (groupAccumulator[outField] === undefined || bsonCompare(v, groupAccumulator[outField]) < 0) groupAccumulator[outField] = v;
    } else if (op === '$first') {
      if (groupAccumulator[outField] === unset) {
        const v = getValueFromSpec(doc, valSpec);
        groupAccumulator[outField] = v;
      }
    } else if (op === '$last') {
      const v = getValueFromSpec(doc, valSpec);
      groupAccumulator[outField] = v;
    }
  }
};

const finalizeGroupResults = (groups, avgFields) => {
  const out = [];
  for (const groupValue of groups.values()) {
    for (const field of avgFields) {
      const { sum, cnt } = groupValue[field];
      groupValue[field] = cnt === 0 ? null : sum / cnt;
    }
    out.push(groupValue);
  }
  return out;
};

const groupStage = (docs, spec) => {
  const groups = new Map();
  const avgFields = Object.entries(spec)
    .filter(([field, expr]) => field !== '_id' && Object.keys(expr)[0] === '$avg')
    .map(([field]) => field);

  for (const d of docs) {
    const idValue =
      spec._id === null
        ? null
        : typeOf(spec._id) === 'string' && spec._id.startsWith('$')
          ? resolveRefString(d, spec._id)
          : typeOf(spec._id) === 'object'
            ? evaluateExpression(spec._id, d)
            : spec._id;

    const key = canonicalKey(idValue);
    if (!groups.has(key)) {
      groups.set(key, initializeGroupAccumulator(idValue, spec));
    }
    const groupAccumulator = groups.get(key);
    updateGroupAccumulator(groupAccumulator, d, spec);
  }
  return finalizeGroupResults(groups, avgFields);
};

const projectStage = (docs, spec) => {
  return docs.map((d) => {
    if (typeOf(spec) !== 'object') return { ...d };

    const hasInclude = Object.entries(spec).some(([, v]) => v !== 0);
    const out = {};

    if (hasInclude) {
      for (const [k, v] of Object.entries(spec)) {
        if (v === 1) {
          const val = objValueResolve(d, k);
          if (val !== undefined) setByPath(out, k, val, true);
        } else if (typeOf(v) === 'string' && v.startsWith('$')) {
          const val = resolveRefString(d, v);
          if (val !== undefined) setByPath(out, k, val, true);
        } else if (typeOf(v) === 'object') {
          setByPath(out, k, evaluateExpression(v, d), true);
        }
      }
      return out;
    }

    for (const key of Object.keys(d)) out[key] = d[key];

    for (const [k, v] of Object.entries(spec)) {
      if (v === 0) deleteByPath(out, k);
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
  for (const item of foreignCollection) {
    const foreignValue = objValueResolve(item, foreignField);
    if (foreignValue !== undefined) {
      const key = canonicalKey(foreignValue);
      if (!foreignMap.has(key)) foreignMap.set(key, []);
      foreignMap.get(key).push(objClone(item));
    }
  }

  return docs.map((doc) => {
    const localValue = objValueResolve(doc, localField);
    const matched = localValue !== undefined ? foreignMap.get(canonicalKey(localValue)) || [] : [];
    return { ...objClone(doc), [as]: matched };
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
    if (key === '$sort') return sortDocuments(cur, spec);
    if (key === '$project') return projectStage(cur, spec);
    if (key === '$limit') return limitStage(cur, spec);
    if (key === '$skip') return skipStage(cur, spec);
    if (key === '$lookup') return lookupStage(cur, spec);
    throw new Error(`[aggregate] unknown pipeline stage: ${key}`);
  }, initial);
  return result.map((doc) => objClone(doc));
};

export { aggregate };
