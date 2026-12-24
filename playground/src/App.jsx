import { useState, useEffect, useMemo, useRef } from 'react';
import Qar from 'qarjs';
import { ORDERS, PRODUCTS, CUSTOMERS, REVIEWS, EVENTS, DEFAULT_EDITOR } from './lib/constants.js';
import { safeArray, schemaFor, newCondition, StudioHint } from './lib/schema.js';
import { generateCode, proCodeSnippet, queryExpression, runGuided, runPro } from './lib/codegen.js';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { Sun, Moon, Copy, Code2, MonitorX } from 'lucide-react';
import CollectionsPanel from './components/CollectionsPanel.jsx';
import Guided from './components/Guided.jsx';
import Pro from './components/Pro.jsx';
import Result from './components/Result.jsx';
import { CodeView } from './components/CodeEditor.jsx';

const MIN_VIEWPORT = { width: 1024, height: 600 };

const initial = () => {
  const schema = schemaFor(ORDERS);
  const amountCond = { ...newCondition(schema), field: 'amount', op: 'gte', value: '100' };
  const records = [
    ['orders', ORDERS],
    ['products', PRODUCTS],
    ['customers', CUSTOMERS],
    ['reviews', REVIEWS],
    ['events', EVENTS],
  ];
  const collections = records.map(([name, data]) => ({ id: crypto.randomUUID(), name, text: JSON.stringify(data, null, 2) }));
  return {
    collections,
    primaryId: collections[0].id,
    builderMode: 'guided',
    resultTab: 'result',
    goal: 'records',
    logic: 'plain',
    conditions: [amountCond],
    groupFields: [],
    accumulators: [],
    computed: [],
    unwinds: [],
    joins: [],
    hiddenColumns: [],
    sort: [{ field: 'amount', dir: '-1' }],
    skip: '',
    limit: '',
    distinctField: '',
    editorText: DEFAULT_EDITOR,
  };
};

const getTheme = () => {
  const saved = localStorage.getItem('pg-theme');
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};

function useViewport() {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

export default function App() {
  const [s, setState] = useState(initial);
  const set = (patch) => setState((prev) => ({ ...prev, ...patch }));
  const [run, setRun] = useState({ meta: '', message: '', isError: false, isHint: false, value: undefined, preview: undefined });
  const [theme, setTheme] = useState(getTheme);
  const viewport = useViewport();
  const tooSmall = viewport.width < MIN_VIEWPORT.width || viewport.height < MIN_VIEWPORT.height;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('pg-theme', theme);
  }, [theme]);

  // parsed collections + schema of the primary collection (the guided builder's dataset)
  const collections = useMemo(
    () => s.collections.flatMap((c) => { const v = safeArray(c.text); return v ? [{ name: c.name, data: v }] : []; }),
    [s.collections],
  );
  const schema = useMemo(() => {
    const src = s.collections.find((c) => c.id === s.primaryId) || s.collections[0];
    return schemaFor(safeArray(src?.text) || []);
  }, [s.primaryId, s.collections]);
  const primaryName = (s.collections.find((c) => c.id === s.primaryId) || s.collections[0])?.name;

  const inputs = useMemo(() => ({
    goal: s.goal, logic: s.logic, conditions: s.conditions, groupFields: s.groupFields, accumulators: s.accumulators,
    computed: s.computed, unwinds: s.unwinds, joins: s.joins, hiddenColumns: s.hiddenColumns, sort: s.sort,
    skip: s.skip, limit: s.limit, distinctField: s.distinctField, schema, primary: primaryName,
  }), [s.goal, s.logic, s.conditions, s.groupFields, s.accumulators, s.computed, s.unwinds, s.joins, s.hiddenColumns, s.sort, s.skip, s.limit, s.distinctField, schema, primaryName]);

  const runKey = JSON.stringify([inputs, s.builderMode, s.editorText, collections]);
  const runSeq = useRef(0);
  useEffect(() => {
    const seq = ++runSeq.current;
    const timer = setTimeout(async () => {
      const started = performance.now();
      try {
        let value;
        if (s.builderMode === 'guided') value = runGuided(collections, inputs, Qar);
        else value = await runPro(s.editorText, collections, Qar);
        if (seq !== runSeq.current) return;
        const ms = (performance.now() - started).toFixed(1);
        const meta = Array.isArray(value)
          ? `${value.length} record${value.length === 1 ? '' : 's'} · ${ms} ms`
          : value && typeof value === 'object' ? `1 record · ${ms} ms`
          : value === undefined || value === null ? `no result · ${ms} ms` : `single value · ${ms} ms`;
        setRun({ meta, message: '', isError: false, isHint: false, value, preview: JSON.stringify(value ?? 'undefined', null, 2) });
      } catch (e) {
        if (seq !== runSeq.current) return;
        const isHint = e instanceof StudioHint;
        const message = isHint ? e.message : `Runtime error: ${e.message || e}`;
        setRun({ meta: '', message, isError: true, isHint, value: undefined, preview: undefined });
      }
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const code = useMemo(() => {
    try {
      const text = s.builderMode === 'guided' ? generateCode(collections, inputs) : proCodeSnippet(collections, s.editorText);
      return { text, isError: false };
    } catch (e) {
      return { text: `// ${e.message}`, isError: true };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const [prettyCode, setPrettyCode] = useState(code.text);
  useEffect(() => {
    if (s.resultTab !== 'code') return;
    let active = true;
    if (code.isError) { setPrettyCode(code.text); return; }
    import('./lib/prettier.js')
      .then(({ formatJs }) => formatJs(code.text))
      .then((out) => { if (active) setPrettyCode(out.trimEnd()); })
      .catch(() => { if (active) setPrettyCode(code.text); });
    return () => { active = false; };
  }, [code, s.resultTab]);

  const copyCode = async () => {
    if (code.isError) { toast.error('Fix the issue first'); return; }
    const { formatJs } = await import('./lib/prettier.js');
    const text = await formatJs(code.text).then((t) => t.trimEnd()).catch(() => code.text);
    navigator.clipboard.writeText(text).then(() => toast.success('Copied to clipboard'), () => toast.error('Copy failed'));
  };

  const openInPro = async () => {
    try {
      const expr = queryExpression(inputs);
      const { formatJs } = await import('./lib/prettier.js');
      const body = await formatJs(expr).then((t) => t.trim()).catch(() => expr);
      set({ editorText: body, builderMode: 'pro', resultTab: 'result' });
      toast.success('Opened in Query editor — edit freely and switch back anytime');
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center gap-4 border-b px-4">
        <div className="flex items-center gap-2.5">
          <img src="/logo.svg" alt="Qar logo" className="size-7 rounded-md" />
          <span className="text-base font-semibold tracking-tight">Qar Playground</span>
        </div>
        <Tabs value={s.builderMode} onValueChange={(v) => set({ builderMode: v })}>
          <TabsList>
            <TabsTrigger value="guided">Guided builder</TabsTrigger>
            <TabsTrigger value="pro">Query editor</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="ml-auto flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs">qarjs · local engine</Badge>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
          <Button variant="ghost" size="sm" className="h-8" onClick={() => { if (confirm('Reset everything back to the sample data?')) { setState(initial()); toast('Reset to defaults'); } }}>Reset</Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            title="View on GitHub"
            render={<a href="https://github.com/toviszsolt/qar" target="_blank" rel="noreferrer" aria-label="View on GitHub" />}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
            </svg>
          </Button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel defaultSize="20%" minSize={210} maxSize="40%" className="min-h-0 min-w-0 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="p-3">
              <CollectionsPanel
                collections={s.collections}
                primaryId={s.primaryId}
                onSetPrimary={(id) => set({ primaryId: id })}
                setCollections={(next) => {
                  const renames = next.flatMap((c, i) => (s.collections[i] && c.name !== s.collections[i].name ? [[s.collections[i].name, c.name]] : []));
                  set({
                    collections: next,
                    ...(renames.length ? { editorText: renames.reduce((t, [o, n]) => t.replace(new RegExp(`\\b${o}\\b`, 'g'), n), s.editorText) } : {}),
                  });
                }}
              />
            </div>
          </ScrollArea>
        </ResizablePanel>

        <ResizableHandle withHandle className="transition-colors hover:bg-primary/20 data-[resize-handle-active]:bg-primary/30" />

        <ResizablePanel defaultSize="40%" minSize={360} className="min-h-0 min-w-0 overflow-hidden">
          {s.builderMode === 'pro' ? (
            <div className="flex h-full min-h-0 flex-col p-4">
              <Pro s={s} set={set} />
            </div>
          ) : (
            <ScrollArea className="h-full">
              <div className="p-4">
                <Guided s={s} set={set} schema={schema} collections={s.collections} primaryData={(collections.find((c) => c.name === primaryName)?.data) || []} onOpenInPro={openInPro} />
              </div>
            </ScrollArea>
          )}
        </ResizablePanel>

        <ResizableHandle withHandle className="transition-colors hover:bg-primary/20 data-[resize-handle-active]:bg-primary/30" />

        <ResizablePanel defaultSize="40%" minSize={340} className="min-h-0 min-w-0 overflow-hidden">
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2.5">
              <Tabs value={s.resultTab} onValueChange={(v) => set({ resultTab: v })}>
                <TabsList>
                  <TabsTrigger value="result">Result</TabsTrigger>
                  <TabsTrigger value="code">Code</TabsTrigger>
                </TabsList>
              </Tabs>
              <span className={`truncate font-mono text-xs ${run.isError ? (run.isHint ? 'text-amber-600 dark:text-amber-400' : 'text-destructive') : 'text-muted-foreground'}`}>
                {run.isError ? (run.isHint ? 'Needs input' : 'Query error') : run.meta}
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                {s.builderMode === 'guided' && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={openInPro} title="Edit this query as code">
                    <Code2 /> Edit in code
                  </Button>
                )}
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={copyCode} title="Copy runnable qarjs code">
                  <Copy /> Copy code
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {s.resultTab === 'result'
                ? <Result result={run} />
                : (
                  <div className="h-full p-3">
                    <div className="code-view h-full overflow-hidden rounded-lg border bg-card [&_.cm-line]:pl-1">
                      <CodeView code={prettyCode} mode="js" height="100%" lineNumbers className="h-full" ariaLabel="Generated qarjs code" />
                    </div>
                  </div>
                )}
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
      </main>

      {tooSmall && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-background p-6 text-center">
          <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <MonitorX className="size-7" />
          </div>
          <div className="flex max-w-sm flex-col gap-2">
            <h2 className="text-lg font-semibold tracking-tight">The screen is too small</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Qar Playground uses a three-pane desktop layout and needs a window of at least{' '}
              <span className="font-medium text-foreground">{MIN_VIEWPORT.width} × {MIN_VIEWPORT.height} px</span>.
              Resize your browser window or open it on a larger display.
            </p>
          </div>
          <Badge variant="secondary" className="font-mono text-xs">
            Current window: {viewport.width} × {viewport.height} px
          </Badge>
        </div>
      )}

      <Toaster position="bottom-right" richColors />
    </div>
  );
}
