import { useState } from 'react';
import { Info, SearchX } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import { CodeView } from './CodeEditor.jsx';

const MAX_ROWS = 200;

export default function Result({ result }) {
  const [view, setView] = useState('table');
  const isArr = Array.isArray(result.value);
  const rows = isArr ? result.value : result.value && typeof result.value === 'object' ? [result.value] : null;
  const canTable = rows !== null && rows.length > 0;
  const showTable = canTable && view === 'table' && !result.message;

  let body = null;
  if (showTable) {
    const flat = rows[0] === null || typeof rows[0] !== 'object';
    const data = flat ? rows.map((v) => ({ value: v })) : rows;
    const cols = [...new Set(data.slice(0, 50).flatMap((r) => Object.keys(r)))];
    body = (
      <ScrollArea className="min-h-0 flex-1 rounded-lg border bg-card">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b">
              {cols.map((col) => (
                <th key={col} className="sticky top-0 z-10 bg-muted px-2.5 py-2 font-mono font-semibold whitespace-nowrap text-foreground shadow-[0_1px_0_var(--border)]">{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.slice(0, MAX_ROWS).map((row, i) => (
              <tr key={i} className="border-b last:border-b-0 hover:bg-muted/40">
                {cols.map((col) => {
                  const v = row[col];
                  const empty = v === undefined || v === null;
                  const isNum = typeof v === 'number';
                  const text = empty ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(Number.isFinite(v) && !Number.isInteger(v) ? Number(v.toFixed(4)) : v);
                  return (
                    <td
                      key={col}
                      title={empty ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)}
                      className={`max-w-56 truncate px-2.5 py-1.5 font-mono whitespace-nowrap ${isNum ? 'text-right tabular-nums' : ''} ${empty ? 'text-muted-foreground/40' : ''}`}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {data.length > MAX_ROWS && (
          <div className="border-t bg-muted/40 px-3 py-1.5 text-center text-[11px] text-muted-foreground">
            Showing first {MAX_ROWS} of {data.length} rows — switch to JSON for the full output.
          </div>
        )}
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    );
  } else if (result.message) {
    body = (
      <div className="rounded-lg border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">
        {result.isHint ? 'Complete the highlighted settings to run the query.' : 'Adjust the query or your data above to resolve the error.'}
      </div>
    );
  } else if (isArr && rows.length === 0) {
    body = (
      <div className="flex h-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center">
        <SearchX className="size-5 text-muted-foreground" />
        <p className="text-sm font-medium">No matching records</p>
        <p className="text-xs text-muted-foreground">No records match this query. Try relaxing a filter condition.</p>
      </div>
    );
  } else if (result.preview !== undefined) {
    body = (
      <div className="h-full min-h-0 overflow-hidden rounded-lg border bg-card">
        <CodeView code={result.preview} mode="json" height="100%" lineNumbers className="h-full" ariaLabel="JSON result" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      {result.message && (
        <Alert
          variant={result.isError && !result.isHint ? 'destructive' : 'default'}
          className={result.isHint ? 'shrink-0 border-amber-500/30 bg-amber-500/5 py-2.5' : 'shrink-0 py-2.5'}
        >
          {result.isHint && <Info />}
          <AlertDescription className={`text-xs leading-relaxed ${result.isHint ? 'text-amber-900 dark:text-amber-200' : ''}`}>
            {result.message}
          </AlertDescription>
        </Alert>
      )}

      {canTable && !result.message && (
        <div className="flex shrink-0 items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {rows.length} row{rows.length === 1 ? '' : 's'} · click a cell or switch to JSON for full detail
          </span>
          <div className="inline-flex rounded-md bg-muted p-0.5">
            {['table', 'json'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setView(m)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${view === m ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {m === 'table' ? 'Table' : 'JSON'}
              </button>
            ))}
          </div>
        </div>
      )}

      {body}
    </div>
  );
}
