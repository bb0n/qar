import { StudioHint, typed, typedList, subSchemaFor } from './schema.js';

const OP_MAP = { ne: '$ne', gt: '$gt', gte: '$gte', lt: '$lt', lte: '$lte', in: '$in', nin: '$nin', exists: '$exists', regex: '$regex', size: '$size', all: '$all', elemMatch: '$elemMatch', type: '$type', mod: '$mod' };

const CALC_MAP = { multiply: '$multiply', divide: '$divide', concat: '$concat', ifNull: '$ifNull' };

export function buildNode(n, schema) {
  if (n.type === 'group') {
    const children = (n.children || []).map((c) => buildNode(c, schema));
    if (n.op === '$not') return { $not: children.length === 1 ? children[0] : { $and: children } };
    return { [n.op]: children };
  }
  if (n.type === 'expr') {
    const right = n.rightMode === 'field' ? '$' + n.rightField : typed(n.rightValue, n.leftField, schema);
    return { $expr: { [n.op]: ['$' + n.leftField, right] } };
  }
  let v = typed(n.value, n.field, schema);
  if (['in', 'nin', 'all'].includes(n.op)) v = typedList(n.value, n.field, schema);
  if (n.op === 'exists') v = n.value !== 'false';
  if (n.op === 'size') v = Number(n.value);
  if (n.op === 'mod') v = [Number(n.modDivisor || 1), Number(n.modRemainder || 0)];
  if (n.op === 'elemMatch') {
    const subSchema = subSchemaFor(schema, n.field);
    const merged = {};
    for (const c of n.children || []) {
      if (c.type !== 'condition') continue;
      for (const [field, spec] of Object.entries(buildNode(c, subSchema))) {
        const bothSpecs = (x) => x && typeof x === 'object' && !Array.isArray(x);
        merged[field] = bothSpecs(merged[field]) && bothSpecs(spec) ? { ...merged[field], ...spec } : spec;
      }
    }
    v = merged;
  }
  const spec = n.op === 'eq' ? v : { [OP_MAP[n.op]]: v };
  if (n.op === 'regex' && n.regexOptions) spec.$options = n.regexOptions;
  return { [n.field]: spec };
}

export function buildQuery(conditions, logic, schema) {
  const bits = conditions.map((n) => buildNode(n, schema));
  if (!bits.length) return {};
  if (bits.length === 1) return bits[0];
  if ((logic === '$and' || logic === 'plain')) {
    // human style: { price: { $gt: 300, $lt: 500 }, stock: { $gte: 25 } } instead of $and
    const merged = {};
    let ok = true;
    for (const bit of bits) {
      for (const [field, spec] of Object.entries(bit)) {
        const prev = merged[field];
        if (prev === undefined) { merged[field] = spec; continue; }
        const bothSpecs = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
        if (bothSpecs(prev) && bothSpecs(spec) && !Object.keys(prev).some((k) => k in spec)) {
          merged[field] = { ...prev, ...spec };
        } else { ok = false; break; }
      }
      if (!ok) break;
    }
    if (ok) return merged;
  }
  if (logic === 'plain') return { $and: bits };
  return { [logic]: bits };
}

function computedExpr(c, schema) {
  if (c.fn === 'pickField') return '$' + c.left;
  const operand = (side) => (c[side + 'Mode'] === 'field' ? '$' + c[side] : typed(c[side], '', schema));
  const left = operand('left');
  if (c.fn === 'toUpper') return { $toUpper: left };
  if (c.fn === 'toLower') return { $toLower: left };
  return { [CALC_MAP[c.fn]]: [left, operand('right')] };
}

export function buildPipeline(inputs, schema) {
  const { goal, logic, conditions, groupFields, accumulators, computed, unwinds, joins, hiddenColumns, sort, skip, limit } = inputs;
  const stages = [];
  const q = buildQuery(conditions, logic, schema);
  if (Object.keys(q).length) stages.push({ $match: q });
  for (const u of unwinds) {
    if (!u.path) continue;
    stages.push({ $unwind: u.preserve ? { path: '$' + u.path, preserveNullAndEmptyArrays: true } : '$' + u.path });
  }
  for (const j of joins) {
    if (!j.from) throw new StudioHint('The join needs a collection. Choose one from the dropdown.');
    if (!j.localField || !j.foreignField) throw new StudioHint(`The join with "${j.from}" needs both a local field and a matching field in the other collection.`);
    stages.push({ $lookup: { from: j.from, localField: j.localField, foreignField: j.foreignField, as: j.as || j.from } });
  }
  if (goal === 'grouped') {
    if (!groupFields.length) throw new StudioHint('Choose at least one field to group by.');
    const key = {};
    for (const g of groupFields) {
      if (!g.field) throw new StudioHint('Choose a field for every group key.');
      key[g.as || g.field] = '$' + g.field;
    }
    const group = { _id: key };
    for (const a of accumulators) {
      if (!a.as) continue;
      if (a.op === 'count') { group[a.as] = { $sum: 1 }; continue; }
      if (!a.field) throw new StudioHint(`Choose a field for the "${a.as}" calculation.`);
      group[a.as] = { [`$${a.op}`]: '$' + a.field };
    }
    stages.push({ $group: group });
    const proj = { _id: 0 };
    groupFields.forEach((g) => { if (g.field) proj[g.as || g.field] = `$_id.${g.as || g.field}`; });
    accumulators.forEach((a) => { if (a.as) proj[a.as] = 1; });
    stages.push({ $project: proj });
  } else {
    const activeComputed = computed.filter((c) => c.as);
    const paths = schema.map((x) => x.path);
    const tops = [...new Set(paths.map((p) => p.split('.')[0]))];
    const joinNames = joins.map((j) => j.as || j.from).filter(Boolean);
    const hidden = hiddenColumns.filter((h) => paths.includes(h));
    if (hidden.length || activeComputed.length || joinNames.length) {
      const p = {};
      const isHidden = (path) => {
        const parts = path.split('.');
        return parts.some((_, i) => hidden.includes(parts.slice(0, i + 1).join('.')));
      };
      for (const t of tops) {
        if (isHidden(t)) continue;
        if (!paths.some((c) => c.startsWith(t + '.') && isHidden(c))) { p[t] = 1; continue; }
        const leaves = paths.filter(
          (c) => c.startsWith(t + '.') && !isHidden(c) && !paths.some((x) => x.startsWith(c + '.') && isHidden(x)),
        );
        if (!leaves.length) continue;
        if (schema.find((x) => x.path === t)?.type === 'array') {
          const mapping = {};
          for (const c of leaves) mapping[c.slice(t.length + 1)] = `$$it.${c.slice(t.length + 1)}`;
          p[t] = { $map: { input: `$${t}`, as: 'it', in: mapping } };
        } else {
          for (const c of leaves) p[c] = 1;
        }
      }
      joinNames.forEach((n) => { p[n] = 1; });
      if (!Object.keys(p).length) p._id = 1;
      activeComputed.forEach((c) => { p[c.as] = computedExpr(c, schema); });
      stages.push({ $project: p });
    }
  }
  const sortObj = {};
  for (const s of sort) { if (s.field) sortObj[s.field] = Number(s.dir); }
  if (Object.keys(sortObj).length) stages.push({ $sort: sortObj });
  if (skip !== '' && Number(skip) > 0) stages.push({ $skip: Number(skip) });
  if (limit !== '' && Number(limit) > 0) stages.push({ $limit: Number(limit) });
  return stages;
}

function simpleCall(inputs, primary) {
  const q = buildQuery(inputs.conditions, inputs.logic, inputs.schema);
  const arg = Object.keys(q).length ? jsValue(q) : '';
  if (inputs.goal === 'count') return `${primary}.count(${arg})`;
  if (inputs.goal === 'first') return `${primary}.findOne(${arg})`;
  if (inputs.goal === 'exists') return `${primary}.exists(${arg})`;
  if (inputs.goal === 'distinct') {
    if (!inputs.distinctField) return null;
    return `${primary}.distinct('${inputs.distinctField}'${arg ? `, ${arg}` : ''})`;
  }
  return null;
}

// compact pretty-printer: short values inline, long ones broken line by line
export function jsValue(v, level = 0) {
  function prop(k) { return /^[A-Za-z_$][\w$]*$/.test(k) || k === 'from' ? k : JSON.stringify(k); }
  function one(x) {
    if (x === null) return 'null';
    if (typeof x === 'string') return JSON.stringify(x);
    if (typeof x === 'number' || typeof x === 'boolean') return String(x);
    if (Array.isArray(x)) return x.length ? `[${x.map((y) => one(y)).join(', ')}]` : '[]';
    if (typeof x === 'object') {
      const es = Object.entries(x);
      return es.length ? `{ ${es.map(([k, val]) => kv(k, val)).join(', ')} }` : '{}';
    }
    return 'undefined';
  }
  function kv(k, val) {
    // `from` refers to another Qar instance, so it stays a bare identifier
    return `${prop(k)}: ${k === 'from' && typeof val === 'string' ? val : one(val)}`;
  }
  if (typeof v !== 'object' || v === null) return one(v);
  const inline = one(v);
  if (inline.length + level * 2 <= 100) return inline;
  const pad = '  '.repeat(level);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return `[\n${v.map((x) => pad + '  ' + jsValue(x, level + 1)).join(',\n')},\n${pad}]`;
  }
  const entries = Object.entries(v);
  if (!entries.length) return '{}';
  return `{\n${entries.map(([k, val]) => pad + '  ' + kv(k, val)).join(',\n')},\n${pad}}`;
}

// collection names become Qar instance variables; the data is not embedded — each header line points at a `<name>Data` records variable
export function codeHeader(collections, used) {
  if (!collections.length) throw new StudioHint('Add at least one collection on the left to query it.');
  const list = used ? collections.filter((c) => used.has(c.name)) : collections;
  if (!list.length) return '';
  const lines = [`import Qar from 'qarjs';`, ''];
  for (const c of list) lines.push(`const ${c.name} = new Qar(${c.name}Data);`);
  lines.push('');
  return lines.join('\n') + '\n';
}

export function queryExpression(inputs) {
  const primary = inputs.primary;
  if (!['records', 'grouped'].includes(inputs.goal)) {
    const call = simpleCall(inputs, primary);
    if (!call) {
      throw new StudioHint(inputs.goal === 'distinct' ? 'Choose which field should be listed.' : 'Add at least one condition for this outcome.');
    }
    return call;
  }
  const stages = buildPipeline(inputs, inputs.schema);
  if (inputs.goal === 'grouped' && stages.length === 0) throw new StudioHint('Add at least one group key or calculation.');
  const stageLines = stages.map((s) => '  ' + jsValue(s, 1));
  return `${primary}.aggregate([\n${stageLines.join(',\n')},\n])`;
}

export function generateCode(collections, inputs) {
  const primary = inputs.primary || collections[0].name;
  const call = queryExpression({ ...inputs, primary });
  const used = ['records', 'grouped'].includes(inputs.goal)
    ? new Set([primary, ...(inputs.joins || []).map((j) => j.from).filter(Boolean)])
    : new Set([primary]);
  return `${codeHeader(collections, used)}const result = ${call};\n\nconsole.log(result);`;
}

// if the editor holds a single expression (or a lone `return <expr>`), pull out `<expr>`
export function asExpression(code) {
  const t = code.trim().replace(/;\s*$/, '');
  for (const candidate of [t, t.replace(/^return\s+/, '')]) {
    if (!candidate) continue;
    try { new Function(`"use strict"; return (${candidate});`); return candidate; } catch { /* not a single expression */ }
  }
  return null;
}

export function proCodeSnippet(collections, editorText) {
  const expr = asExpression(editorText);
  const rhs = expr ?? `(() => {\n${editorText.split('\n').map((l) => `  ${l}`).join('\n')}\n})()`;
  const used = new Set(collections.filter((c) => new RegExp(`(?<![\\w$])${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`).test(editorText)).map((c) => c.name));
  return `${codeHeader(collections, used)}const result = ${rhs};\n\nconsole.log(result);`;
}

// ---------- execution (in-browser, on the real engine) ----------

function collectionScope(collections, Qar) {
  const valid = collections.filter((c) => /^[A-Za-z_$][\w$]*$/.test(c.name));
  return {
    names: valid.map((c) => c.name),
    values: [Qar, ...valid.map((c) => new Qar(c.data))],
  };
}

export function runGuided(collections, inputs, Qar) {
  const { names, values } = collectionScope(collections, Qar);
  const expr = queryExpression({ ...inputs, primary: inputs.primary || names[0] });
  return new Function('Qar', ...names, `"use strict"; return (${expr});`)(...values);
}

export function runPro(editorText, collections, Qar) {
  const { names, values } = collectionScope(collections, Qar);
  const expr = asExpression(editorText);
  const body = expr !== null ? `return (${expr});` : editorText;
  return new Function('Qar', ...names, `"use strict"; return (async () => { ${body} })();`)(...values);
}
