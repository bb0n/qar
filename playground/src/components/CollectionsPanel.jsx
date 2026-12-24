import { useState } from 'react';
import { toast } from 'sonner';
import { ChevronRight, Database, Plus, Trash2, FolderOpen, Pencil, Check } from 'lucide-react';
import { safeArray } from '../lib/schema.js';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import CodeEditor from './CodeEditor.jsx';

const sanitizeName = (raw, taken) => {
  let name = String(raw).replace(/[^A-Za-z0-9_$]/g, '').replace(/^(\d)/, '_$1') || 'collection';
  let candidate = name, i = 2;
  while (taken.includes(candidate)) candidate = `${name}${i++}`;
  return candidate;
};

const readJsonFile = (file, cb) => {
  const r = new FileReader();
  r.onload = () => cb(r.result);
  r.readAsText(file);
};

export default function CollectionsPanel({ collections, setCollections, primaryId, onSetPrimary }) {
  const [open, setOpen] = useState(() => new Set([collections[0]?.id]));
  const [editing, setEditing] = useState(null);
  const setOpenAt = (id, val) => setOpen((o) => (val ? new Set([id]) : new Set()));

  const patch = (i, p) => setCollections(collections.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const rename = (i, raw) => {
    const others = collections.map((c, j) => (j === i ? '' : c.name));
    patch(i, { name: sanitizeName(raw, others) });
  };
  const add = () => {
    const c = { id: crypto.randomUUID(), name: sanitizeName('collection', collections.map((c) => c.name)), text: '[]' };
    setCollections([...collections, c]);
    setOpen(new Set([c.id]));
  };
  const remove = (i) => {
    if (confirm(`Remove collection "${collections[i].name}"?`)) setCollections(collections.filter((_, j) => j !== i));
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between py-0.5">
        <span className="text-xs font-medium text-muted-foreground">Collections</span>
        <Button variant="ghost" size="icon" className="mr-1 size-6 text-muted-foreground" title="Add collection" onClick={add}>
          <Plus className="size-3.5" />
        </Button>
      </div>
      {collections.length === 0 && (
        <p className="px-2 py-3 text-xs text-muted-foreground">No collections yet. Load a JSON file or paste records.</p>
      )}
      {collections.map((c, i) => {
        const data = safeArray(c.text);
        const n = data?.length ?? 0;
        return (
          <Collapsible key={c.id} open={open.has(c.id)} onOpenChange={(v) => setOpenAt(c.id, v)}>
            <div className={`group/col flex h-8 items-center gap-1 rounded-md px-1 hover:bg-accent/50 ${c.id === primaryId ? 'bg-primary/5 ring-1 ring-primary/20' : ''}`}>
              <CollapsibleTrigger
                nativeButton={false}
                render={
                  <div className="group/col-trigger flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1 text-left" />
                }
              >
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/col-trigger:rotate-90" />
                <button
                  type="button"
                  title={c.id === primaryId ? 'Current source collection' : 'Use as source collection in Guided builder'}
                  onClick={(e) => { e.stopPropagation(); onSetPrimary?.(c.id); setOpenAt(c.id, true); }}
                  className="shrink-0"
                >
                  <Database className={`size-3.5 shrink-0 ${c.id === primaryId ? 'text-primary' : 'text-muted-foreground'}`} />
                </button>
                {editing === c.id ? (
                  <Input
                    autoFocus
                    value={c.name}
                    spellCheck={false}
                    onChange={(e) => rename(i, e.target.value)}
                    onBlur={() => setEditing(null)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditing(null); }}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => e.stopPropagation()}
                    className="h-auto min-w-0 flex-1 border-none bg-transparent px-1 py-0 font-mono text-[13px] leading-[1.5] shadow-none focus-visible:ring-0 dark:bg-transparent"
                    aria-label="Collection name"
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate px-1 font-mono text-[13px]">{c.name}</span>
                )}
              </CollapsibleTrigger>
              <Badge variant="outline" className="shrink-0 px-1.5 py-0 font-mono text-xs font-normal">{n} rec</Badge>
              <Button
                variant="ghost" size="icon" className={`size-6 shrink-0 text-muted-foreground hover:text-foreground ${editing === c.id ? '' : 'opacity-0 group-hover/col:opacity-100'}`} title={editing === c.id ? 'Save name' : 'Rename collection'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setEditing(editing === c.id ? null : c.id)}
              >{editing === c.id ? <Check className="size-3.5" /> : <Pencil className="size-3" />}</Button>
              <Button
                variant="ghost" size="icon" className="size-6 shrink-0 text-muted-foreground opacity-0 group-hover/col:opacity-100 hover:text-destructive" title="Remove collection"
                onClick={() => remove(i)}
              ><Trash2 className="size-3.5" /></Button>
            </div>
            <CollapsibleContent>
              <div className="mt-1 rounded-md bg-muted/70 p-1.5 dark:bg-muted/50">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent/50 hover:text-foreground">
                    <FolderOpen className="size-3.5 shrink-0" />
                    Load JSON file…
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files[0];
                        e.target.value = '';
                        if (!file) return;
                        readJsonFile(file, async (txt) => {
                          try {
                            const { formatJson } = await import('../lib/prettier.js');
                            patch(i, { text: (await formatJson(txt)).trimEnd() });
                          } catch (err) {
                            patch(i, { text: txt });
                            toast.error(`"${c.name}" JSON error: ${err.message.split('\n')[0]}`);
                          }
                        });
                      }}
                    />
                  </label>
                  <Button
                    variant="ghost" size="sm" className="h-7 shrink-0 text-xs text-muted-foreground" title="Validate and format with Prettier" aria-label="Format JSON"
                    onClick={async () => {
                      try {
                        const { formatJson } = await import('../lib/prettier.js');
                        patch(i, { text: (await formatJson(collections[i].text)).trimEnd() });
                        toast.success(`"${c.name}" formatted`);
                      } catch (e) {
                        toast.error(`"${c.name}" JSON error: ${e.message.split('\n')[0]}`);
                      }
                    }}
                  >Format</Button>
                </div>
                {!data && <p className="px-2 py-0.5 text-xs text-destructive">Must be a valid JSON array of records</p>}
                <CodeEditor
                  className="mt-1 rounded-md border bg-card"
                  height="280px"
                  lineNumbers={false}
                  mode="json"
                  label={`${c.name} JSON`}
                  value={c.text}
                  onChange={(v) => patch(i, { text: v })}
                />
              </div>
            </CollapsibleContent>
          </Collapsible>
        );
      })}
      <Button variant="ghost" size="sm" className="h-7 w-fit px-2 text-xs text-muted-foreground" onClick={add}>
        <Plus className="size-3.5" /> Add collection
      </Button>
    </div>
  );
}
