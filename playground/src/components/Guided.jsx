import {
  Rows3, Hash, BarChart3, Layers, FileCheck, CheckCircle2, Database, Filter,
  Plus, Code2, Group as GroupIcon,
} from 'lucide-react';
import { newCondition, newGroup, newExpr } from '../lib/schema.js';
import { buildQuery, jsValue } from '../lib/codegen.js';
import { CodeView } from './CodeEditor.jsx';
import ConditionTree from './ConditionTree.jsx';
import FieldSelect from './FieldSelect.jsx';
import { DistinctCard, GroupCard, ColumnsCard, ComputedCard, defaultGroupFields, defaultAccumulators } from './GuidedShape.jsx';
import { SortCard, DataStepsCard } from './GuidedAdvanced.jsx';
import GuidedExamples from './GuidedExamples.jsx';
import { Card, CardHeader, CardTitle, CardAction, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const GOALS = [
  { value: 'records', label: 'List records', icon: Rows3 },
  { value: 'count', label: 'Count', icon: Hash },
  { value: 'grouped', label: 'Summarize', icon: BarChart3 },
  { value: 'distinct', label: 'Distinct values', icon: Layers },
  { value: 'first', label: 'First match', icon: FileCheck },
  { value: 'exists', label: 'Exists?', icon: CheckCircle2 },
];

const LOGIC_OPTS = [
  { value: 'plain', label: 'All match (AND)' },
  { value: '$or', label: 'Any matches (OR)' },
  { value: '$nor', label: 'None match (NOR)' },
];

function countLeaves(nodes) {
  return nodes.reduce((sum, n) => sum + (n.type === 'group' ? countLeaves(n.children || []) : 1), 0);
}

function describeGoal(s, primaryName, leafCount) {
  const src = <code className="font-mono font-medium text-foreground">{primaryName}</code>;
  switch (s.goal) {
    case 'count':
      return <>Counts how many records in {src} match your filter and returns a single number.</>;
    case 'grouped': {
      const names = s.groupFields.map((g) => g.as || g.field).filter(Boolean);
      return names.length
        ? <>Groups matching {src} by <code className="font-mono text-foreground">{names.join(', ')}</code> into summary rows with your calculations.</>
        : <>Groups matching {src} into summary rows. Choose at least one field to group by below.</>;
    }
    case 'distinct':
      return <>Returns a list of unique values of <code className="font-mono text-foreground">{s.distinctField || '…'}</code> across matching records in {src}.</>;
    case 'first':
      return <>Returns just the first matching record from {src} (or <code className="font-mono">null</code>). To get the top record by a ranking, use List records with a limit of 1.</>;
    case 'exists':
      return <>Returns <code className="font-mono">true</code> if at least one record in {src} matches your filter, otherwise <code className="font-mono">false</code>.</>;
    default:
      return <>Returns matching records from {src} as an array{leafCount > 0 ? ` with ${leafCount} filter rule${leafCount === 1 ? '' : 's'}` : ' (all records match)'}, shaped by your columns and sort settings.</>;
  }
}

export default function Guided({ s, set, schema, collections, primaryData, onOpenInPro }) {
  const primary = collections.find((c) => c.id === s.primaryId) || collections[0];
  const primaryName = primary?.name || 'collection';
  const isPipelineGoal = s.goal === 'records' || s.goal === 'grouped';
  const leafCount = countLeaves(s.conditions);

  let filterPreview = '{}';
  try { filterPreview = jsValue(buildQuery(s.conditions, s.logic, schema)); } catch { /* shown in result panel */ }

  const changeGoal = (goal) => {
    const patch = { goal };
    if (goal === 'grouped') {
      if (!s.groupFields.length) patch.groupFields = defaultGroupFields(schema);
      if (!s.accumulators.length) patch.accumulators = defaultAccumulators(schema);
      const groupFields = patch.groupFields || s.groupFields;
      const accumulators = patch.accumulators || s.accumulators;
      const validSortCols = new Set([...groupFields.map((g) => g.as || g.field), ...accumulators.map((a) => a.as)]);
      if (!s.sort.length || !s.sort.every((x) => validSortCols.has(x.field))) {
        const metric = accumulators.find((a) => a.as)?.as || groupFields[0]?.as || groupFields[0]?.field;
        patch.sort = metric ? [{ field: metric, dir: '-1' }] : [];
      }
    }
    if (goal === 'distinct' && !s.distinctField) {
      patch.distinctField = schema.find((f) => f.type === 'string' && f.path !== '_id')?.path || schema[0]?.path || '';
    }
    set(patch);
  };

  return (
    <div className="@container flex flex-col gap-4">
      <Card size="sm">
        <CardHeader>
          <CardTitle className="text-sm font-semibold">What do you want to build?</CardTitle>
          <CardAction>
            <Button variant="outline" size="xs" onClick={onOpenInPro} title="Generate runnable query code and open it in the Query editor">
              <Code2 /> Open in code editor
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            <Database className="size-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Query collection</span>
            <FieldSelect
              className="w-36 font-mono"
              value={primaryName}
              onChange={(name) => {
                const c = collections.find((x) => x.name === name);
                if (c) set({ primaryId: c.id });
              }}
              options={collections.map((c) => ({ value: c.name, label: c.name }))}
            />
            <Badge variant="outline" className="font-normal">{primaryData.length} docs</Badge>
          </div>

          <div className="grid grid-cols-2 gap-1.5 @sm:grid-cols-3">
            {GOALS.map(({ value, label, icon: Icon }) => {
              const active = s.goal === value;
              return (
                <Button
                  key={value}
                  type="button"
                  variant="outline"
                  aria-pressed={active}
                  onClick={() => changeGoal(value)}
                  className={`h-auto justify-start gap-2 px-2.5 py-2 text-xs font-medium ${active ? 'border-primary bg-primary/10 text-foreground hover:bg-primary/15' : 'text-muted-foreground'}`}
                >
                  <Icon className={`size-3.5 shrink-0 ${active ? 'text-primary' : ''}`} />
                  <span className="truncate">{label}</span>
                </Button>
              );
            })}
          </div>

          <p className="rounded-md bg-muted/50 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">{describeGoal(s, primaryName, leafCount)}</p>

          <GuidedExamples s={s} set={set} schema={schema} primaryData={primaryData} collections={collections} />
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Filter className="size-4 text-primary" /> Filter records
            {leafCount > 0 && <Badge variant="secondary">{leafCount}</Badge>}
          </CardTitle>
          <CardAction>
            <FieldSelect
              className="w-36 text-xs"
              value={s.logic === '$and' ? 'plain' : s.logic}
              onChange={(logic) => set({ logic })}
              options={LOGIC_OPTS}
            />
          </CardAction>
        </CardHeader>
        <CardContent>
          <ConditionTree
            conditions={s.conditions}
            logic={s.logic}
            onLogicChange={(logic) => set({ logic })}
            schema={schema}
            docs={primaryData}
            setConditions={(conditions) => set({ conditions })}
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => set({ conditions: [...s.conditions, newCondition(schema, primaryData)] })}>
              <Plus /> Condition
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => set({ conditions: [...s.conditions, newGroup(schema, primaryData)] })}>
              <GroupIcon /> Group
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => set({ conditions: [...s.conditions, newExpr(schema)] })}>
              <Plus /> Compare fields
            </Button>
          </div>

          <div className="overflow-hidden rounded-md border bg-muted/30">
            <div className="border-b bg-muted/40 px-2.5 py-1.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Generated filter</div>
            <CodeView code={filterPreview} mode="js" maxHeight="140px" className="py-0.5" ariaLabel="Generated filter preview" />
          </div>
        </CardContent>
      </Card>

      {isPipelineGoal && <DataStepsCard s={s} set={set} schema={schema} collections={collections} primaryName={primaryName} />}

      {s.goal === 'distinct' && <DistinctCard s={s} set={set} schema={schema} />}
      {s.goal === 'grouped' && <GroupCard s={s} set={set} schema={schema} />}
      {s.goal === 'records' && (
        <>
          <ColumnsCard s={s} set={set} schema={schema} />
          <ComputedCard s={s} set={set} schema={schema} />
        </>
      )}

      {isPipelineGoal && <SortCard s={s} set={set} schema={schema} />}
    </div>
  );
}
