import { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { autocompletion } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

const FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const theme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    color: 'var(--foreground)',
    fontSize: '13px',
    height: '100%',
  },
  '.cm-scroller': {
    fontFamily: FONT,
    lineHeight: '1.6',
    overflow: 'auto',
    maxHeight: 'inherit',
  },
  '.cm-content': {
    padding: '10px 0',
    caretColor: 'var(--foreground)',
  },
  '.cm-line': {
    padding: '0 12px 0 8px',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    borderRight: '1px solid var(--border)',
    color: 'var(--muted-foreground)',
    paddingLeft: '4px',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 8px 0 10px',
    minWidth: '28px',
    opacity: '0.7',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--foreground)',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--foreground) 4%, transparent)',
  },
  '.cm-cursor': {
    borderLeftColor: 'var(--foreground)',
    borderLeftWidth: '2px',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 20%, transparent)',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 12%, transparent)',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 22%, transparent)',
    outline: '1px solid color-mix(in srgb, var(--primary) 40%, transparent)',
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--muted)',
    border: '1px solid var(--border)',
    borderRadius: '4px',
    padding: '0 6px',
    color: 'var(--muted-foreground)',
  },
  '.cm-placeholder': {
    color: 'var(--muted-foreground)',
  },
});

// tooltips mount on document.body, so style them globally with theme variables
const completionTooltipTheme = EditorView.baseTheme({
  '.cm-tooltip.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    boxShadow: '0 8px 24px rgb(0 0 0 / 0.16)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: FONT,
    fontSize: '12px',
    maxHeight: '220px',
    padding: '4px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    borderRadius: '4px',
    padding: '3px 8px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected="true"]': {
    backgroundColor: 'color-mix(in srgb, var(--primary) 24%, transparent)',
    color: 'var(--popover-foreground)',
  },
  '.cm-completionDetail': {
    color: 'var(--muted-foreground)',
    fontStyle: 'normal',
    fontSize: '11px',
    marginLeft: '1.5em',
  },
});

const highlight = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: 'var(--tok-key)' },
  { tag: [tags.propertyName, tags.labelName], color: 'var(--tok-prop)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--tok-str)' },
  { tag: tags.number, color: 'var(--tok-num)' },
  { tag: [tags.bool, tags.null, tags.atom], color: 'var(--tok-bool)' },
  { tag: [tags.lineComment, tags.blockComment], color: 'var(--tok-com)', fontStyle: 'italic' },
  { tag: tags.operator, color: 'var(--tok-op)' },
  { tag: tags.punctuation, color: 'var(--tok-punc)' },
  { tag: [tags.function(tags.variableName), tags.standard(tags.variableName)], color: 'var(--tok-fn)' },
]));

const extensionsFor = (mode, editable) => [
  mode === 'json' ? json() : javascript(),
  theme,
  highlight,
  ...(editable ? [] : [EditorView.editable.of(false)]),
];

export default function CodeEditor({
  value,
  onChange,
  label,
  mode = 'js',
  className = '',
  height = '100%',
  maxHeight,
  lineNumbers = true,
  placeholder,
  onKeyDownCapture,
  completionSource,
  onCreateEditor,
}) {
  const extensions = useMemo(
    () => [
      ...extensionsFor(mode, true),
      EditorView.contentAttributes.of({ 'aria-label': label || 'Code editor' }),
      ...(completionSource ? [autocompletion({ override: [completionSource] }), completionTooltipTheme] : []),
    ],
    [mode, label, completionSource],
  );
  return (
    <div className={`code-editor min-w-0 overflow-hidden ${className}`} onKeyDownCapture={onKeyDownCapture}>
      <CodeMirror
        value={value}
        onChange={onChange}
        extensions={extensions}
        theme="none"
        height={height}
        maxHeight={maxHeight}
        style={{ height, maxHeight }}
        aria-label={label}
        placeholder={placeholder}
        onCreateEditor={onCreateEditor}
        basicSetup={{
          lineNumbers,
          foldGutter: mode === 'json',
          highlightActiveLine: true,
          highlightActiveLineGutter: lineNumbers,
          autocompletion: false,
          bracketMatching: true,
          closeBrackets: true,
          indentOnInput: true,
          highlightSelectionMatches: false,
          searchKeymap: true,
        }}
      />
    </div>
  );
}

export function CodeView({ code, mode = 'js', className = '', height, maxHeight, lineNumbers = false, ariaLabel = 'Code snippet' }) {
  const extensions = useMemo(
    () => [...extensionsFor(mode, false), EditorView.contentAttributes.of({ 'aria-label': ariaLabel, role: 'region' })],
    [mode, ariaLabel],
  );
  return (
    <div className={`code-view min-w-0 overflow-hidden ${className}`}>
      <CodeMirror
        value={code}
        editable={false}
        readOnly
        extensions={extensions}
        theme="none"
        height={height}
        maxHeight={maxHeight}
        style={{ height, maxHeight }}
        aria-label={ariaLabel}
        basicSetup={{
          lineNumbers,
          foldGutter: false,
          highlightActiveLine: false,
          highlightActiveLineGutter: false,
          autocompletion: false,
          bracketMatching: false,
          closeBrackets: false,
          indentOnInput: false,
        }}
      />
    </div>
  );
}
