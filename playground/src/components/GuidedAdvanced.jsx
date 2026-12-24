import { useState } from 'react';
import { ArrowUpDown, GitMerge, Plus, Trash2, ChevronDown } from 'lucide-react';
import { schemaFor, safeArray } from '../lib/schema.js';
import FieldSelect, { fieldOptions } from './FieldSelect.jsx';
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';

const withCurrent = (opts, current) => (current && !opts.some((o) => o.value === current) ? [{ value: current, label: current }, ...opts] : opts);

export function SortCard({ s, set, schema }) {
  const groupCols = [...new Set([
    ...s.groupFields.map((g) => g.as || g.field),
    ...s.accumulators.map((a) => a.as),
  ].filter(Boolean))];

  const extraCols = s.goal === 'grouped' ? [] : [
    ...s.computed.map((c) => c.as).filter(Boolean),
    ...s.joins.map((j) => j.as || j.from).filter(Boolean),
  ];
  const baseOpts = s.goal === 'grouped'
    ? groupCols.map((value) => ({ value, label: value }))
    : fieldOptions(schema);
  const sortOpts = [...extraCols.filter((c) => !baseOpts.some((o) => o.value === c)).map((value) => ({ value, label: value })), ...baseOpts];

  const patchSort = (i, p) => set({ sort: s.sort.map((o, j) => (j === i ? { ...o, ...p } : o)) });
  const addSort = () => {
    const unused = sortOpts.find((o) => !s.sort.some((x) => x.field === o.value)) || sortOpts[0];
    if (unused) set({ sort: [...s.sort, { field: unused.value, dir: '1' }] });
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ArrowUpDown className="size-4 text-primary" /> Sort &amp; limit</CardTitle>
        <CardAction><Button variant="outline" size="xs" onClick={addSort}><Plus /> Sort key</Button></CardAction>
      </CardHeader>
      <CardContent>
        {s.sort.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_28px] gap-2 px-0.5 text-[11px] text-muted-foreground">
              <span>Field</span><span>Order</span><span />
            </div>
            {s.sort.map((o, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_28px] items-center gap-2">
                <FieldSelect value={o.field} onChange={(v) => patchSort(i, { field: v })} options={withCurrent(sortOpts, o.field)} placeholder="Field" />
                <FieldSelect value={o.dir} onChange={(v) => patchSort(i, { dir: v })} options={[{ value: '1', label: 'Ascending ↑' }, { value: '-1', label: 'Descending ↓' }]} />
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove sort key" onClick={() => set({ sort: s.sort.filter((_, j) => j !== i) })}>
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 border-t pt-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="guided-skip" className="text-xs font-medium">Skip records <span className="font-normal text-muted-foreground">(offset)</span></Label>
            <Input id="guided-skip" type="number" min="0" className="h-8 text-sm" placeholder="0" value={s.skip} onChange={(e) => set({ skip: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="guided-limit" className="text-xs font-medium">Max records <span className="font-normal text-muted-foreground">(limit)</span></Label>
            <Input id="guided-limit" type="number" min="0" className="h-8 text-sm" placeholder="All" value={s.limit} onChange={(e) => set({ limit: e.target.value })} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

const guessJoinFields = (schema, otherSchema) => {
  const otherPaths = new Set(otherSchema.map((f) => f.path));
  const shared = schema.find((f) => f.path !== '_id' && !f.path.includes('.') && otherPaths.has(f.path));
  const local = shared?.path || schema.find((f) => f.path !== '_id')?.path || schema[0]?.path || '';
  const foreign = shared?.path || otherSchema[0]?.path || '';
  return { localField: local, foreignField: foreign };
};

export function DataStepsCard({ s, set, schema, collections, primaryName }) {
  const [open, setOpen] = useState(() => s.unwinds.length > 0 || s.joins.length > 0);
  const count = s.unwinds.length + s.joins.length;
  const arrayOpts = fieldOptions(schema.filter((f) => f.type === 'array'));
  const otherCollections = collections.filter((c) => c.name !== primaryName);

  const patchUnwind = (i, p) => set({ unwinds: s.unwinds.map((u, j) => (j === i ? { ...u, ...p } : u)) });
  const patchJoin = (i, p) => set({ joins: s.joins.map((j, idx) => (idx === i ? { ...j, ...p } : j)) });

  const addUnwind = () => {
    const unused = arrayOpts.find((o) => !s.unwinds.some((u) => u.path === o.value)) || arrayOpts[0];
    set({ unwinds: [...s.unwinds, { path: unused?.value || '', preserve: false }] });
    setOpen(true);
  };

  const addJoin = () => {
    const target = otherCollections.find((c) => !s.joins.some((j) => j.from === c.name)) || otherCollections[0];
    if (!target) return;
    const otherSchema = schemaFor(safeArray(target.text) || []);
    const fields = guessJoinFields(schema, otherSchema);
    set({ joins: [...s.joins, { from: target.name, ...fields, as: target.name }] });
    setOpen(true);
  };

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GitMerge className="size-4 text-primary" /> Unpack &amp; join
            {count > 0 && <Badge variant="secondary">{count}</Badge>}
          </CardTitle>
          <CardAction>
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setOpen(!open)}>
              {open ? 'Hide' : 'Show'}
              <ChevronDown className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">Optional: explode array items into rows ($unwind), or attach related records from another collection ($lookup).</p>
          <CollapsibleContent>
            <div className="flex flex-col gap-5 pt-1">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">Unpack an array into rows</span>
                  <Button variant="outline" size="xs" onClick={addUnwind}><Plus /> Unpack</Button>
                </div>
                {s.unwinds.map((u, i) => (
                  <div key={i} className="flex items-center gap-2 rounded-md border bg-muted/20 p-1.5">
                    <FieldSelect className="flex-1" value={u.path} onChange={(v) => patchUnwind(i, { path: v })} options={withCurrent(arrayOpts, u.path)} placeholder="Array field" />
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 pr-1 text-xs text-muted-foreground select-none">
                      <Checkbox checked={!!u.preserve} onCheckedChange={(c) => patchUnwind(i, { preserve: c })} />
                      keep empty
                    </label>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove unpack" onClick={() => set({ unwinds: s.unwinds.filter((_, j) => j !== i) })}>
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-2 border-t pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">Attach another collection</span>
                  <Button variant="outline" size="xs" onClick={addJoin} disabled={!otherCollections.length}><Plus /> Join</Button>
                </div>
                {!otherCollections.length && <p className="text-xs text-muted-foreground">Add another collection on the left to join it here.</p>}
                {s.joins.map((j, i) => {
                  const other = collections.find((c) => c.name === j.from);
                  const otherSchema = other ? schemaFor(safeArray(other.text) || []) : [];
                  return (
                    <div key={i} className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-2.5">
                      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_28px] items-end gap-2">
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] text-muted-foreground">Collection</span>
                          <FieldSelect
                            value={j.from}
                            onChange={(v) => {
                              const target = collections.find((c) => c.name === v);
                              const guessed = guessJoinFields(schema, target ? schemaFor(safeArray(target.text) || []) : []);
                              patchJoin(i, { from: v, as: !j.as || j.as === j.from ? v : j.as, ...(!j.localField ? { localField: guessed.localField } : {}), ...(!j.foreignField ? { foreignField: guessed.foreignField } : {}) });
                            }}
                            options={collections.map((c) => ({ value: c.name, label: c.name }))}
                            placeholder="Collection"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] text-muted-foreground">Saved as field</span>
                          <Input className="h-8 min-w-0 text-sm" value={j.as || ''} placeholder={j.from} onChange={(e) => patchJoin(i, { as: e.target.value })} />
                        </div>
                        <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove join" onClick={() => set({ joins: s.joins.filter((_, k) => k !== i) })}>
                          <Trash2 />
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-1">
                          <span className="truncate text-[11px] text-muted-foreground" title={`Field in ${primaryName}`}>Field in {primaryName}</span>
                          <FieldSelect value={j.localField} onChange={(v) => patchJoin(i, { localField: v })} options={fieldOptions(schema, j.localField)} placeholder="Local field" />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className="truncate text-[11px] text-muted-foreground" title={`Field in ${j.from}`}>Field in {j.from || 'collection'}</span>
                          <FieldSelect value={j.foreignField} onChange={(v) => patchJoin(i, { foreignField: v })} options={fieldOptions(otherSchema, j.foreignField)} placeholder="Matching field" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </CollapsibleContent>
        </CardContent>
      </Card>
    </Collapsible>
  );
}
