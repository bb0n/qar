import { deepEqual, objValueResolve } from './object.js';
import { typeOf } from './typeOf.js';

const MIN_OPERAND_COUNT = 2;
const DEFAULT_INDEX = 0;
const MIN_SUBSTR_ARGS = 3;

const evaluateOperand = (operand, ctx) => {
  if (operand instanceof Date) {
    return operand;
  }

  if (typeOf(operand) === 'string') {
    if (operand.startsWith('$$')) {
      const varName = operand.slice(2);
      return ctx && ctx.__vars ? ctx.__vars[varName] : undefined;
    }

    if (operand.startsWith('$')) {
      return objValueResolve(ctx, operand.slice(1));
    }
  }

  if (typeOf(operand) === 'array') {
    return operand.map((o) => evaluateOperand(o, ctx));
  }

  if (typeOf(operand) === 'object') {
    return evaluateExpression(operand, ctx);
  }

  return operand;
};

const handleLogical = (op, expr, ctx) => {
  if (op === '$and' || op === '$or') {
    const arr = expr[op];
    if (typeOf(arr) !== 'array') throw new Error(`[expressions] ${op} requires an array of expressions`);
    return op === '$and'
      ? { handled: true, result: arr.every((e) => Boolean(evaluateExpression(e, ctx))) }
      : { handled: true, result: arr.some((e) => Boolean(evaluateExpression(e, ctx))) };
  }

  if (op === '$not') {
    return { handled: true, result: !Boolean(evaluateExpression(expr[op], ctx)) };
  }

  return undefined;
};

const handleArithmetic = (op, expr, ctx) => {
  const ops = ['$add', '$subtract', '$multiply', '$divide'];
  if (!ops.includes(op)) return undefined;

  const operands = expr[op];
  if (typeOf(operands) !== 'array' || operands.length < MIN_OPERAND_COUNT)
    throw new Error(`[expressions] ${op} requires an array of at least ${MIN_OPERAND_COUNT} operands`);

  const values = operands.map((operand) => evaluateOperand(operand, ctx));
  const leftValue = values[0];
  const rightValue = values[1];

  switch (op) {
    case '$add':
      return { handled: true, result: values.reduce((total, value) => total + value, 0) };
    case '$subtract':
      return { handled: true, result: leftValue - rightValue };
    case '$multiply':
      return { handled: true, result: values.reduce((total, value) => total * value, 1) };
    case '$divide':
      if (rightValue === 0) throw new Error(`[expressions] can't $divide by zero`);
      return { handled: true, result: leftValue / rightValue };
  }
};

const handleComparison = (op, expr, ctx) => {
  const ops = ['$lt', '$lte', '$gt', '$gte', '$eq', '$ne'];
  if (!ops.includes(op)) return undefined;

  const operands = expr[op];
  if (typeOf(operands) !== 'array' || operands.length < MIN_OPERAND_COUNT)
    throw new Error(`[expressions] ${op} requires an array of at least ${MIN_OPERAND_COUNT} operands`);

  // A missing field resolves to undefined; MongoDB compares it as null.
  const resolve = (value) => (value === undefined ? null : value);
  const leftValue = resolve(evaluateOperand(operands[0], ctx));
  const rightValue = resolve(evaluateOperand(operands[1], ctx));

  switch (op) {
    case '$lt':
      return { handled: true, result: leftValue < rightValue };
    case '$lte':
      return { handled: true, result: leftValue <= rightValue };
    case '$gt':
      return { handled: true, result: leftValue > rightValue };
    case '$gte':
      return { handled: true, result: leftValue >= rightValue };
    case '$eq':
      return { handled: true, result: deepEqual(leftValue, rightValue) };
    case '$ne':
      return { handled: true, result: !deepEqual(leftValue, rightValue) };
  }
};

const handleArrayMembership = (op, expr, ctx) => {
  if (op !== '$in') return undefined;
  const operands = expr[op];
  if (typeOf(operands) !== 'array' || operands.length < MIN_OPERAND_COUNT)
    throw new Error(`[expressions] $in requires an array of at least ${MIN_OPERAND_COUNT} operands`);
  const value = evaluateOperand(operands[0], ctx);
  const list = evaluateOperand(operands[1], ctx);
  return { handled: true, result: typeOf(list) === 'array' && list.includes(value) };
};

const handleStringOperators = (op, expr, ctx) => {
  if (op === '$strLenCP') {
    const val = evaluateOperand(expr[op], ctx);
    if (typeOf(val) !== 'string') throw new Error(`[expressions] $strLenCP requires a string argument`);
    return { handled: true, result: Array.from(val).length };
  }

  if (op === '$indexOfCP') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT)
      throw new Error(`[expressions] $indexOfCP requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    const sourceString = String(evaluateOperand(args[0], ctx));
    const substring = String(evaluateOperand(args[1], ctx));
    const start = args.length > 2 ? Number(evaluateOperand(args[2], ctx)) || DEFAULT_INDEX : DEFAULT_INDEX;
    return { handled: true, result: sourceString.indexOf(substring, start) };
  }

  if (op === '$split') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT)
      throw new Error(`[expressions] $split requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    const sourceString = evaluateOperand(args[0], ctx);
    const delim = evaluateOperand(args[1], ctx);
    if (sourceString == null || delim == null) return { handled: true, result: null };
    if (typeOf(delim) !== 'string' || delim === '')
      throw new Error(`[expressions] $split requires a non-empty separator`);
    return { handled: true, result: String(sourceString).split(delim) };
  }

  return undefined;
};

const handleArrayOperators = (op, expr, ctx) => {
  if (op === '$size') {
    const val = evaluateOperand(expr[op], ctx);
    if (typeOf(val) !== 'array') throw new Error(`[expressions] $size requires an array argument`);
    return { handled: true, result: val.length };
  }

  if (op === '$arrayElemAt') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT)
      throw new Error(`[expressions] $arrayElemAt requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    const arr = evaluateOperand(args[0], ctx);
    const index = Number(evaluateOperand(args[1], ctx));
    if (typeOf(arr) !== 'array') return { handled: true, result: undefined };
    return { handled: true, result: index < 0 ? arr[arr.length + index] : arr[index] };
  }

  if (op === '$filter') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $filter requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    if (typeOf(input) !== 'array') return [];
    const as = spec.as || 'this';
    const cond = spec.cond;
    const limit = spec.limit !== undefined ? Number(evaluateOperand(spec.limit, ctx)) : Infinity;
    return {
      handled: true,
      result: input.filter((el, i) => {
        const localCtx = Object.assign({}, el);
        localCtx.__vars = Object.assign({}, ctx && ctx.__vars ? ctx.__vars : {}, { [as]: el, index: i });
        return Boolean(evaluateExpression(cond, localCtx));
      }).slice(0, Number.isFinite(limit) ? limit : undefined),
    };
  }

  if (op === '$map') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $map requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    if (typeOf(input) !== 'array') return [];
    const as = spec.as || 'this';
    const inExpr = spec.in;
    return {
      handled: true,
      result: input.map((el, i) => {
        const localCtx = Object.assign({}, el);
        localCtx.__vars = Object.assign({}, ctx && ctx.__vars ? ctx.__vars : {}, { [as]: el, index: i });
        return evaluateExpression(inExpr, localCtx);
      }),
    };
  }

  if (op === '$reduce') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $reduce requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    const inExpr = spec.in;
    const initial = evaluateOperand(spec.initialValue, ctx);
    if (typeOf(input) !== 'array') return { handled: true, result: initial };
    return {
      handled: true,
      result: input.reduce((accumulator, el, i) => {
        const localCtx = Object.assign({}, el);
        localCtx.__vars = Object.assign({}, ctx && ctx.__vars ? ctx.__vars : {}, {
          value: accumulator,
          this: el,
          index: i,
        });
        return evaluateExpression(inExpr, localCtx);
      }, initial),
    };
  }

  return undefined;
};

const handleDateOperators = (op, expr, ctx) => {
  const dateOps = ['$year', '$month', '$dayOfMonth', '$hour', '$minute', '$second'];
  if (!dateOps.includes(op)) return undefined;
  const parsedDate = new Date(evaluateOperand(expr[op], ctx));
  if (isNaN(parsedDate.getTime())) return { handled: true, result: null };

  switch (op) {
    case '$year':
      return { handled: true, result: parsedDate.getUTCFullYear() };
    case '$month':
      return { handled: true, result: parsedDate.getUTCMonth() + 1 };
    case '$dayOfMonth':
      return { handled: true, result: parsedDate.getUTCDate() };
    case '$hour':
      return { handled: true, result: parsedDate.getUTCHours() };
    case '$minute':
      return { handled: true, result: parsedDate.getUTCMinutes() };
    case '$second':
      return { handled: true, result: parsedDate.getUTCSeconds() };
  }
};

const handleConditional = (op, expr, ctx) => {
  if (op === '$cond') {
    const args = expr[op];
    if (typeOf(args) === 'array' && args.length === 3) {
      return {
        handled: true,
        result: evaluateOperand(args[0], ctx) ? evaluateOperand(args[1], ctx) : evaluateOperand(args[2], ctx),
      };
    }

    if (typeOf(args) === 'object') {
      const { if: ifExpr, then: thenExpr, else: elseExpr } = args;
      return {
        handled: true,
        result: evaluateOperand(ifExpr, ctx) ? evaluateOperand(thenExpr, ctx) : evaluateOperand(elseExpr, ctx),
      };
    }

    throw new Error(`[expressions] $cond requires an array of 3 arguments or an if/then/else object`);
  }

  if (op === '$ifNull') {
    const args = expr[op];
    if (typeOf(args) !== 'array')
      throw new Error(`[expressions] $ifNull requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    for (const arg of args) {
      const value = evaluateOperand(arg, ctx);
      if (value != null) return { handled: true, result: value };
    }
    return { handled: true, result: null };
  }

  if (op === '$switch') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $switch requires an object argument`);
    const branches = spec.branches || [];
    for (const br of branches) {
      if (evaluateOperand(br.case, ctx)) return { handled: true, result: evaluateOperand(br.then, ctx) };
    }
    if (spec.default !== undefined) return { handled: true, result: evaluateOperand(spec.default, ctx) };
    throw new Error(`[expressions] $switch could not find a matching branch`);
  }

  return undefined;
};

const convertNumeric = (value, target) => {
  if (value == null) return null;
  if (typeOf(value) === 'boolean') return value ? 1 : 0;
  if (typeOf(value) === 'number') {
    if (!Number.isFinite(value)) throw new Error(`[expressions] cannot convert ${value} to ${target}`);
    return target === 'int' ? Math.trunc(value) : value;
  }
  if (typeOf(value) === 'string') {
    const text = value.trim();
    const valid = target === 'int' ? /^[+-]?\d+$/.test(text) : text !== '';
    const number = valid ? Number(text) : NaN;
    if (!Number.isFinite(number)) throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to ${target}`);
    return target === 'int' ? Math.trunc(number) : number;
  }
  throw new Error(`[expressions] cannot convert value to ${target}`);
};

const handleTypeConversion = (op, expr, ctx) => {
  if (op === '$toString') {
    const value = evaluateOperand(expr[op], ctx);
    return { handled: true, result: value == null ? null : String(value) };
  }

  if (op === '$toInt') {
    const value = evaluateOperand(expr[op], ctx);
    return { handled: true, result: convertNumeric(value, 'int') };
  }

  if (op === '$toDouble') {
    const value = evaluateOperand(expr[op], ctx);
    return { handled: true, result: convertNumeric(value, 'double') };
  }

  if (op === '$toDate') {
    const v = evaluateOperand(expr[op], ctx);
    const d = new Date(v);
    if (isNaN(d.getTime())) throw new Error(`[expressions] cannot convert ${JSON.stringify(v)} to date`);
    return { handled: true, result: d };
  }

  return undefined;
};

const handleStringHelpers = (op, expr, ctx) => {
  if (op === '$concat') {
    const parts = expr[op];
    if (typeOf(parts) !== 'array') throw new Error(`[expressions] $concat requires an array of operands`);
    const values = parts.map((p) => evaluateOperand(p, ctx));
    if (values.some((v) => v == null)) return { handled: true, result: null };
    return { handled: true, result: values.join('') };
  }

  if (op === '$toLower') {
    const v = evaluateOperand(expr[op], ctx);
    return { handled: true, result: v == null ? '' : String(v).toLowerCase() };
  }

  if (op === '$toUpper') {
    const v = evaluateOperand(expr[op], ctx);
    return { handled: true, result: v == null ? '' : String(v).toUpperCase() };
  }

  if (op === '$substr') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_SUBSTR_ARGS)
      throw new Error(`[expressions] $substr requires an array of at least ${MIN_SUBSTR_ARGS} arguments`);
    const str = String(evaluateOperand(args[0], ctx));
    const start = Number(evaluateOperand(args[1], ctx)) || DEFAULT_INDEX;
    const len = Number(evaluateOperand(args[2], ctx)) || DEFAULT_INDEX;
    return { handled: true, result: str.substr(start, len) };
  }

  if (op === '$substrCP') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_SUBSTR_ARGS)
      throw new Error(`[expressions] $substrCP requires an array of at least ${MIN_SUBSTR_ARGS} arguments`);
    const chars = Array.from(String(evaluateOperand(args[0], ctx)));
    const start = Number(evaluateOperand(args[1], ctx)) || DEFAULT_INDEX;
    const len = Number(evaluateOperand(args[2], ctx)) || DEFAULT_INDEX;
    return { handled: true, result: chars.slice(start, start + len).join('') };
  }

  return undefined;
};

const evaluateExpression = (expr, ctx) => {
  if (expr == null) return expr;
  if (typeOf(expr) === 'array') return expr.map((item) => evaluateExpression(item, ctx));
  if (typeOf(expr) !== 'object') return expr;

  const keys = Object.keys(expr);
  if (keys.length === 0) return {};

  const op = keys[0];

  if (op.startsWith('$') && keys.length > 1) {
    throw new Error(`[expressions] invalid expression: ${op} must be the only key`);
  }

  const handlers = [
    handleLogical,
    handleArithmetic,
    handleComparison,
    handleArrayMembership,
    handleStringOperators,
    handleArrayOperators,
    handleDateOperators,
    handleConditional,
    handleTypeConversion,
    handleStringHelpers,
  ];

  for (const h of handlers) {
    const res = h(op, expr, ctx);
    if (res !== undefined) return res.handled ? res.result : res;
  }

  if (op.startsWith('$')) {
    throw new Error(`[expressions] unknown operator: ${op}`);
  }

  const out = {};
  for (const [k, v] of Object.entries(expr)) {
    out[k] = evaluateOperand(v, ctx);
  }
  return out;
};

export { evaluateExpression, evaluateOperand };
