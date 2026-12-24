import { Plus, Trash2, Group } from 'lucide-react';
import { QUERY_OPS, EXPR_OPS } from '../lib/constants.js';
import { nextId, newCondition, newGroup, updateNode, removeNode, appendChild, subSchemaFor } from '../lib/schema.js';
import FieldSelect, { fieldOptions } from './FieldSelect.jsx';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const GROUP_OPS = [
  { value: '$and', label: 'All (AND)' },
  { value: '$or', label: 'Any (OR)' },
  { value: '$nor', label: 'None (NOR)' },
  { value: '$not', label: 'Not (NOT)' },
];

const TYPE_OPTIONS = ['string', 'number', 'boolean', 'object', 'array', 'null'].map((t) => ({ value: t, label: t }));
const FIELD_OPS = QUERY_OPS.map(([value, label]) => ({ value, label }));
const SUB_FIELD_OPS = FIELD_OPS.filter((o) => o.value !== 'elemMatch');

const docSample = (docs, path) => {
  for (const d of docs || []) {
    const v = path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
    if (v != null && typeof v !== 'object') return String(v);
  }
  return '';
};

const elemFieldValue = (docs, arrayField, subField) => {
  for (const d of docs || []) {
    const arr = arrayField.split('.').reduce((o, k) => (o == null ? undefined : o[k]), d);
    const v = Array.isArray(arr) ? arr[0]?.[subField] : undefined;
    if (v != null && typeof v !== 'object') return String(v);
  }
  return undefined;
};

function makeSubCondition(subSchema, docs, arrayField) {
  const meta = subSchema.find((f) => f.type === 'number') || subSchema[0];
  const field = meta?.path || '';
  const isNum = meta?.type === 'number';
  return {
    id: nextId(),
    type: 'condition',
    field,
    op: isNum ? 'gte' : 'eq',
    value: elemFieldValue(docs, arrayField, field) ?? (isNum ? '0' : ''),
    regexOptions: 'i',
  };
}

function Operand({ n, fieldType, patch }) {
  if (n.op === 'exists') {
    return (
      <FieldSelect
        value={n.value === 'false' ? 'false' : 'true'}
        onChange={(v) => patch({ value: v })}
        options={[{ value: 'true', label: 'Yes, exists' }, { value: 'false', label: 'No, missing' }]}
      />
    );
  }
  if (n.op === 'elemMatch') {
    return <span className="truncate px-1 text-xs text-muted-foreground italic">rules below ↓</span>;
  }
  if (n.op === 'type') {
    return <FieldSelect value={n.value || 'string'} onChange={(v) => patch({ value: v })} options={TYPE_OPTIONS} />;
  }
  if (n.op === 'mod') {
    return (
      <div className="grid min-w-0 grid-cols-2 gap-1">
        <Input type="number" className="h-8 min-w-0 text-sm" value={n.modDivisor ?? 5} onChange={(e) => patch({ modDivisor: e.target.value })} placeholder="div" title="Divisor" />
        <Input type="number" className="h-8 min-w-0 text-sm" value={n.modRemainder ?? 0} onChange={(e) => patch({ modRemainder: e.target.value })} placeholder="rem" title="Remainder" />
      </div>
    );
  }
  if (n.op === 'in' || n.op === 'nin' || n.op === 'all') {
    return <Input className="h-8 min-w-0 text-sm" value={n.value} placeholder="a, b, c" title="Separate values with commas" onChange={(e) => patch({ value: e.target.value })} />;
  }
  if (n.op === 'regex') {
    const insensitive = (n.regexOptions ?? 'i') === 'i';
    return (
      <div className="flex min-w-0 items-center gap-1">
        <Input className="h-8 min-w-0 text-sm" value={n.value} placeholder="pattern, e.g. ^ORD-" onChange={(e) => patch({ value: e.target.value })} />
        <Button
          type="button"
          variant={insensitive ? 'secondary' : 'outline'}
          size="icon-sm"
          className={`shrink-0 text-xs font-semibold ${insensitive ? 'text-primary' : 'text-muted-foreground'}`}
          title={insensitive ? 'Case-insensitive (click for case-sensitive)' : 'Case-sensitive (click to ignore case)'}
          onClick={() => patch({ regexOptions: insensitive ? '' : 'i' })}
        >
          Aa
        </Button>
      </div>
    );
  }
  if (fieldType === 'boolean' && (n.op === 'eq' || n.op === 'ne')) {
    return (
      <FieldSelect value={n.value === 'false' ? 'false' : 'true'} onChange={(v) => patch({ value: v })} options={[{ value: 'true', label: 'true' }, { value: 'false', label: 'false' }]} />
    );
  }
  return (
    <Input
      type={n.op === 'size' || fieldType === 'number' ? 'number' : 'text'}
      className="h-8 min-w-0 text-sm"
      value={n.value}
      placeholder={fieldType === 'number' ? '0' : 'Value'}
      onChange={(e) => patch({ value: e.target.value })}
    />
  );
}

function Connector({ label, onToggle, title }) {
  return (
    <div className="flex items-center gap-2 py-0.5 pl-1">
      <button
        type="button"
        onClick={onToggle}
        title={title || 'Click to switch AND / OR'}
        className="rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-muted-foreground transition-colors hover:border-primary hover:text-primary"
      >
        {label}
      </button>
      <div className="h-px flex-1 bg-border/40" />
    </div>
  );
}

function ExprRow({ n, schema, onPatch, onRemove }) {
  return (
    <div className="rounded-lg border bg-muted/25 p-2.5">
      <div className="mb-2 flex items-center gap-2">
        <Badge variant="outline" className="font-mono text-[10px]">$expr</Badge>
        <span className="text-xs font-medium text-muted-foreground">Compare values in the same record</span>
        <Button variant="ghost" size="icon-xs" className="ml-auto text-muted-foreground hover:text-destructive" title="Remove comparison" onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 @md:grid-cols-[1.15fr_1fr_0.85fr_1.15fr]">
        <FieldSelect value={n.leftField} onChange={(v) => onPatch({ leftField: v })} options={fieldOptions(schema)} placeholder="Left field" />
        <FieldSelect value={n.op} onChange={(v) => onPatch({ op: v })} options={EXPR_OPS.map(([value, label]) => ({ value, label }))} />
        <FieldSelect value={n.rightMode || 'value'} onChange={(v) => onPatch({ rightMode: v })} options={[{ value: 'field', label: 'Field' }, { value: 'value', label: 'Value' }]} />
        {n.rightMode === 'field'
          ? <FieldSelect value={n.rightField} onChange={(v) => onPatch({ rightField: v })} options={fieldOptions(schema)} placeholder="Right field" />
          : <Input className="h-8 min-w-0 text-sm" value={n.rightValue} onChange={(e) => onPatch({ rightValue: e.target.value })} placeholder="100" />}
      </div>
    </div>
  );
}

function SubConditionList({ n, schema, docs, onChange }) {
  const subSchema = subSchemaFor(schema, n.field);
  const children = (n.children || []).filter((c) => c.type === 'condition');
  const patchChild = (id, p) => onChange({ children: n.children.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const removeChild = (id) => onChange({ children: (n.children || []).filter((c) => c.id !== id) });

  return (
    <div className="mt-1.5 mb-1 ml-3 flex flex-col gap-1.5 rounded-r-lg border-l-2 border-primary/30 bg-primary/[0.03] py-2 pr-2 pl-2.5">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>One array item must satisfy <strong className="font-medium text-foreground">all</strong> rules:</span>
      </div>
      {children.map((c, i) => {
        const type = subSchema.find((f) => f.path === c.field)?.type;
        return (
          <div key={c.id} className="flex flex-col gap-1">
            {i > 0 && <div className="pl-1 font-mono text-[9px] font-semibold text-muted-foreground/70">AND</div>}
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)_28px] items-center gap-1.5">
              <FieldSelect value={c.field} onChange={(v) => patchChild(c.id, { field: v })} options={fieldOptions(subSchema, c.field)} />
              <FieldSelect value={c.op} onChange={(v) => patchChild(c.id, { op: v })} options={SUB_FIELD_OPS} />
              <Operand n={c} fieldType={type} patch={(p) => patchChild(c.id, p)} />
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove rule" onClick={() => removeChild(c.id)}>
                <Trash2 />
              </Button>
            </div>
          </div>
        );
      })}
      {subSchema.length === 0 && <p className="text-xs text-muted-foreground">No sub-fields found in this array. Add objects to its items first.</p>}
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="w-fit text-muted-foreground hover:text-foreground"
        onClick={() => onChange({ children: [...(n.children || []), makeSubCondition(subSchema, docs, n.field)] })}
      >
        <Plus /> Item rule
      </Button>
    </div>
  );
}

export default function ConditionTree({ conditions, logic, onLogicChange, schema, docs = [], setConditions }) {
  const patchNode = (id, p) => setConditions(updateNode(conditions, id, p));
  const removeNodeById = (id) => setConditions(removeNode(conditions, id));
  const addChild = (parentId, node) => setConditions(appendChild(conditions, parentId, node));

  const rootConnectorLabel = logic === '$or' ? 'OR' : logic === '$nor' ? 'NOR' : 'AND';
  const nextRootLogic = logic === '$or' ? '$nor' : logic === '$nor' ? 'plain' : '$or';

  const renderChildren = (nodes, parentId, groupOp) => (
    <div className="flex flex-col gap-1.5">
      {nodes.map((n, i) => (
        <div key={n.id}>
          {i > 0 && (
            groupOp == null ? (
              <Connector label={rootConnectorLabel} onToggle={() => onLogicChange(nextRootLogic)} />
            ) : (
              <Connector
                label={groupOp === '$or' ? 'OR' : groupOp === '$nor' ? 'NOR' : groupOp === '$not' ? 'NOT' : 'AND'}
                onToggle={() => patchNode(parentId, { op: groupOp === '$or' ? '$and' : '$or' })}
              />
            )
          )}
          {renderNode(n)}
        </div>
      ))}
    </div>
  );

  const renderNode = (n) => {
    if (n.type === 'group') {
      const children = n.children || [];
      return (
        <div className="rounded-lg border border-border/80 border-l-2 border-l-primary/50 bg-muted/20 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Group className="size-3.5 text-muted-foreground" />
            <FieldSelect className="w-40" value={n.op} onChange={(v) => patchNode(n.id, { op: v })} options={GROUP_OPS} />
            <span className="hidden text-xs text-muted-foreground @sm:inline">{children.length} rule{children.length === 1 ? '' : 's'}</span>
            <Button variant="ghost" size="icon-xs" className="ml-auto text-muted-foreground hover:text-destructive" title="Delete group" onClick={() => removeNodeById(n.id)}>
              <Trash2 />
            </Button>
          </div>
          <div className="mt-2 ml-0.5 border-l border-border/50 pl-2.5">
            {children.length === 0 && <p className="py-1 text-xs text-muted-foreground">Empty group — add a condition.</p>}
            {renderChildren(children, n.id, n.op)}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button type="button" variant="outline" size="xs" className="bg-background" onClick={() => addChild(n.id, newCondition(schema, docs))}>
                <Plus /> Condition
              </Button>
              <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => addChild(n.id, newGroup(schema, docs))}>
                <Plus /> Group
              </Button>
            </div>
          </div>
        </div>
      );
    }

    if (n.type === 'expr') {
      return <ExprRow n={n} schema={schema} onPatch={(p) => patchNode(n.id, p)} onRemove={() => removeNodeById(n.id)} />;
    }

    const fieldType = schema.find((f) => f.path === n.field)?.type;
    const handleField = (field) => {
      const nextType = schema.find((f) => f.path === field)?.type;
      if (n.op === 'exists' || n.op === 'type' || n.op === 'mod') { patchNode(n.id, { field }); return; }
      if (n.op === 'elemMatch' && nextType === 'array') {
        patchNode(n.id, { field, children: [makeSubCondition(subSchemaFor(schema, field), docs, field)] });
        return;
      }
      let op = n.op === 'elemMatch' ? 'eq' : n.op;
      if (op === 'size' && nextType !== 'array') op = nextType === 'number' ? 'gte' : 'eq';
      if (op === 'regex' && nextType !== 'string') op = nextType === 'number' ? 'gte' : 'eq';
      if (nextType === 'array' && (op === 'eq' || op === 'ne')) op = 'size';
      const value = nextType === 'boolean' ? 'true'
        : nextType === 'array' ? '1'
        : docSample(docs, field) || (nextType === 'number' ? '0' : '');
      patchNode(n.id, { field, op, value });
    };
    const handleOp = (op) => {
      if (op === 'elemMatch') {
        const field = fieldType === 'array' ? n.field : schema.find((f) => f.type === 'array')?.path || n.field;
        patchNode(n.id, { op, field, children: (n.children?.length && n.field === field) ? n.children : [makeSubCondition(subSchemaFor(schema, field), docs, field)] });
        return;
      }
      const p = { op };
      if (op === 'exists') p.value = 'true';
      if (op === 'type') p.value = fieldType || 'string';
      if (op === 'size' && !/^\d+$/.test(String(n.value))) p.value = '1';
      if ((op === 'eq' || op === 'ne') && fieldType === 'boolean') p.value = 'true';
      patchNode(n.id, p);
    };

    return (
      <div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)_28px] items-center gap-1.5 rounded-md border bg-card p-1.5 shadow-2xs">
          <FieldSelect value={n.field} onChange={handleField} options={fieldOptions(schema, n.field)} placeholder="Field" />
          <FieldSelect value={n.op} onChange={handleOp} options={FIELD_OPS} />
          <Operand n={n} fieldType={fieldType} patch={(p) => patchNode(n.id, p)} />
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove condition" onClick={() => removeNodeById(n.id)}>
            <Trash2 />
          </Button>
        </div>
        {n.op === 'elemMatch' && (
          <SubConditionList n={n} schema={schema} docs={docs} onChange={(p) => patchNode(n.id, p)} />
        )}
      </div>
    );
  };

  return (
    <div className="@container">
      {conditions.length === 0 && <p className="rounded-lg border border-dashed px-3 py-3 text-center text-xs text-muted-foreground">All records match — no filters applied.</p>}
      {renderChildren(conditions, null, null)}
    </div>
  );
}
