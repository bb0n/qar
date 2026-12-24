import { useState } from 'react';
import { Wand2, ChevronDown } from 'lucide-react';
import { nextId, schemaFor, safeArray, subSchemaFor } from '../lib/schema.js';
import { defaultGroupFields, defaultAccumulators } from './GuidedShape.jsx';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';

const cleanAlias = (field) => String(field || '').replaceAll('.', '_');
const readPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function sampleValue(docs, path) {
  for (const d of docs) {
    const v = readPath(d, path);
    if (v !== undefined && v !== null && typeof v !== 'object') return String(v);
  }
  return '';
}

function numbersAt(docs, path) {
  return docs.map((d) => Number(readPath(d, path))).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
}

function quantile(sortedNums, q, fallback) {
  if (!sortedNums.length) return fallback;
  return sortedNums[Math.min(sortedNums.length - 1, Math.floor(sortedNums.length * q))];
}

function rule(field, op, value, extra = {}) {
  return { id: nextId(), type: 'condition', field, op, value: String(value), regexOptions: 'i', ...extra };
}

function buildExamples(schema, docs, collections, primary) {
  const examples = [];
  const numField = schema.find((f) => f.type === 'number' && f.path !== '_id');
  const numFields = schema.filter((f) => f.type === 'number' && f.path !== '_id');
  const statusField = schema.find((f) => f.path === 'status');
  const groupField = statusField?.path || schema.find((f) => f.type === 'string' && f.path !== '_id')?.path;
  const textField = schema.find((f) => f.type === 'string' && f.path !== '_id' && f.path !== statusField)
    || schema.find((f) => f.type === 'string' && f.path !== '_id');
  const arrayField = schema.find((f) => f.type === 'array' && subSchemaFor(schema, f.path).length > 0);
  const otherCollections = collections
    .filter((c) => c.id !== primary?.id)
    .map((c) => ({ ...c, docs: safeArray(c.text) || [] }))
    .map((c) => ({ ...c, schema: schemaFor(c.docs) }));

  if (numField) {
    examples.push({
      id: 'top-n',
      quick: true,
      tag: 'Sort + limit',
      title: `Top 5 by ${numField.path}`,
      desc: `Sort descending by ${numField.path} and keep only the first 5 records.`,
      patch: { goal: 'records', sort: [{ field: numField.path, dir: '-1' }], limit: '5' },
    });
  }

  if (groupField) {
    examples.push({
      id: 'by-group',
      quick: true,
      tag: 'Group',
      title: `Summarize by ${groupField}`,
      desc: `One summary row per ${groupField}, with counts and totals sorted best-first.`,
      build: () => {
        const groupFields = [{ field: groupField, as: cleanAlias(groupField) }];
        const accumulators = defaultAccumulators(schema);
        const metric = accumulators[accumulators.length - 1]?.as || 'count';
        return { goal: 'grouped', groupFields, accumulators, sort: [{ field: metric, dir: '-1' }] };
      },
    });
  }

  if (numField) {
    const nums = numbersAt(docs, numField.path);
    const threshold = quantile(nums, 0.5, 100);
    examples.push({
      id: 'exists-threshold',
      quick: true,
      tag: 'Exists',
      title: `Exists: ${numField.path} ≥ ${threshold}`,
      desc: `Return a plain true or false depending on whether any record reaches ${threshold}.`,
      patch: { goal: 'exists', conditions: [rule(numField.path, 'gte', threshold)] },
    });
    const lo = quantile(nums, 0.2, 100);
    const hi = quantile(nums, 0.8, 500);
    examples.push({
      id: 'range',
      tag: 'AND range',
      title: `${numField.path} between ${lo} and ${hi}`,
      desc: 'Two rules on the same field merge into one clean $gte / $lte range query.',
      patch: { goal: 'records', conditions: [rule(numField.path, 'gte', lo), rule(numField.path, 'lte', hi)], limit: '20' },
    });
  }

  if (textField) {
    examples.push({
      id: 'distinct-values',
      tag: 'Distinct',
      title: `Distinct ${textField.path}`,
      desc: `List each unique ${textField.path} value once, without duplicates.`,
      patch: { goal: 'distinct', distinctField: textField.path },
    });
    const sample = sampleValue(docs, textField.path);
    const term = (sample.split(' ')[0] || sample).slice(0, 6) || textField.path;
    examples.push({
      id: 'regex',
      tag: 'Regex',
      title: `Text search in ${textField.path}`,
      desc: `Case-insensitive partial match ($regex) for “${term}” — toggle “Aa” for exact casing.`,
      patch: { goal: 'records', conditions: [rule(textField.path, 'regex', term)], limit: '20' },
    });
  }

  if (numField && (groupField || textField)) {
    const condField = groupField || textField.path;
    const sample = sampleValue(docs, condField) || 'completed';
    const hi = quantile(numbersAt(docs, numField.path), 0.75, 300);
    examples.push({
      id: 'or-logic',
      tag: 'OR',
      title: `${condField} is “${sample}” or high ${numField.path}`,
      desc: 'Switch the logic dropdown to “Any matches (OR)” to combine alternative rules.',
      patch: { goal: 'records', logic: '$or', conditions: [rule(condField, 'eq', sample), rule(numField.path, 'gte', hi)], limit: '20' },
    });
  }

  const nestedField = schema.find((f) => f.path.includes('.') && f.type === 'string');
  if (nestedField) {
    const sample = sampleValue(docs, nestedField.path);
    examples.push({
      id: 'nested',
      tag: 'Nested',
      title: `Filter by ${nestedField.path}`,
      desc: 'Use dot notation to reach fields inside nested objects directly.',
      patch: { goal: 'records', conditions: [rule(nestedField.path, 'eq', sample)], limit: '20' },
    });
  }

  const scalarNums = numFields.filter((f) => !schema.some((a) => a.type === 'array' && f.path.startsWith(a.path + '.')));
  if (scalarNums.length) {
    const left = scalarNums[0].path;
    const second = scalarNums[1]?.path;
    examples.push({
      id: 'expr',
      tag: '$expr',
      title: second ? `$expr: ${left} vs ${second}` : `$expr: ${left} vs value`,
      desc: 'The “Compare fields” row uses $expr to compare a field against another field or a value.',
      patch: {
        goal: 'records',
        conditions: [{
          id: nextId(),
          type: 'expr',
          leftField: left,
          op: '$gt',
          rightMode: second ? 'field' : 'value',
          rightField: second || '',
          rightValue: String(quantile(numbersAt(docs, left), 0.75, 100)),
        }],
        limit: '20',
      },
    });
  }

  if (arrayField) {
    const subSchema = subSchemaFor(schema, arrayField.path);
    const subMeta = subSchema.find((f) => f.type === 'number') || subSchema[0];
    const subValues = subMeta.type === 'number'
      ? docs.flatMap((d) => { const arr = readPath(d, arrayField.path); return Array.isArray(arr) ? arr.map((it) => Number(it?.[subMeta.path])).filter(Number.isFinite) : []; }).sort((a, b) => a - b)
      : [];
    const subValue = subValues.length
      ? String(quantile(subValues, 0.5, 1))
      : docs.flatMap((d) => { const arr = readPath(d, arrayField.path); return Array.isArray(arr) ? arr.map((it) => it?.[subMeta.path]) : []; }).find((v) => v != null) ?? '';
    examples.push({
      id: 'elem-match',
      tag: '$elemMatch',
      title: `${arrayField.path} item matches (${subMeta.path})`,
      desc: 'Match whole array elements that satisfy every sub-rule at once (“item matches”).',
      patch: {
        goal: 'records',
        conditions: [rule(arrayField.path, 'elemMatch', '', { children: [rule(subMeta.path, subMeta.type === 'number' ? 'gte' : 'eq', subValue)] })],
        limit: '20',
      },
    });
    examples.push({
      id: 'unwind',
      tag: '$unwind',
      title: `Unpack ${arrayField.path} into rows`,
      desc: `Turn every element of the ${arrayField.path} array into its own row via “Unpack & join”.`,
      patch: { goal: 'records', unwinds: [{ path: arrayField.path, preserve: false }], limit: '12' },
    });
  }

  if (numField) {
    const as = `${cleanAlias(numField.path)}_x2`;
    examples.push({
      id: 'computed',
      tag: 'Compute',
      title: `Computed column (${numField.path} × 2)`,
      desc: 'Create a new calculated column under “Computed columns” and sort by it.',
      patch: {
        goal: 'records',
        computed: [{ as, fn: 'multiply', leftMode: 'field', left: numField.path, rightMode: 'value', right: '2' }],
        sort: [{ field: as, dir: '-1' }],
        limit: '15',
      },
    });
  }

  for (const target of otherCollections) {
    let spec = null;
    if (arrayField) {
      const arr = arrayField.path;
      const sub = subSchemaFor(schema, arr).find((f) => f.path !== '_id' && target.schema.some((t) => t.path === f.path && t.type === f.type));
      if (sub) spec = { unwind: arr, localField: `${arr}.${sub.path}`, foreignField: sub.path };
    }
    if (!spec) {
      const shared = schema.find((f) => !f.path.includes('.') && f.path !== '_id' && target.schema.some((t) => t.path === f.path));
      if (shared) spec = { localField: shared.path, foreignField: shared.path };
    }
    if (spec) {
      examples.push({
        id: `join-${target.name}`,
        tag: '$lookup',
        title: `Join with ${target.name}`,
        desc: `${spec.unwind ? `Unpack ${spec.unwind}, then attach` : 'Attach'} matching ${target.name} records using “Unpack & join”.`,
        patch: {
          goal: 'records',
          unwinds: spec.unwind ? [{ path: spec.unwind, preserve: false }] : [],
          joins: [{ from: target.name, localField: spec.localField, foreignField: spec.foreignField, as: target.name }],
          limit: '15',
        },
      });
    }
  }

  return examples;
}

export default function GuidedExamples({ s, set, schema, primaryData, collections }) {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const primary = collections.find((c) => c.id === s.primaryId) || collections[0];
  const examples = buildExamples(schema, primaryData, collections, primary);
  const quick = examples.filter((e) => e.quick).slice(0, 3);
  const more = examples.filter((e) => !quick.includes(e));

  const apply = (ex) => {
    const patch = ex.build ? ex.build() : ex.patch;
    set({
      logic: 'plain',
      conditions: [],
      groupFields: [],
      accumulators: [],
      computed: [],
      unwinds: [],
      joins: [],
      hiddenColumns: [],
      sort: [],
      skip: '',
      limit: '',
      ...patch,
    });
    setActiveId(ex.id);
  };

  if (!examples.length) return null;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-0.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Wand2 className="size-3.5 text-primary" /> Examples:
        </span>
        {quick.map((ex) => (
          <Button
            key={ex.id}
            type="button"
            variant={activeId === ex.id ? 'outline' : 'secondary'}
            size="xs"
            className="text-xs font-normal"
            onClick={() => apply(ex)}
          >
            {ex.title}
          </Button>
        ))}
        {more.length > 0 && (
          <CollapsibleTrigger
            render={<Button type="button" variant="ghost" size="xs" className="ml-auto text-xs text-muted-foreground hover:text-foreground" />}
          >
            {open ? 'Show less' : `More examples (${more.length})`}
            <ChevronDown className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </CollapsibleTrigger>
        )}
      </div>
      <CollapsibleContent>
        <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-lg border bg-muted/20 p-2 @sm:grid-cols-2">
          {more.map((ex) => {
            const active = activeId === ex.id;
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => apply(ex)}
                className={`flex flex-col gap-1 rounded-md border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-primary/60 bg-primary/[0.06]'
                    : 'border-border/60 bg-card hover:bg-muted dark:hover:bg-input/50'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-foreground">{ex.title}</span>
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">{ex.tag}</span>
                </div>
                <span className="text-[11px] leading-snug text-muted-foreground">{ex.desc}</span>
              </button>
            );
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
