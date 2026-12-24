export class StudioHint extends Error {}

let seq = 1;
export const nextId = () => `n${seq++}`;

export function parseJson(text, label) {
  try { return JSON.parse(text); } catch (e) { throw new StudioHint(`${label}: invalid JSON — ${e.message}`); }
}

export function safeArray(text) {
  try { const x = JSON.parse(text); return Array.isArray(x) ? x : null; } catch { return null; }
}

export function schemaFor(data) {
  const found = new Map();
  const walk = (obj, p = '', depth = 0) => {
    if (depth > 5 || obj == null || typeof obj !== 'object') return;
    if (Array.isArray(obj)) { if (obj[0] && typeof obj[0] === 'object') walk(obj[0], p, depth + 1); return; }
    for (const [k, v] of Object.entries(obj)) {
      const path = p ? `${p}.${k}` : k;
      const type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
      found.set(path, type);
      if (v && typeof v === 'object') walk(v, path, depth + 1);
    }
  };
  data.slice(0, 100).forEach((x) => walk(x));
  return [...found].map(([path, type]) => ({ path, type })).sort((a, b) => a.path.localeCompare(b.path));
}

export function firstStringField(schema) {
  return schema.find((x) => x.type === 'string' && x.path !== '_id')?.path || schema[0]?.path || '';
}

export function firstNumberField(schema) {
  return schema.find((x) => x.type === 'number' && x.path !== '_id')?.path || schema[0]?.path || '';
}

export function typed(v, field, schema) {
  const s = String(v ?? '').trim();
  if (s === '') return '';
  if (s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  const meta = schema.find((x) => x.path === field);
  if ((meta?.type === 'number' || (!meta && /^-?(?:\d+\.?\d*|\.\d+)$/.test(s))) && Number.isFinite(Number(s))) return Number(s);
  return s;
}

export function typedList(v, field, schema) {
  return String(v ?? '').split(',').map((x) => typed(x, field, schema)).filter((x) => x !== '');
}

// ---------- condition tree nodes ----------
const sampleFor = (docs, field) => {
  if (!Array.isArray(docs)) return undefined;
  for (const d of docs) {
    const v = field.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
    if (v !== undefined && v !== null && typeof v !== 'object') return String(v);
  }
  return undefined;
};

export function newCondition(schema, docs) {
  const paths = schema.map((x) => x.path);
  const nonId = schema.find((x) => x.path !== '_id' && (x.type === 'string' || x.type === 'number'));
  const field = paths.includes('status') ? 'status' : nonId?.path || firstStringField(schema);
  const meta = schema.find((x) => x.path === field);
  let value = meta?.type === 'boolean' ? 'true' : sampleFor(docs, field);
  if (value === undefined) value = field === 'status' ? 'completed' : meta?.type === 'number' ? '100' : '';
  return { id: nextId(), type: 'condition', field, op: 'eq', value, regexOptions: 'i' };
}

export function subSchemaFor(schema, arrayPath) {
  const prefix = `${arrayPath}.`;
  return schema.filter((f) => f.path.startsWith(prefix)).map((f) => ({ path: f.path.slice(prefix.length), type: f.type }));
}

export function newGroup(schema, docs) {
  return { id: nextId(), type: 'group', op: '$and', children: [newCondition(schema, docs)] };
}

export function newExpr(schema) {
  return { id: nextId(), type: 'expr', leftField: firstNumberField(schema), op: '$gt', rightMode: 'value', rightField: '', rightValue: '100' };
}

export function findNode(nodes, nodeId) {
  for (const n of nodes) {
    if (n.id === nodeId) return n;
    if (n.children) { const f = findNode(n.children, nodeId); if (f) return f; }
  }
  return null;
}

export function updateNode(nodes, nodeId, patch) {
  return nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n.children ? { ...n, children: updateNode(n.children, nodeId, patch) } : n));
}

export function appendChild(nodes, nodeId, child) {
  return nodes.map((n) => (n.id === nodeId ? { ...n, children: [...(n.children || []), child] } : n.children ? { ...n, children: appendChild(n.children, nodeId, child) } : n));
}

export function removeNode(nodes, nodeId) {
  return nodes
    .filter((n) => n.id !== nodeId)
    .map((n) => (n.children ? { ...n, children: removeNode(n.children, nodeId) } : n));
}
