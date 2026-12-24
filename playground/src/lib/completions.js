import { syntaxTree } from '@codemirror/language';

const OPERATORS = [
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$not', '$and', '$or', '$nor',
  '$exists', '$regex', '$options', '$size', '$all', '$elemMatch', '$type', '$mod', '$expr',
  '$sum', '$avg', '$min', '$max', '$first', '$last', '$multiply', '$divide', '$cond',
  '$concat', '$toUpper', '$toLower', '$ifNull', '$switch',
  '$match', '$group', '$sort', '$project', '$limit', '$skip', '$unwind', '$lookup',
];
const METHODS = ['find', 'findOne', 'aggregate', 'count', 'exists', 'distinct', 'sort', 'skip', 'limit', 'project', 'toArray', 'createIndex'];

export const fieldKeyText = (path) => (/^[A-Za-z_$][\w$]*$/.test(path) ? path : `'${path}'`);

export function makeQueryCompletionSource(collections, schemasByName) {
  const fieldOptions = [];
  const seen = new Set();
  for (const col of collections) {
    for (const f of schemasByName[col.name] || []) {
      if (seen.has(f.path)) continue;
      seen.add(f.path);
      fieldOptions.push({
        label: f.path,
        apply: fieldKeyText(f.path),
        type: 'property',
        detail: col.name,
        boost: 2,
      });
    }
  }
  const operatorOptions = OPERATORS.map((op) => ({ label: op, type: 'operator', detail: 'operator' }));
  const varOptions = [
    ...collections.map((c) => ({ label: c.name, type: 'variable', detail: 'collection' })),
    { label: 'Qar', type: 'variable', detail: 'class' },
  ];
  const methodOptions = METHODS.map((m) => ({ label: m, type: 'method', detail: 'method' }));
  const baseOptions = [...fieldOptions, ...operatorOptions, ...varOptions];
  // inside an open '...' or "..." key the quotes are already present
  const quotedOptions = baseOptions.map((o) => ({ ...o, apply: undefined }));

  return (context) => {
    for (let n = syntaxTree(context.state).resolveInner(context.pos, -1); n; n = n.parent) {
      if (n.name === 'LineComment' || n.name === 'BlockComment') return null;
      if (n.name === 'String' || n.name === 'TemplateString') {
        const wordInString = context.matchBefore(/[\w$.]*/);
        const fromInString = wordInString ? wordInString.from : context.pos;
        const quoteBefore = context.state.doc.sliceString(Math.max(0, fromInString - 1), fromInString);
        if (quoteBefore !== "'" && quoteBefore !== '"') return null;
        return { from: fromInString, options: quotedOptions, validFor: /^[\w$.]*$/ };
      }
    }
    const word = context.matchBefore(/[\w$]*/);
    const from = word ? word.from : context.pos;
    const charBefore = context.state.doc.sliceString(Math.max(0, from - 1), from);
    if (charBefore === '.') {
      return { from, options: methodOptions, validFor: /^[\w$]*$/ };
    }
    return { from, options: baseOptions, validFor: /^[\w$]*$/ };
  };
}
