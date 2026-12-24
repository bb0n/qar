import { useState } from 'react';
import { Columns3, Calculator, BarChart3, Layers, Plus, Trash2, ChevronDown } from 'lucide-react';
import { ACCS, CALCS } from '../lib/constants.js';
import { firstNumberField, firstStringField } from '../lib/schema.js';
import FieldSelect, { fieldOptions } from './FieldSelect.jsx';
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';

const NUMERIC_ACCS = new Set(['sum', 'avg']);
const ACC_LABELS = Object.fromEntries(ACCS.map(([v, l]) => [v, l]));
const CALC_OPTS = CALCS.map(([value, label]) => ({ value, label }));

const cleanAlias = (field) => String(field || '').replaceAll('.', '_');

export function defaultGroupFields(schema) {
  const status = schema.find((f) => f.path === 'status');
  const field = status?.path || firstStringField(schema);
  return field ? [{ field, as: cleanAlias(field) }] : [];
}

export function defaultAccumulators(schema) {
  const accs = [{ op: 'count', field: '', as: 'count' }];
  const num = schema.find((f) => f.type === 'number' && f.path !== '_id');
  if (num) accs.push({ op: 'sum', field: num.path, as: num.path === 'amount' ? 'total' : `sum_${cleanAlias(num.path)}` });
  return accs;
}

export function DistinctCard({ s, set, schema }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Layers className="size-4 text-primary" /> Field to list</CardTitle>
        <CardAction>
          <Badge variant="secondary">{s.distinctField || 'pick a field'}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <FieldSelect value={s.distinctField} onChange={(v) => set({ distinctField: v })} options={fieldOptions(schema)} placeholder="Choose a field" />
        <p className="text-xs text-muted-foreground">Returns one value per unique entry, without duplicates. Works together with the filter above.</p>
      </CardContent>
    </Card>
  );
}

export function GroupCard({ s, set, schema }) {
  const patchGroup = (i, patch) => set({ groupFields: s.groupFields.map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  const patchAcc = (i, patch) => set({ accumulators: s.accumulators.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const allFieldOpts = fieldOptions(schema);
  const numFieldOpts = fieldOptions(schema.filter((f) => f.type === 'number'));

  const addAcc = () => {
    const num = schema.find((f) => f.type === 'number' && f.path !== '_id');
    const op = num ? 'sum' : 'count';
    const base = op === 'count' ? 'count' : `sum_${cleanAlias(num.path)}`;
    let as = base, n = 2;
    const used = s.accumulators.map((a) => a.as);
    while (used.includes(as)) as = `${base}_${n++}`;
    set({ accumulators: [...s.accumulators, { op, field: num?.path || '', as }] });
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><BarChart3 className="size-4 text-primary" /> Summarize records</CardTitle>
        <CardAction><Badge variant="secondary">{s.groupFields.length} group · {s.accumulators.length} calc</Badge></CardAction>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-foreground">Group by <span className="font-normal text-muted-foreground">— one row per unique combination</span></p>
          {s.groupFields.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_28px] gap-2 px-0.5 text-[11px] text-muted-foreground">
              <span>Field</span><span>Column name</span><span />
            </div>
          )}
          {s.groupFields.map((g, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_28px] items-center gap-2">
              <FieldSelect value={g.field} onChange={(v) => patchGroup(i, { field: v, ...(!g.as || g.as === cleanAlias(g.field) ? { as: cleanAlias(v) } : {}) })} options={fieldOptions(schema, g.field)} />
              <Input className="h-8 min-w-0 text-sm" value={g.as || ''} placeholder={cleanAlias(g.field)} onChange={(e) => patchGroup(i, { as: e.target.value })} />
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove group field" onClick={() => set({ groupFields: s.groupFields.filter((_, j) => j !== i) })}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button variant="outline" size="xs" className="w-fit" onClick={() => set({ groupFields: [...s.groupFields, { field: '', as: '' }] })}>
            <Plus /> Group field
          </Button>
        </div>

        <div className="flex flex-col gap-2 border-t pt-3">
          <p className="text-xs font-medium text-foreground">Calculations <span className="font-normal text-muted-foreground">— metrics for each group</span></p>
          {s.accumulators.length > 0 && (
            <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1fr)_28px] gap-1.5 px-0.5 text-[11px] text-muted-foreground">
              <span>Operation</span><span>Field</span><span>Column name</span><span />
            </div>
          )}
          {s.accumulators.map((a, i) => {
            const fieldOpts = fieldOptions(NUMERIC_ACCS.has(a.op) ? schema.filter((f) => f.type === 'number') : schema, a.field);
            return (
              <div key={i} className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1fr)_28px] items-center gap-1.5">
                <FieldSelect
                  value={a.op}
                  onChange={(v) => {
                    const p = { op: v };
                    if (v === 'count') p.field = '';
                    else if (!a.field || (NUMERIC_ACCS.has(v) && schema.find((f) => f.path === a.field)?.type !== 'number')) p.field = numFieldOpts[0]?.value || allFieldOpts[0]?.value || '';
                    const autoNamed = !a.as || a.as === a.op || Object.values(ACC_LABELS).includes(a.as) || new RegExp(`^(${ACCS.map(([k]) => k).join('|')})_[a-z0-9_]+$`).test(a.as);
                    if (autoNamed) p.as = v === 'count' ? 'count' : `${v}_${cleanAlias(p.field || a.field)}`;
                    patchAcc(i, p);
                  }}
                  options={ACCS.map(([value, label]) => ({ value, label }))}
                />
                {a.op === 'count'
                  ? <div className="flex h-8 items-center rounded-md border border-dashed px-2 text-xs text-muted-foreground">All rows</div>
                  : <FieldSelect value={a.field} onChange={(v) => patchAcc(i, { field: v })} options={fieldOpts} placeholder="Field" />}
                <Input className="h-8 min-w-0 text-sm" value={a.as} placeholder="name" onChange={(e) => patchAcc(i, { as: e.target.value })} />
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove calculation" onClick={() => set({ accumulators: s.accumulators.filter((_, j) => j !== i) })}>
                  <Trash2 />
                </Button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="xs" onClick={addAcc}><Plus /> Calculation</Button>
            {s.groupFields.length === 0 && <span className="text-xs text-amber-600 dark:text-amber-400">Add at least one group field.</span>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function ColumnsCard({ s, set, schema }) {
  const tops = schema.filter((f) => !f.path.includes('.'));
  const nested = schema.filter((f) => f.path.includes('.'));

  const isHidden = (p) => {
    const parts = p.split('.');
    return parts.some((_, i) => s.hiddenColumns.includes(parts.slice(0, i + 1).join('.')));
  };

  const stateFor = (p) => {
    const descs = schema.filter((f) => f.path.startsWith(`${p}.`));
    if (!descs.length) return { checked: !isHidden(p), indeterminate: false };
    const hiddenCount = descs.filter((f) => isHidden(f.path)).length;
    if (hiddenCount === 0) return { checked: true, indeterminate: false };
    if (hiddenCount === descs.length) return { checked: false, indeterminate: false };
    return { checked: false, indeterminate: true };
  };

  const toggle = (p) => {
    if (stateFor(p).checked) {
      const rest = s.hiddenColumns.filter((h) => h !== p && !h.startsWith(`${p}.`));
      set({ hiddenColumns: [...rest, p] });
      return;
    }
    // show `p`: also release any explicitly hidden ancestor, hiding its other direct children
    const hiddenAncestors = schema
      .map((f) => f.path)
      .filter((a) => p.startsWith(`${a}.`) && s.hiddenColumns.includes(a));
    const next = s.hiddenColumns.filter(
      (h) => h !== p && !h.startsWith(`${p}.`) && !hiddenAncestors.some((a) => h === a || h.startsWith(`${a}.`)),
    );
    for (const a of hiddenAncestors) {
      const directChildren = schema
        .map((f) => f.path)
        .filter((c) => c.startsWith(`${a}.`) && !c.slice(a.length + 1).includes('.'));
      for (const c of directChildren) {
        if (p !== c && !p.startsWith(`${c}.`)) next.push(c);
      }
    }
    set({ hiddenColumns: [...new Set(next)] });
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Columns3 className="size-4 text-primary" /> Columns</CardTitle>
        <CardAction className="flex items-center gap-1">
          <span className="mr-1 text-xs text-muted-foreground">{tops.filter((t) => !s.hiddenColumns.includes(t.path)).length}/{tops.length} shown</span>
          <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => set({ hiddenColumns: [] })}>All</Button>
          <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => set({ hiddenColumns: tops.map((t) => t.path) })}>None</Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 @sm:grid-cols-3">
          {tops.map((t) => (
            <label key={t.path} className="flex cursor-pointer items-center gap-2 text-xs font-medium select-none">
              <Checkbox checked={stateFor(t.path).checked} indeterminate={stateFor(t.path).indeterminate} onCheckedChange={() => toggle(t.path)} />
              <span className="truncate font-mono" title={t.path}>{t.path}</span>
            </label>
          ))}
        </div>
        {nested.length > 0 && (
          <Collapsible className="pt-1">
            <CollapsibleTrigger className="group flex w-full items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <ChevronDown className="size-3.5 transition-transform group-data-[panel-open]:rotate-180" />
              Fine-tune nested fields
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-md bg-muted/40 p-2">
                {nested.map((f) => (
                  <label key={f.path} className="flex cursor-pointer items-center gap-2 text-[11px] select-none">
                    <Checkbox checked={stateFor(f.path).checked} indeterminate={stateFor(f.path).indeterminate} onCheckedChange={() => toggle(f.path)} />
                    <span className="truncate font-mono" title={f.path}>{f.path}</span>
                  </label>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  );
}

export function ComputedCard({ s, set, schema }) {
  const [open, setOpen] = useState(() => s.computed.length > 0);
  const numField = firstNumberField(schema);

  const patch = (i, p) => set({ computed: s.computed.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const add = () => {
    const left = (schema.find((f) => f.type === 'string' && f.path !== '_id') || {}).path || numField;
    const base = left.split('.').pop(), used = s.computed.map((c) => c.as);
    let as = base, n = 2;
    while (used.includes(as)) as = `${base}${n++}`;
    set({ computed: [...s.computed, { as, fn: 'pickField', leftMode: 'field', left }] });
    setOpen(true);
  };

  const defaultValueFor = (fn) => (fn === 'concat' ? ' ' : fn === 'ifNull' ? '—' : '2');
  const defaultFieldFor = (side, fn) => {
    if (fn === 'concat' || fn === 'toUpper' || fn === 'toLower') {
      return (side === 'left' && schema.find((f) => f.type === 'string')?.path) || firstNumberField(schema);
    }
    return numField;
  };

  const changeMode = (c, i, side, v) => {
    if (v === (c[side + 'Mode'] || 'field')) return;
    const p = { [side + 'Mode']: v };
    if (v === 'value') p[side] = defaultValueFor(c.fn);
    else p[side] = defaultFieldFor(side, c.fn);
    patch(i, p);
  };

  const changeFn = (i, fn) => {
    const p = { fn };
    if (fn === 'pickField') {
      const def = (schema.find((f) => f.type === 'string' && f.path !== '_id') || {}).path || firstStringField(schema);
      p.leftMode = 'field';
      p.left = def;
      if (/^calc\d*$/.test(s.computed[i].as)) p.as = def.split('.').pop();
    } else if (fn === 'concat' || fn === 'ifNull') {
      p.rightMode = 'value';
      p.right = defaultValueFor(fn);
    } else if (fn === 'multiply' || fn === 'divide') {
      const c = s.computed[i];
      if (c.rightMode === 'value' && !(Number.isFinite(Number(c.right)) && c.right.trim() !== '')) p.right = '2';
    }
    patch(i, p);
  };

  const operand = (c, i, side, label) => {
    const mode = c[side + 'Mode'] || 'field';
    return (
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-11 shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
        <FieldSelect className="w-20 shrink-0" value={mode} onChange={(v) => changeMode(c, i, side, v)} options={[{ value: 'field', label: 'Field' }, { value: 'value', label: 'Value' }]} />
        {mode === 'field'
          ? <FieldSelect className="flex-1" value={c[side]} onChange={(v) => patch(i, { [side]: v })} options={fieldOptions(schema, c[side])} />
          : <Input className="h-8 min-w-0 flex-1 text-sm" value={c[side]} placeholder="value" onChange={(e) => patch(i, { [side]: e.target.value })} />}
      </div>
    );
  };

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Card size="sm">
        <CardHeader className="has-data-[slot=card-action]:grid-cols-[1fr_auto]">
          <CardTitle className="flex items-center gap-2">
            <Calculator className="size-4 text-primary" /> Computed columns
            {s.computed.length > 0 && <Badge variant="secondary">{s.computed.length}</Badge>}
          </CardTitle>
          <CardAction>
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={add}><Plus /> Add</Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between text-left text-xs text-muted-foreground hover:text-foreground">
            <span>Calculate values or pick &amp; rename fields (nested paths too)</span>
            <ChevronDown className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
          <CollapsibleContent>
            <div className="flex flex-col gap-2.5">
              {s.computed.map((c, i) => {
                const single = c.fn === 'toUpper' || c.fn === 'toLower';
                const pick = c.fn === 'pickField';
                return (
                  <div key={i} className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_28px] items-center gap-1.5">
                      <Input className="h-8 min-w-0 text-sm" value={c.as} placeholder="Column name" onChange={(e) => patch(i, { as: e.target.value })} title="New column name" />
                      <FieldSelect
                        value={c.fn}
                        onChange={(v) => changeFn(i, v)}
                        options={CALC_OPTS}
                      />
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove computed column" onClick={() => set({ computed: s.computed.filter((_, j) => j !== i) })}>
                        <Trash2 />
                      </Button>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {pick ? (
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="w-11 shrink-0 text-xs font-medium text-muted-foreground">Source</span>
                          <FieldSelect className="flex-1" value={c.left} onChange={(v) => patch(i, { left: v, ...(/^calc\d*$/.test(c.as) || c.as === c.left.split('.').pop() ? { as: v.split('.').pop() } : {}) })} options={fieldOptions(schema, c.left)} />
                        </div>
                      ) : (
                        <>
                          {operand(c, i, 'left', single ? 'Input' : 'Left')}
                          {!single && operand(c, i, 'right', 'Right')}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CollapsibleContent>
        </CardContent>
      </Card>
    </Collapsible>
  );
}
