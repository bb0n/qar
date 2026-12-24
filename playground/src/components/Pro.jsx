import { useMemo, useRef, useState } from 'react';
import { ChevronDown, Wand2, Braces, RotateCcw, TextCursorInput } from 'lucide-react';
import { toast } from 'sonner';
import { PRO_TEMPLATES, DEFAULT_EDITOR } from '../lib/constants.js';
import { fieldKeyText, makeQueryCompletionSource } from '../lib/completions.js';
import { safeArray, schemaFor } from '../lib/schema.js';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import CodeEditor from './CodeEditor.jsx';

const FEATURED = ['Basics', 'Operators', '$elemMatch', 'Group', 'Pipeline'];
const DEFAULT_NAMES = ['orders', 'products', 'customers', 'reviews', 'events'];

const PRO_DESCRIPTIONS = {
  Basics: 'Filter with plain field values and nested paths.',
  Operators: '$in, comparisons and array field matching.',
  $elemMatch: 'Every rule must hold for the same array element.',
  $expr: 'Compare two fields of the same record with $expr.',
  Regex: 'Case-insensitive text search with $regex.',
  Cursor: 'Chain sort, skip, limit and cursor projection.',
  Group: 'Group, count and sum, then rank by revenue.',
  KPI: 'Conditional counts and rate inside a single $group.',
  Histogram: 'Order count per amount range using $switch buckets.',
  Join: 'Unwind items, look up products and unwrap matches.',
  Pipeline: 'Filter, unwind, join, group, sort and project.',
  Segments: 'Total spend per customer segment with $lookup.',
  Ratings: 'Attach average review stats to each product.',
  Funnel: 'Visits, purchases and conversion rate per user.',
  Transform: 'Reshape records with $concat and $toUpper.',
  Distinct: 'List distinct category values with a filter.',
};

export default function Pro({ s, set }) {
  const [open, setOpen] = useState(false);
  const viewRef = useRef(null);

  const { completionSource, fieldGroups, fieldLabels } = useMemo(() => {
    const schemasByName = {};
    const groups = [];
    const labels = {};
    for (const col of s.collections) {
      const fields = schemaFor(safeArray(col.text) || []);
      schemasByName[col.name] = fields;
      groups.push({ name: col.name, fields: fields.map((f) => f.path) });
      for (const f of fields) labels[`${col.name}:${f.path}`] = f.path;
    }
    return { completionSource: makeQueryCompletionSource(s.collections, schemasByName), fieldGroups: groups, fieldLabels: labels };
  }, [s.collections]);

  const insertField = (value) => {
    if (!value) return;
    const path = value.slice(value.indexOf(':') + 1);
    const text = fieldKeyText(path);
    const view = viewRef.current;
    if (view) {
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
      view.focus();
    } else {
      set({ editorText: s.editorText + text });
    }
  };

  const insertTemplate = async (template) => {
    const names = s.collections.map((c) => c.name);
    const fallback = (s.collections.find((c) => c.id === s.primaryId) || s.collections[0])?.name || 'orders';
    const code = DEFAULT_NAMES.reduce(
      (text, key) => (names.includes(key) ? text : text.replace(new RegExp(`\\b${key}\\b`, 'g'), fallback)),
      template,
    );
    const { formatJs } = await import('../lib/prettier.js');
    const formatted = await formatJs(code).then((t) => t.trim()).catch(() => code);
    set({ editorText: formatted });
  };

  const formatCode = async () => {
    try {
      const { formatJs } = await import('../lib/prettier.js');
      const formatted = await formatJs(s.editorText);
      set({ editorText: formatted.trimEnd() });
      toast.success('Formatted with Prettier');
    } catch (e) {
      toast.error(`Syntax error — cannot format: ${e.message.split('\n')[0]}`);
    }
  };

  const featured = PRO_TEMPLATES.filter(([name]) => FEATURED.includes(name));

  return (
    <div className="@container flex h-full min-h-0 flex-col gap-3">
      <Collapsible open={open} onOpenChange={setOpen} className="flex shrink-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Wand2 className="size-3.5 text-primary" /> Examples:
          </span>
          {featured.map(([name, code]) => (
            <Button key={name} variant="outline" size="xs" className="text-xs font-normal" onClick={() => insertTemplate(code)}>
              {name}
            </Button>
          ))}
          <CollapsibleTrigger
            render={<Button variant="ghost" size="xs" className="ml-auto text-xs text-muted-foreground hover:text-foreground" />}
          >
            {open ? 'Show less' : `All ${PRO_TEMPLATES.length} examples`}
            <ChevronDown className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <ScrollArea className="h-56 rounded-lg border bg-muted/20">
            <div className="grid grid-cols-1 gap-1.5 p-2 @sm:grid-cols-2">
              {PRO_TEMPLATES.map(([name, code]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => insertTemplate(code)}
                  className="flex flex-col gap-0.5 rounded-md bg-card p-2 text-left ring-1 ring-foreground/5 transition-colors hover:bg-muted hover:ring-foreground/15"
                >
                  <span className="text-xs font-medium text-foreground">{name}</span>
                  <span className="text-[11px] leading-snug text-muted-foreground">{PRO_DESCRIPTIONS[name]}</span>
                </button>
              ))}
            </div>
          </ScrollArea>
        </CollapsibleContent>
      </Collapsible>

      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card shadow-xs focus-within:ring-2 focus-within:ring-ring/30"
        onKeyDown={(e) => {
          if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'f') {
            e.preventDefault();
            formatCode();
          }
        }}
      >
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-1.5">
          <span className="font-mono text-[11px] text-muted-foreground" title="Autocomplete: type or press Ctrl+Space">query.js · Ctrl+Space for hints</span>
          <div className="flex items-center gap-1">
            <Select value={null} onValueChange={insertField} items={fieldLabels}>
              <SelectTrigger size="sm" className="mr-1 h-7 gap-1.5 text-xs font-normal text-muted-foreground" title="Insert a field name at the cursor">
                <TextCursorInput className="size-3.5" />
                <SelectValue placeholder="Insert field" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {fieldGroups.map((group) => (
                  <SelectGroup key={group.name}>
                    <SelectLabel className="font-mono text-[10px]">{group.name}</SelectLabel>
                    {group.fields.map((path) => (
                      <SelectItem key={path} value={`${group.name}:${path}`} className="font-mono text-xs">
                        {path}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="xs"
              className="text-xs text-muted-foreground"
              title="Reset editor to starter snippet"
              onClick={() => set({ editorText: DEFAULT_EDITOR })}
            >
              <RotateCcw /> Reset
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="text-xs text-muted-foreground hover:text-foreground"
              title="Format code with Prettier (Shift+Alt+F)"
              onClick={formatCode}
            >
              <Braces /> Format
            </Button>
          </div>
        </div>
        <CodeEditor
          className="min-h-0 flex-1"
          mode="js"
          label="Query editor"
          value={s.editorText}
          onChange={(v) => set({ editorText: v })}
          placeholder={DEFAULT_EDITOR}
          completionSource={completionSource}
          onCreateEditor={(view) => { viewRef.current = view; }}
        />
      </div>
    </div>
  );
}
