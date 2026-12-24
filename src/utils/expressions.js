import { deepEqual, objValueResolve, setOwnProperty, sortDocuments } from './object.js';
import { typeOf } from './typeOf.js';
import { bsonCompare } from './compare.js';

const MIN_OPERAND_COUNT = 2;
const MIN_SUBSTR_ARGS = 3;
// MongoDB bounds $range by memory, not element count (evaluate_math.cpp):
// internalQueryMaxRangeBytes defaults to 100MB, and a generated array of JS
// numbers costs 8 bytes per element.
const MAX_RANGE_BYTES = 100 * 1024 * 1024;

const rootDocument = (ctx) => {
  if (!('__vars' in ctx)) return ctx;
  const doc = { ...ctx };
  delete doc.__vars;
  return doc;
};

const parseDate = (value) => new Date(value);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad2 = (n) => String(n).padStart(2, '0');

// Day of year, 1-based, in UTC.
const dayOfYear = (date) =>
  Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86400000) + 1;

// Week of year as in strftime "%U": weeks start on Sunday, week 1 begins with the first Sunday.
const weekOfYear = (date) => Math.floor((dayOfYear(date) - 1 + 7 - date.getUTCDay()) / 7);

// The Thursday of the ISO 8601 week containing the date.
const isoThursday = (date) => {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  return d;
};

const isoWeekYear = (date) => isoThursday(date).getUTCFullYear();

const isoWeek = (date) => {
  const year = isoWeekYear(date);
  const first = isoThursday(new Date(Date.UTC(year, 0, 4)));
  return 1 + Math.round((isoThursday(date) - first) / (7 * 86400000));
};

const formatDateString = (date, format) =>
  format.replace(/%(.)/g, (_, spec) => {
    switch (spec) {
      case 'Y':
        return String(date.getUTCFullYear()).padStart(4, '0');
      case 'G':
        return String(isoWeekYear(date)).padStart(4, '0');
      case 'm':
        return pad2(date.getUTCMonth() + 1);
      case 'd':
        return pad2(date.getUTCDate());
      case 'H':
        return pad2(date.getUTCHours());
      case 'M':
        return pad2(date.getUTCMinutes());
      case 'S':
        return pad2(date.getUTCSeconds());
      case 'L':
        return String(date.getUTCMilliseconds()).padStart(3, '0');
      case 'j':
        return String(dayOfYear(date)).padStart(3, '0');
      case 'w':
        return String(date.getUTCDay() + 1);
      case 'u':
        return String(((date.getUTCDay() + 6) % 7) + 1);
      case 'U':
        return pad2(weekOfYear(date));
      case 'V':
        return pad2(isoWeek(date));
      case 'b':
        return MONTHS[date.getUTCMonth()].slice(0, 3);
      case 'B':
        return MONTHS[date.getUTCMonth()];
      case 'z':
        return '+0000';
      case 'Z':
        return '0';
      case '%':
        return '%';
      default:
        throw new Error(`[expressions] $dateToString: unknown format specifier %${spec}`);
    }
  });

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// Lenient Date parsing rolls 2017-02-30 over to March 2: reject such strings upfront.
const isoDateOutOfRange = (value) => {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month);
};

const parseDateString = (value) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    // ISO input: a date-only or offset-less date-time is interpreted as UTC, as MongoDB does.
    // Validate the calendar date first: lenient parsing rolls 2017-02-30 over to March 2.
    if (isoDateOutOfRange(value)) {
      throw new Error(`[expressions] $dateFromString: "${value}" is out of range`);
    }
    if (/Z$/i.test(value) || /[+-]\d{2}:?\d{2}$/.test(value)) return new Date(value);
    return new Date(value.length === 10 ? `${value}T00:00:00Z` : `${value}Z`);
  }
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) throw new Error(`[expressions] $dateFromString: cannot parse "${value}"`);
  // Date-only English forms resolve to UTC midnight.
  if (!/\d{1,2}:\d{2}/.test(value)) return new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
  return parsed;
};

const parseDateWithFormat = (value, format) => {
  const specs = {
    Y: '(\\d{4})',
    G: '(\\d{4})',
    m: '(\\d{2})',
    d: '(\\d{2})',
    H: '(\\d{2})',
    M: '(\\d{2})',
    S: '(\\d{2})',
    L: '(\\d{3})',
    b: '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)',
    B: '(january|february|march|april|may|june|july|august|september|october|november|december)',
    j: '(\\d{1,3})',
    w: '(\\d)',
    u: '(\\d)',
    U: '(\\d{2})',
    V: '(\\d{2})',
    z: '([+-]\\d{4}|Z)',
    Z: '([+-]?\\d{1,4})',
  };
  const groups = [];
  let pattern = '';
  for (let i = 0; i < format.length; i++) {
    if (format[i] !== '%') {
      pattern += /[\\^$*+?.()|[\]{}-]/.test(format[i]) ? `\\${format[i]}` : format[i];
      continue;
    }
    const spec = format[++i];
    if (spec === '%') {
      pattern += '%';
      continue;
    }
    if (!(spec in specs)) throw new Error(`[expressions] $dateFromString: unsupported format specifier %${spec}`);
    groups.push(spec);
    pattern += specs[spec];
  }
  const match = new RegExp(`^${pattern}$`, 'i').exec(value);
  if (!match) throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
  const parts = { Y: 1970, m: 1, d: 1, H: 0, M: 0, S: 0, L: 0 };
  let dayOfYear = null;
  let offsetMinutes = 0;
  let isoYear = null;
  let isoWeek = null;
  let isoDow = null;
  groups.forEach((spec, i) => {
    const raw = match[i + 1];
    if (spec === 'b' || spec === 'B') {
      parts.m = MONTHS.findIndex((m) => m.toLowerCase().startsWith(raw.toLowerCase())) + 1;
    } else if (spec === 'j') {
      dayOfYear = Number(raw);
    } else if (spec === 'z') {
      // The engine is UTC-only: a nonzero offset still shifts the parsed time.
      const sign = raw[0] === '-' ? -1 : 1;
      offsetMinutes = sign * (Number(raw.slice(1, 3)) * 60 + Number(raw.slice(3)));
    } else if (spec === 'Z') {
      offsetMinutes = Number(raw) || 0;
    } else if (spec === 'w') {
      // Parsed and range-validated like MongoDB, but not used to compute the date.
      if (Number(raw) < 1 || Number(raw) > 7) {
        throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
      }
    } else if (spec === 'u') {
      if (Number(raw) < 1 || Number(raw) > 7) {
        throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
      }
      isoDow = Number(raw);
    } else if (spec === 'U') {
      if (Number(raw) < 0 || Number(raw) > 53) {
        throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
      }
    } else if (spec === 'V') {
      if (Number(raw) < 1 || Number(raw) > 53) {
        throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
      }
      isoWeek = Number(raw);
    } else if (spec === 'G') {
      isoYear = Number(raw);
    } else {
      parts[spec] = Number(raw);
    }
  });
  // Mixing of ISO week dates and natural dates is rejected, like timelib does.
  const seen = new Set(groups);
  const naturalY = seen.has('Y');
  const naturalMD = seen.has('m') || seen.has('d') || seen.has('b') || seen.has('B') || seen.has('j');
  if ((naturalY && (isoYear != null || isoWeek != null || isoDow != null)) || (isoYear != null && naturalMD)) {
    throw new Error(`[expressions] $dateFromString: Mixing of ISO dates with natural dates is not allowed`);
  }
  if (isoYear != null) {
    // A missing %V/%u defaults to week 1, day 1. The Monday of ISO week 1 is the
    // Monday of the week containing January 4th, which can land in the previous
    // calendar year.
    const week = isoWeek != null ? isoWeek : 1;
    const dow = isoDow != null ? isoDow : 1;
    const jan4 = new Date(0);
    jan4.setUTCFullYear(isoYear, 0, 4);
    const week1Monday = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 86400000;
    const dateMs = week1Monday + ((week - 1) * 7 + (dow - 1)) * 86400000;
    return new Date(dateMs + parts.H * 3600000 + parts.M * 60000 + parts.S * 1000 + parts.L - offsetMinutes * 60000);
  }
  if (dayOfYear != null) {
    // A day-of-year specifier replaces the month/day fields, like MongoDB.
    const leap = (parts.Y % 4 === 0 && parts.Y % 100 !== 0) || parts.Y % 400 === 0;
    if (dayOfYear < 1 || dayOfYear > (leap ? 366 : 365)) {
      throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
    }
    let month = 1;
    let day = dayOfYear;
    while (day > daysInMonth(parts.Y, month)) {
      day -= daysInMonth(parts.Y, month);
      month++;
    }
    parts.m = month;
    parts.d = day;
  }
  if (parts.m < 1 || parts.m > 12 || parts.d < 1 || parts.d > daysInMonth(parts.Y, parts.m) || parts.H > 23 || parts.M > 59 || parts.S > 60)
    throw new Error(`[expressions] $dateFromString: "${value}" does not match the format "${format}"`);
  return new Date(Date.UTC(parts.Y, parts.m - 1, parts.d, parts.H, parts.M, parts.S, parts.L) - offsetMinutes * 60000);
};

const utf8Bytes = (str) => {
  const bytes = [];
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
};

const localScope = (ctx, extraVars) => {
  const localCtx = Object.assign({}, ctx);
  localCtx.__vars = Object.assign({}, ctx && ctx.__vars ? ctx.__vars : {}, extraVars);
  return localCtx;
};

const evaluateOperand = (operand, ctx) => {
  if (operand instanceof Date) {
    return operand;
  }

  if (typeOf(operand) === 'string') {
    if (operand.startsWith('$$')) {
      const [name, ...path] = operand.slice(2).split('.');
      let value;
      if (name === 'ROOT' || name === 'CURRENT') {
        value = ctx && typeOf(ctx) === 'object' ? rootDocument(ctx) : undefined;
      } else if (name === 'NOW' || name === 'CLUSTER_TIME') {
        value = new Date();
      } else if (name === 'REMOVE') {
        value = undefined;
      } else {
        value = ctx && ctx.__vars ? ctx.__vars[name] : undefined;
      }
      if (path.length === 0) return value;
      return value == null ? undefined : objValueResolve(value, path.join('.'));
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
      ? { result: arr.every((e) => Boolean(evaluateExpression(e, ctx))) }
      : { result: arr.some((e) => Boolean(evaluateExpression(e, ctx))) };
  }

  if (op === '$not') {
    return { result: !Boolean(evaluateExpression(expr[op], ctx)) };
  }

  return undefined;
};

const handleArithmetic = (op, expr, ctx) => {
  const ops = ['$add', '$subtract', '$multiply', '$divide', '$mod'];
  if (!ops.includes(op)) return undefined;

  const operands = expr[op];
  if (typeOf(operands) !== 'array' || operands.length < MIN_OPERAND_COUNT)
    throw new Error(`[expressions] ${op} requires an array of at least ${MIN_OPERAND_COUNT} operands`);

  const values = operands.map((operand) => evaluateOperand(operand, ctx));
  if (values.some((v) => v == null)) return { result: null };
  const leftValue = values[0];
  const rightValue = values[1];

  switch (op) {
    case '$add': {
      const dates = values.filter((v) => typeOf(v) === 'date');
      if (dates.length > 1) throw new Error(`[expressions] only one date allowed in an $add expression`);
      for (const v of values) {
        if (typeOf(v) !== 'number' && typeOf(v) !== 'date')
          throw new Error(`[expressions] $add only supports numeric or date types, not ${typeOf(v)}`);
      }
      if (dates.length === 1)
        return { result: new Date(dates[0].getTime() + values.reduce((t, v) => (typeOf(v) === 'number' ? t + v : t), 0)) };
      return { result: values.reduce((total, value) => total + value, 0) };
    }
    case '$subtract': {
      if (typeOf(leftValue) === 'number' && typeOf(rightValue) === 'date')
        throw new Error(`[expressions] can't subtract a date from a number`);
      if (typeOf(leftValue) === 'date' && typeOf(rightValue) === 'number')
        return { result: new Date(leftValue.getTime() - rightValue) };
      if (typeOf(leftValue) === 'date' && typeOf(rightValue) === 'date')
        return { result: leftValue.getTime() - rightValue.getTime() };
      if (typeOf(leftValue) !== 'number' || typeOf(rightValue) !== 'number')
        throw new Error(`[expressions] can't $subtract ${typeOf(rightValue)} from ${typeOf(leftValue)}`);
      return { result: leftValue - rightValue };
    }
    case '$multiply': {
      for (const v of values) {
        if (typeOf(v) !== 'number') throw new Error(`[expressions] $multiply only supports numeric types, not ${typeOf(v)}`);
      }
      return { result: values.reduce((total, value) => total * value, 1) };
    }
    case '$divide': {
      if (typeOf(leftValue) !== 'number' || typeOf(rightValue) !== 'number')
        throw new Error(`[expressions] $divide only supports numeric types`);
      if (rightValue === 0) throw new Error(`[expressions] can't $divide by zero`);
      return { result: leftValue / rightValue };
    }
    case '$mod': {
      if (typeOf(leftValue) !== 'number' || typeOf(rightValue) !== 'number')
        throw new Error(`[expressions] $mod only supports numeric types`);
      if (rightValue === 0) throw new Error(`[expressions] can't $mod by zero`);
      return { result: leftValue % rightValue };
    }
  }
};

const handleMathExtras = (op, expr, ctx) => {
  const numericOperand = (op, value) => {
    if (typeOf(value) !== 'number')
      throw new Error(`[expressions] ${op} only supports numeric types, not ${typeOf(value)}`);
    return value;
  };

  if (op === '$abs') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    if (typeOf(value) !== 'number') throw new Error(`[expressions] $abs requires a numeric argument`);
    return { result: Math.abs(value) };
  }

  if (op === '$floor' || op === '$ceil') {
    const operands = typeOf(expr[op]) === 'array' ? expr[op] : [expr[op]];
    if (operands.length !== 1) throw new Error(`[expressions] ${op} requires exactly 1 operand`);
    const value = evaluateOperand(operands[0], ctx);
    if (value == null) return { result: null };
    numericOperand(op, value);
    return { result: op === '$floor' ? Math.floor(value) : Math.ceil(value) };
  }

  if (op === '$exp') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    return { result: Math.exp(numericOperand('$exp', value)) };
  }

  if (op === '$sqrt') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    numericOperand('$sqrt', value);
    if (value < 0) throw new Error(`[expressions] $sqrt's argument must be greater than or equal to 0, but is ${value}`);
    return { result: Math.sqrt(value) };
  }

  if (op === '$ln') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    numericOperand('$ln', value);
    if (value <= 0) throw new Error(`[expressions] $ln's argument must be a positive number, but is ${value}`);
    return { result: Math.log(value) };
  }

  if (op === '$log10') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    numericOperand('$log10', value);
    if (value < 0) throw new Error(`[expressions] $log10's argument must be a non-negative number, but is ${value}`);
    return { result: Math.log10(value) };
  }

  if (op === '$rand') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object' || Array.isArray(spec) || Object.keys(spec).length > 0)
      throw new Error(`[expressions] $rand does not accept arguments`);
    return { result: Math.random() };
  }

  if (op === '$pow') {
    const operands = expr[op];
    if (typeOf(operands) !== 'array' || operands.length !== 2)
      throw new Error(`[expressions] $pow requires an array of exactly 2 operands`);
    const [base, exponent] = operands.map((operand) => evaluateOperand(operand, ctx));
    if (base == null || exponent == null) return { result: null };
    numericOperand('$pow', base);
    numericOperand('$pow', exponent);
    if (Number.isNaN(base) || Number.isNaN(exponent)) return { result: NaN };
    if (base === 0 && exponent < 0) throw new Error(`[expressions] $pow cannot raise 0 to a negative exponent`);
    return { result: Math.pow(base, exponent) };
  }

  if (op === '$log') {
    const operands = expr[op];
    if (typeOf(operands) !== 'array' || operands.length !== 2)
      throw new Error(`[expressions] $log requires an array of exactly 2 operands`);
    const [value, base] = operands.map((operand) => evaluateOperand(operand, ctx));
    if (value == null || base == null) return { result: null };
    numericOperand('$log', value);
    numericOperand('$log', base);
    if (value <= 0) throw new Error(`[expressions] $log's argument must be a positive number, but is ${value}`);
    if (base <= 0) throw new Error(`[expressions] $log's base must be a positive number, but is ${base}`);
    return { result: Math.log(value) / Math.log(base) };
  }

  if (op === '$round' || op === '$trunc') {
    const operands = typeOf(expr[op]) === 'array' ? expr[op] : [expr[op]];
    if (operands.length < 1 || operands.length > 2)
      throw new Error(`[expressions] ${op} requires 1 or 2 operands`);
    const value = evaluateOperand(operands[0], ctx);
    if (value == null) return { result: null };
    numericOperand(op, value);
    let place = 0;
    if (operands.length === 2) {
      place = evaluateOperand(operands[1], ctx);
      if (typeOf(place) !== 'number' || !Number.isInteger(place) || place <= -20 || place >= 100)
        throw new Error(`[expressions] ${op}'s second argument must resolve to an integer between -20 and 100`);
    }
    if (Number.isNaN(value)) return { result: NaN };
    const scale = 10 ** place;
    const x = value * scale;
    if (op === '$round') {
      const floor = Math.floor(x);
      const diff = x - floor;
      const rounded = diff > 0.5 ? floor + 1 : diff < 0.5 ? floor : floor % 2 === 0 ? floor : floor + 1;
      return { result: rounded / scale };
    }
    return { result: Math.trunc(x) / scale };
  }

  return undefined;
};

const handleBitwise = (op, expr, ctx) => {
  if (op === '$bitAnd' || op === '$bitOr' || op === '$bitXor') {
    const values = evaluateOperand(expr[op], ctx);
    if (!Array.isArray(values)) throw new Error(`[expressions] ${op} requires an array of integers`);
    if (values.some((v) => v == null)) return { result: null };
    for (const v of values) {
      if (typeOf(v) !== 'number' || !Number.isInteger(v))
        throw new Error(`[expressions] ${op} only supports integer values, not ${typeOf(v)}`);
    }
    // Identities: empty $bitAnd → -1, empty $bitOr/$bitXor → 0, as in MongoDB.
    return {
      result: values.reduce((acc, v) =>
        op === '$bitAnd' ? acc & v : op === '$bitOr' ? acc | v : acc ^ v, op === '$bitAnd' ? -1 : 0),
    };
  }

  if (op === '$bitNot') {
    const operands = typeOf(expr[op]) === 'array' ? expr[op] : [expr[op]];
    if (operands.length !== 1) throw new Error(`[expressions] $bitNot requires exactly 1 operand`);
    const value = evaluateOperand(operands[0], ctx);
    if (value == null) return { result: null };
    if (typeOf(value) !== 'number' || !Number.isInteger(value))
      throw new Error(`[expressions] $bitNot requires an integer value`);
    return { result: ~value };
  }

  return undefined;
};

const handleSetOperators = (op, expr, ctx) => {
  if (op === '$anyElementTrue' || op === '$allElementsTrue') {
    const operands = typeOf(expr[op]) === 'array' ? expr[op] : [expr[op]];
    if (operands.length !== 1) throw new Error(`[expressions] ${op} requires exactly 1 operand`);
    const value = evaluateOperand(operands[0], ctx);
    if (typeOf(value) !== 'array')
      throw new Error(`[expressions] ${op}'s argument must be an array, but is ${typeOf(value === undefined ? null : value)}`);
    // MongoDB boolean coercion: false, 0, null and undefined elements are falsy.
    const falsy = (el) => el == null || el === false || el === 0;
    return {
      result: op === '$anyElementTrue' ? value.some((el) => !falsy(el)) : value.every((el) => !falsy(el)),
    };
  }

  const ops = ['$setUnion', '$setEquals', '$setIntersection', '$setDifference', '$setIsSubset'];
  if (!ops.includes(op)) return undefined;

  const operands = expr[op];
  if (typeOf(operands) !== 'array') throw new Error(`[expressions] ${op} requires an array of operands`);
  if ((op === '$setUnion' || op === '$setEquals') && operands.length < 2)
    throw new Error(`[expressions] ${op} requires at least 2 operands`);
  if ((op === '$setDifference' || op === '$setIsSubset') && operands.length !== 2)
    throw new Error(`[expressions] ${op} requires exactly 2 operands`);

  const values = operands.map((operand) => evaluateOperand(operand, ctx));
  // $setIsSubset throws on nullish operands; the other set operators return null, as in MongoDB.
  if (op !== '$setIsSubset' && values.some((v) => v == null)) return { result: null };
  for (let i = 0; i < values.length; i++) {
    if (typeOf(values[i]) !== 'array') {
      if (op === '$setIsSubset')
        throw new Error(
          `[expressions] both operands of $setIsSubset must be arrays. ${i === 0 ? 'First' : 'Second'} argument is of type: ${typeOf(values[i] === undefined ? null : values[i])}`,
        );
      throw new Error(`[expressions] all operands of ${op} must be arrays. One argument is of type: ${typeOf(values[i])}`);
    }
  }

  const contains = (arr, el) => arr.some((other) => deepEqual(other, el));

  if (op === '$setUnion') {
    const out = [];
    for (const arr of values) {
      for (const el of arr) if (!contains(out, el)) out.push(el);
    }
    return { result: out };
  }
  if (op === '$setDifference') {
    const out = [];
    for (const el of values[0]) if (!contains(values[1], el) && !contains(out, el)) out.push(el);
    return { result: out };
  }
  if (op === '$setIntersection') {
    if (values.length === 0) return { result: [] };
    const [first, ...rest] = values;
    const out = [];
    for (const el of first) if (!contains(out, el) && rest.every((arr) => contains(arr, el))) out.push(el);
    return { result: out };
  }
  if (op === '$setIsSubset') {
    return { result: values[0].every((el) => contains(values[1], el)) };
  }
  // $setEquals: same distinct elements, order and duplicates ignored.
  const distinct = (arr) => arr.filter((el, i) => !contains(arr.slice(0, i), el));
  const first = distinct(values[0]);
  return {
    result: values.every((arr) => {
      const other = distinct(arr);
      return first.length === other.length && first.every((el) => contains(other, el));
    }),
  };
};

const handleComparison = (op, expr, ctx) => {
  const ops = ['$lt', '$lte', '$gt', '$gte', '$eq', '$ne'];
  if (!ops.includes(op)) return undefined;

  const operands = expr[op];
  if (typeOf(operands) !== 'array' || operands.length !== 2)
    throw new Error(`[expressions] ${op} requires an array of exactly 2 operands`);

  // A missing field resolves to undefined; MongoDB compares it as null.
  const resolve = (value) => (value === undefined ? null : value);
  const leftValue = resolve(evaluateOperand(operands[0], ctx));
  const rightValue = resolve(evaluateOperand(operands[1], ctx));

  switch (op) {
    case '$lt':
      return { result: bsonCompare(leftValue, rightValue) < 0 };
    case '$lte':
      return { result: bsonCompare(leftValue, rightValue) <= 0 };
    case '$gt':
      return { result: bsonCompare(leftValue, rightValue) > 0 };
    case '$gte':
      return { result: bsonCompare(leftValue, rightValue) >= 0 };
    case '$eq':
      return { result: deepEqual(leftValue, rightValue) };
    case '$ne':
      return { result: !deepEqual(leftValue, rightValue) };
  }
};

const handleArrayMembership = (op, expr, ctx) => {
  if (op !== '$in') return undefined;
  const operands = expr[op];
  if (typeOf(operands) !== 'array' || operands.length < MIN_OPERAND_COUNT)
    throw new Error(`[expressions] $in requires an array of at least ${MIN_OPERAND_COUNT} operands`);
  const value = evaluateOperand(operands[0], ctx);
  const list = evaluateOperand(operands[1], ctx);
  if (typeOf(list) !== 'array') throw new Error(`[expressions] $in requires an array as the second argument`);
  return { result: list.some((el) => deepEqual(el, value)) };
};

// "/pattern/flags" string form, or null when the value is not in that shape.
// Empty inline flags fall back to the given options; both given together is an error.
const regexFromString = (value, options, op) => {
  if (!value.startsWith('/') || value.lastIndexOf('/') <= 0) return null;
  const lastSlash = value.lastIndexOf('/');
  const source = value.slice(1, lastSlash);
  const inlineFlags = value.slice(lastSlash + 1);
  if (inlineFlags === '') return new RegExp(source, options);
  if (options !== undefined)
    throw new Error(`[expressions] ${op} options cannot be specified in both the regex and the options field`);
  return new RegExp(source, inlineFlags);
};

const handleStringOperators = (op, expr, ctx) => {
  if (op === '$strLenCP') {
    const val = evaluateOperand(expr[op], ctx);
    if (typeOf(val) !== 'string') throw new Error(`[expressions] $strLenCP requires a string argument`);
    return { result: Array.from(val).length };
  }

  if (op === '$strLenBytes') {
    const val = evaluateOperand(expr[op], ctx);
    if (typeOf(val) !== 'string') throw new Error(`[expressions] $strLenBytes requires a string argument`);
    return { result: utf8Bytes(val).length };
  }

  if (op === '$indexOfCP') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT || args.length > 4)
      throw new Error(`[expressions] $indexOfCP requires an array of 2 to 4 operands`);
    const sourceString = evaluateOperand(args[0], ctx);
    // A nullish string yields null, like MongoDB; other non-strings throw.
    if (sourceString == null) return { result: null };
    if (typeOf(sourceString) !== 'string') throw new Error(`[expressions] $indexOfCP requires a string argument`);
    const substring = evaluateOperand(args[1], ctx);
    if (typeOf(substring) !== 'string') throw new Error(`[expressions] $indexOfCP requires a string argument`);
    let start = 0;
    let end = sourceString.length;
    if (args.length > 2) {
      start = evaluateOperand(args[2], ctx);
      if (typeOf(start) !== 'number' || !Number.isInteger(start) || start < 0) {
        throw new Error(`[expressions] $indexOfCP requires a non-negative integer start`);
      }
      if (args.length > 3) {
        end = evaluateOperand(args[3], ctx);
        if (typeOf(end) !== 'number' || !Number.isInteger(end) || end < 0) {
          throw new Error(`[expressions] $indexOfCP requires a non-negative integer end`);
        }
      }
    }
    if (start > end) return { result: -1 };
    return { result: sourceString.slice(0, end).indexOf(substring, start) };
  }

  if (op === '$indexOfBytes') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT || args.length > 4)
      throw new Error(`[expressions] $indexOfBytes requires an array of 2 to 4 operands`);
    const sourceString = evaluateOperand(args[0], ctx);
    if (sourceString == null) return { result: null };
    if (typeOf(sourceString) !== 'string') throw new Error(`[expressions] $indexOfBytes requires a string argument`);
    const substring = evaluateOperand(args[1], ctx);
    if (typeOf(substring) !== 'string') throw new Error(`[expressions] $indexOfBytes requires a string argument`);
    const source = utf8Bytes(sourceString);
    const sub = utf8Bytes(substring);
    let start = 0;
    let end = source.length;
    if (args.length > 2) {
      start = evaluateOperand(args[2], ctx);
      if (!Number.isInteger(start)) throw new Error(`[expressions] $indexOfBytes requires an integer start index`);
      if (args.length > 3) {
        end = evaluateOperand(args[3], ctx);
        if (!Number.isInteger(end)) throw new Error(`[expressions] $indexOfBytes requires an integer end index`);
      }
    }
    if (start < 0 || start > end) return { result: -1 };
    for (let i = start; i + sub.length <= end; i++) {
      if (sub.every((b, j) => source[i + j] === b)) return { result: i };
    }
    return { result: -1 };
  }

  if (op === '$split') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT)
      throw new Error(`[expressions] $split requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    const sourceString = evaluateOperand(args[0], ctx);
    const delim = evaluateOperand(args[1], ctx);
    if (sourceString == null || delim == null) return { result: null };
    if (typeOf(delim) !== 'string' || delim === '')
      throw new Error(`[expressions] $split requires a non-empty separator`);
    return { result: String(sourceString).split(delim) };
  }

  if (op === '$replaceOne' || op === '$replaceAll') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] ${op} requires an object argument`);
    if (spec.input === undefined || spec.find === undefined || spec.replacement === undefined)
      throw new Error(`[expressions] ${op} requires input, find and replacement fields`);
    const input = evaluateOperand(spec.input, ctx);
    const replacement = evaluateOperand(spec.replacement, ctx);
    // A regex literal in the spec would be evaluated as an expression object, so take it before evaluation.
    const find = spec.find instanceof RegExp ? spec.find : evaluateOperand(spec.find, ctx);
    if (input != null && typeOf(input) !== 'string')
      throw new Error(`[expressions] ${op} requires string arguments`);
    if (replacement != null && typeOf(replacement) !== 'string')
      throw new Error(`[expressions] ${op} requires string arguments`);
    if (find != null && typeOf(find) !== 'string' && !(find instanceof RegExp))
      throw new Error(`[expressions] ${op} requires string arguments`);
    if (input == null || find == null || replacement == null) return { result: null };
    // MongoDB does not interpret $-sequences in the replacement string.
    const put = () => replacement;
    let result;
    if (find instanceof RegExp) {
      if (op === '$replaceAll') {
        result = input.replace(new RegExp(find.source, find.flags.includes('g') ? find.flags : `${find.flags}g`), put);
      } else {
        const match = new RegExp(find.source, find.flags).exec(input);
        result = match ? input.slice(0, match.index) + replacement + input.slice(match.index + match[0].length) : input;
      }
    } else if (find === '') {
      // Empty find matches at every position, as in MongoDB: ".." with "abc" -> "abc.abc.abc".
      const chars = Array.from(input);
      result = chars.length === 0 ? replacement : replacement + chars.join(replacement) + replacement;
    } else if (op === '$replaceOne') {
      const idx = input.indexOf(find);
      result = idx === -1 ? input : input.slice(0, idx) + replacement + input.slice(idx + find.length);
    } else {
      result = input.split(find).join(replacement);
    }
    return { result };
  }

  if (op === '$regexMatch') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $regexMatch requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    if (typeOf(input) !== 'string') throw new Error(`[expressions] $regexMatch requires a string input`);
    const options = spec.options !== undefined ? String(evaluateOperand(spec.options, ctx)) : undefined;
    const pattern = spec.regex instanceof RegExp ? spec.regex : new RegExp(evaluateOperand(spec.regex, ctx), options);
    return { result: pattern.test(input) };
  }

  if (op === '$regexFind' || op === '$regexFindAll') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] ${op} requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    if (input == null) return { result: null };
    if (typeOf(input) !== 'string') throw new Error(`[expressions] ${op} requires a string input`);
    const options = spec.options !== undefined ? String(evaluateOperand(spec.options, ctx)) : undefined;
    let pattern;
    if (spec.regex instanceof RegExp) {
      if (options !== undefined)
        throw new Error(`[expressions] ${op} options cannot be specified in both the regex and the options field`);
      pattern = spec.regex;
    } else {
      const regexOperand = evaluateOperand(spec.regex, ctx);
      if (typeOf(regexOperand) !== 'string')
        throw new Error(`[expressions] ${op} requires a string or regex pattern`);
      pattern = regexFromString(regexOperand, options, op) ?? new RegExp(regexOperand, options);
    }
    const toResult = (match) => ({
      match: match[0],
      idx: Array.from(input.slice(0, match.index)).length,
      captures: match.slice(1).map((c) => (c === undefined ? null : c)),
    });
    if (op === '$regexFind') {
      // Fresh clone: exec on a regex with g/y flags mutates lastIndex; the caller's pattern must stay stateless.
      const match = new RegExp(pattern.source, pattern.flags).exec(input);
      return { result: match ? toResult(match) : null };
    }
    // matchAll requires the global flag (duplicates are invalid).
    return { result: Array.from(input.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)), toResult) };
  }

  return undefined;
};

const handleArrayOperators = (op, expr, ctx) => {
  if (op === '$size') {
    const val = evaluateOperand(expr[op], ctx);
    if (typeOf(val) !== 'array') throw new Error(`[expressions] $size requires an array argument`);
    return { result: val.length };
  }

  if (op === '$arrayElemAt') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_OPERAND_COUNT)
      throw new Error(`[expressions] $arrayElemAt requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    const arr = evaluateOperand(args[0], ctx);
    const index = Number(evaluateOperand(args[1], ctx));
    if (arr == null) return { result: null };
    if (typeOf(arr) !== 'array') throw new Error(`[expressions] $arrayElemAt requires an array argument`);
    return { result: index < 0 ? arr[arr.length + index] : arr[index] };
  }

  if (op === '$filter') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $filter requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    // A nullish input yields null, like MongoDB.
    if (input == null) return { result: null };
    if (typeOf(input) !== 'array') throw new Error(`[expressions] $filter requires an array input`);
    const as = spec.as || 'this';
    const cond = spec.cond;
    // An explicitly null limit means no limit; otherwise it must be a positive integer.
    let limit = Infinity;
    if (spec.limit !== undefined) {
      const limitValue = evaluateOperand(spec.limit, ctx);
      if (limitValue !== null && limitValue !== undefined) {
        if (typeOf(limitValue) !== 'number' || !Number.isInteger(limitValue) || limitValue < 1) {
          throw new Error(`[expressions] $filter limit must resolve to a positive integer`);
        }
        limit = limitValue;
      }
    }
    return {
      result: input
        .filter((el, i) => Boolean(evaluateExpression(cond, localScope(ctx, { [as]: el, index: i }))))
        .slice(0, limit),
    };
  }

  if (op === '$map') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $map requires an object argument`);
    const input = evaluateOperand(spec.input, ctx);
    // A nullish input yields null, like MongoDB.
    if (input == null) return { result: null };
    if (typeOf(input) !== 'array') throw new Error(`[expressions] $map requires an array input`);
    const as = spec.as || 'this';
    const inExpr = spec.in;
    return {
      result: input.map((el, i) => evaluateExpression(inExpr, localScope(ctx, { [as]: el, index: i }))),
    };
  }

  if (op === '$reduce') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $reduce requires an object argument`);
    if (spec.initialValue === undefined) throw new Error(`[expressions] $reduce requires an initialValue field`);
    const input = evaluateOperand(spec.input, ctx);
    // A nullish input yields null, like MongoDB.
    if (input == null) return { result: null };
    if (typeOf(input) !== 'array') throw new Error(`[expressions] $reduce requires an array input`);
    const inExpr = spec.in;
    const initial = evaluateOperand(spec.initialValue, ctx);
    return {
      result: input.reduce(
        (accumulator, el, i) =>
          evaluateExpression(inExpr, localScope(ctx, { value: accumulator, this: el, index: i })),
        initial,
      ),
    };
  }

  if (op === '$isArray') {
    return { result: typeOf(evaluateOperand(expr[op], ctx)) === 'array' };
  }

  if (op === '$first' || op === '$last') {
    const arr = evaluateOperand(expr[op], ctx);
    if (arr == null) return { result: null };
    if (typeOf(arr) !== 'array') throw new Error(`[expressions] ${op} requires an array argument`);
    return { result: op === '$first' ? (arr.length ? arr[0] : null) : arr.length ? arr[arr.length - 1] : null };
  }

  if (op === '$slice') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < 2 || args.length > 3)
      throw new Error(`[expressions] $slice requires an array of 2 or 3 operands`);
    const arr = evaluateOperand(args[0], ctx);
    if (arr == null) return { result: [] };
    if (typeOf(arr) !== 'array') throw new Error(`[expressions] $slice requires an array argument`);
    if (args.length === 3) {
      const position = Number(evaluateOperand(args[1], ctx));
      const count = Number(evaluateOperand(args[2], ctx));
      if (!(count > 0)) throw new Error(`[expressions] $slice requires a positive third argument`);
      return { result: arr.slice(position, position + count) };
    }
    const count = Number(evaluateOperand(args[1], ctx));
    if (count === 0 || !Number.isFinite(count)) throw new Error(`[expressions] $slice requires a non-zero second argument`);
    return { result: count > 0 ? arr.slice(0, count) : arr.slice(count) };
  }

  if (op === '$concatArrays') {
    const args = expr[op];
    if (typeOf(args) !== 'array') throw new Error(`[expressions] $concatArrays requires an array of operands`);
    const values = args.map((a) => evaluateOperand(a, ctx));
    if (values.some((v) => v == null)) return { result: null };
    if (values.some((v) => typeOf(v) !== 'array'))
      throw new Error(`[expressions] $concatArrays only supports array operands`);
    return { result: [].concat(...values) };
  }

  if (op === '$range') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < 2 || args.length > 3)
      throw new Error(`[expressions] $range requires an array of 2 or 3 operands`);
    const start = evaluateOperand(args[0], ctx);
    const end = evaluateOperand(args[1], ctx);
    const step = args.length > 2 ? evaluateOperand(args[2], ctx) : 1;
    if (!Number.isInteger(start) || !Number.isInteger(end))
      throw new Error(`[expressions] $range requires integer start and end arguments`);
    if (!Number.isInteger(step) || step === 0) throw new Error(`[expressions] $range requires a non-zero integer step`);
    // Estimate the output size the way MongoDB does: steps that move away
    // from end yield an empty array, never an oversized one.
    const steps = Math.trunc((end - start) / step);
    const length = steps >= 0 ? 1 + steps : 0;
    const bytesNeeded = length * 8;
    if (bytesNeeded > MAX_RANGE_BYTES)
      throw new Error(
        `[expressions] $range would use too much memory (${bytesNeeded} bytes) and cannot spill to disk. Memory limit: ${MAX_RANGE_BYTES} bytes`,
      );
    const result = [];
    for (let i = start; step > 0 ? i < end : i > end; i += step) result.push(i);
    return { result };
  }

  if (op === '$zip') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $zip requires an object argument`);
    if (typeOf(spec.inputs) !== 'array') throw new Error(`[expressions] $zip requires an inputs array`);
    if (spec.useLongestLength !== undefined && typeOf(spec.useLongestLength) !== 'boolean')
      throw new Error(`[expressions] $zip requires useLongestLength to be a boolean`);
    if (spec.defaults !== undefined && spec.useLongestLength !== true)
      throw new Error(`[expressions] $zip requires useLongestLength: true to use defaults`);
    const arrays = spec.inputs.map((a) => evaluateOperand(a, ctx));
    if (arrays.some((v) => v == null)) return { result: null };
    if (arrays.some((v) => typeOf(v) !== 'array')) throw new Error(`[expressions] $zip only supports array inputs`);
    if (arrays.length === 0) return { result: [] };
    const outLength =
      spec.useLongestLength === true ? Math.max(...arrays.map((a) => a.length)) : Math.min(...arrays.map((a) => a.length));
    let defaults = null;
    if (spec.defaults !== undefined) {
      defaults = evaluateOperand(spec.defaults, ctx);
      if (typeOf(defaults) !== 'array' || (defaults.length > 0 && defaults.length !== arrays.length))
        throw new Error(`[expressions] $zip defaults must be an array with one default per input`);
    }
    const result = [];
    for (let i = 0; i < outLength; i++) {
      result.push(arrays.map((arr, j) => (i < arr.length ? arr[i] : defaults && defaults.length > 0 ? defaults[j] : null)));
    }
    return { result };
  }

  if (op === '$sortArray') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $sortArray requires an object argument`);
    if (spec.input === undefined || spec.sortBy === undefined)
      throw new Error(`[expressions] $sortArray requires input and sortBy fields`);
    const arr = evaluateOperand(spec.input, ctx);
    if (arr == null) return { result: null };
    if (typeOf(arr) !== 'array') throw new Error(`[expressions] $sortArray requires an array input`);
    if (spec.sortBy !== 1 && spec.sortBy !== -1 && typeOf(spec.sortBy) !== 'object')
      throw new Error(`[expressions] $sortArray requires sortBy to be 1, -1 or a sort specification`);
    if (spec.sortBy === 1 || spec.sortBy === -1) {
      const dir = spec.sortBy;
      return { result: arr.slice().sort((a, b) => bsonCompare(a, b) * dir) };
    }
    return { result: sortDocuments(arr, spec.sortBy) };
  }

  if (op === '$maxN' || op === '$minN') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] ${op} requires an object argument`);
    if (spec.n === undefined || spec.input === undefined)
      throw new Error(`[expressions] ${op} requires n and input fields`);
    const n = evaluateOperand(spec.n, ctx);
    if (!Number.isInteger(n) || n < 1) throw new Error(`[expressions] ${op} requires n to be a positive integer`);
    const arr = evaluateOperand(spec.input, ctx);
    if (arr == null) return { result: null };
    if (typeOf(arr) !== 'array') throw new Error(`[expressions] ${op} requires an array input`);
    const values = arr.filter((v) => v != null).sort((a, b) => bsonCompare(a, b));
    if (op === '$maxN') return { result: values.slice(-n).reverse() };
    return { result: values.slice(0, n) };
  }

  return undefined;
};

const handleDateOperators = (op, expr, ctx) => {
  if (op === '$dateToString') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $dateToString requires an object argument`);
    // A missing date field is treated like a nullish date: onNull (or null) applies.
    const value = spec.date === undefined ? null : evaluateOperand(spec.date, ctx);
    if (spec.format !== undefined && typeOf(evaluateOperand(spec.format, ctx)) !== 'string')
      throw new Error(`[expressions] $dateToString requires format to be a string`);
    if (value == null) return { result: spec.onNull !== undefined ? evaluateOperand(spec.onNull, ctx) : null };
    if (typeOf(value) !== 'date' && typeOf(value) !== 'number')
      throw new Error(`[expressions] $dateToString requires a date or numeric argument`);
    const date = parseDate(value);
    if (isNaN(date.getTime())) throw new Error(`[expressions] $dateToString requires a valid date`);
    const format = spec.format !== undefined ? evaluateOperand(spec.format, ctx) : '%Y-%m-%dT%H:%M:%S.%LZ';
    return { result: formatDateString(date, format) };
  }

  if (op === '$dateFromString') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $dateFromString requires an object argument`);
    if (spec.dateString === undefined) throw new Error(`[expressions] $dateFromString requires a dateString field`);
    if (spec.format !== undefined && typeOf(evaluateOperand(spec.format, ctx)) !== 'string')
      throw new Error(`[expressions] $dateFromString requires format to be a string`);
    const value = evaluateOperand(spec.dateString, ctx);
    if (value == null) return { result: spec.onNull !== undefined ? evaluateOperand(spec.onNull, ctx) : null };
    const parse = () => {
      if (typeOf(value) !== 'string') throw new Error(`[expressions] $dateFromString requires dateString to be a string`);
      return spec.format !== undefined
        ? parseDateWithFormat(value, evaluateOperand(spec.format, ctx))
        : parseDateString(value);
    };
    try {
      return { result: parse() };
    } catch (err) {
      if (spec.onError === undefined) throw err;
      return { result: evaluateOperand(spec.onError, ctx) };
    }
  }

  const dateOps = ['$year', '$month', '$dayOfMonth', '$hour', '$minute', '$second', '$dayOfYear', '$dayOfWeek', '$week', '$isoWeek', '$isoWeekYear', '$isoDayOfWeek'];
  if (!dateOps.includes(op)) return undefined;
  const value = evaluateOperand(expr[op], ctx);
  if (value == null) return { result: null };
  if (typeOf(value) !== 'date' && typeOf(value) !== 'number')
    throw new Error(`[expressions] ${op} requires a date or numeric argument`);
  const parsedDate = parseDate(value);
  if (isNaN(parsedDate.getTime())) throw new Error(`[expressions] ${op} requires a valid date`);

  switch (op) {
    case '$year':
      return { result: parsedDate.getUTCFullYear() };
    case '$month':
      return { result: parsedDate.getUTCMonth() + 1 };
    case '$dayOfMonth':
      return { result: parsedDate.getUTCDate() };
    case '$hour':
      return { result: parsedDate.getUTCHours() };
    case '$minute':
      return { result: parsedDate.getUTCMinutes() };
    case '$second':
      return { result: parsedDate.getUTCSeconds() };
    case '$dayOfYear':
      return { result: dayOfYear(parsedDate) };
    case '$dayOfWeek':
      return { result: parsedDate.getUTCDay() + 1 };
    case '$week':
      return { result: weekOfYear(parsedDate) };
    case '$isoWeek':
      return { result: isoWeek(parsedDate) };
    case '$isoWeekYear':
      return { result: isoWeekYear(parsedDate) };
    case '$isoDayOfWeek':
      return { result: ((parsedDate.getUTCDay() + 6) % 7) + 1 };
  }
};

const WEEK_STARTS = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
};
const DATE_UNITS = ['year', 'quarter', 'month', 'week', 'day', 'hour', 'minute', 'second', 'millisecond'];
const UNIT_MS = { week: 604800000, day: 86400000, hour: 3600000, minute: 60000, second: 1000, millisecond: 1 };
// MongoDB anchors $dateTrunc bins at 2000-01-01T00:00:00Z.
const TRUNC_EPOCH_MS = Date.UTC(2000, 0, 1);
const TRUNC_EPOCH_DAY = TRUNC_EPOCH_MS / 86400000;

const addMonths = (date, months) => {
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(date.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(year, month, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()),
  );
};

const diffBoundaries = (start, end, unit, startOfWeek) => {
  if (unit === 'year') return end.getUTCFullYear() - start.getUTCFullYear();
  if (unit === 'quarter')
    return (
      end.getUTCFullYear() * 4 + Math.floor(end.getUTCMonth() / 3) -
      (start.getUTCFullYear() * 4 + Math.floor(start.getUTCMonth() / 3))
    );
  if (unit === 'month')
    return (
      end.getUTCFullYear() * 12 + end.getUTCMonth() - (start.getUTCFullYear() * 12 + start.getUTCMonth())
    );
  if (unit === 'week') {
    const offset = (startOfWeek + 3) % 7;
    return (
      Math.floor((Math.floor(end.getTime() / 86400000) - offset) / 7) -
      Math.floor((Math.floor(start.getTime() / 86400000) - offset) / 7)
    );
  }
  if (unit === 'day')
    return Math.floor(end.getTime() / 86400000) - Math.floor(start.getTime() / 86400000);
  return Math.floor(end.getTime() / UNIT_MS[unit]) - Math.floor(start.getTime() / UNIT_MS[unit]);
};

const truncateDate = (date, unit, binSize, startOfWeek) => {
  switch (unit) {
    case 'year': {
      const year = Math.floor((date.getUTCFullYear() - 2000) / binSize) * binSize + 2000;
      return new Date(Date.UTC(year, 0, 1));
    }
    case 'quarter': {
      const q = Math.floor((date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3) - 8000) / binSize) * binSize + 8000;
      return new Date(Date.UTC(Math.floor(q / 4), (q % 4) * 3, 1));
    }
    case 'month': {
      const m = Math.floor((date.getUTCFullYear() * 12 + date.getUTCMonth() - 24000) / binSize) * binSize + 24000;
      return new Date(Date.UTC(Math.floor(m / 12), m % 12, 1));
    }
    case 'week': {
      // Earliest startOfWeek day on or after 2000-01-01 (a Saturday).
      const anchorDay = TRUNC_EPOCH_DAY + ((startOfWeek + 1) % 7);
      const day = Math.floor(date.getTime() / 86400000);
      return new Date((Math.floor((day - anchorDay) / (7 * binSize)) * 7 * binSize + anchorDay) * 86400000);
    }
    case 'day': {
      const day = Math.floor((Math.floor(date.getTime() / 86400000) - TRUNC_EPOCH_DAY) / binSize) * binSize + TRUNC_EPOCH_DAY;
      return new Date(day * 86400000);
    }
    default: {
      const size = UNIT_MS[unit] * binSize;
      return new Date(Math.floor((date.getTime() - TRUNC_EPOCH_MS) / size) * size + TRUNC_EPOCH_MS);
    }
  }
};

const handleDateArithmetic = (op, expr, ctx) => {
  if (op !== '$dateAdd' && op !== '$dateSubtract' && op !== '$dateDiff' && op !== '$dateTrunc') return undefined;
  const spec = expr[op];
  if (typeOf(spec) !== 'object') throw new Error(`[expressions] ${op} requires an object argument`);
  if (spec.timezone !== undefined) throw new Error(`[expressions] ${op} does not support timezone, only UTC`);

  let startOfWeek = WEEK_STARTS.sunday;
  if (op !== '$dateAdd' && op !== '$dateSubtract' && spec.startOfWeek !== undefined) {
    const name = evaluateOperand(spec.startOfWeek, ctx);
    if (name != null && typeOf(name) !== 'string') throw new Error(`[expressions] ${op} requires startOfWeek to be a weekday name`);
    if (name != null) {
      const day = WEEK_STARTS[name.toLowerCase()];
      if (day === undefined) throw new Error(`[expressions] ${op} requires startOfWeek to be a weekday name`);
      startOfWeek = day;
    }
  }

  if (op === '$dateAdd' || op === '$dateSubtract') {
    const start = evaluateOperand(spec.startDate, ctx);
    const unit = evaluateOperand(spec.unit, ctx);
    const amount = evaluateOperand(spec.amount, ctx);
    if (start == null || unit == null || amount == null) return { result: null };
    if (typeOf(start) !== 'date' && typeOf(start) !== 'number') throw new Error(`[expressions] ${op} requires startDate to be a date`);
    if (typeOf(unit) !== 'string' || !DATE_UNITS.includes(unit)) throw new Error(`[expressions] ${op} requires unit to be a recognized date unit`);
    if (!Number.isInteger(amount)) throw new Error(`[expressions] ${op} requires amount to be an integer`);
    const date = parseDate(start);
    if (isNaN(date.getTime())) throw new Error(`[expressions] ${op} requires a valid startDate`);
    if (unit === 'year' || unit === 'quarter' || unit === 'month') {
      const months = amount * (unit === 'year' ? 12 : unit === 'quarter' ? 3 : 1);
      return { result: addMonths(date, op === '$dateAdd' ? months : -months) };
    }
    const ms = amount * UNIT_MS[unit];
    return { result: new Date(date.getTime() + (op === '$dateAdd' ? ms : -ms)) };
  }

  if (op === '$dateDiff') {
    const start = evaluateOperand(spec.startDate, ctx);
    const end = evaluateOperand(spec.endDate, ctx);
    const unit = evaluateOperand(spec.unit, ctx);
    if (start == null || end == null || unit == null) return { result: null };
    if ((typeOf(start) !== 'date' && typeOf(start) !== 'number') || (typeOf(end) !== 'date' && typeOf(end) !== 'number'))
      throw new Error(`[expressions] $dateDiff requires startDate and endDate to be dates`);
    if (typeOf(unit) !== 'string' || !DATE_UNITS.includes(unit)) throw new Error(`[expressions] $dateDiff requires unit to be a recognized date unit`);
    const startDate = parseDate(start);
    const endDate = parseDate(end);
    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) throw new Error(`[expressions] $dateDiff requires valid dates`);
    return { result: diffBoundaries(startDate, endDate, unit, startOfWeek) };
  }

  const value = evaluateOperand(spec.date, ctx);
  const unit = evaluateOperand(spec.unit, ctx);
  const binSize = spec.binSize !== undefined ? evaluateOperand(spec.binSize, ctx) : 1;
  if (value == null || unit == null || binSize == null) return { result: null };
  if (typeOf(value) !== 'date' && typeOf(value) !== 'number') throw new Error(`[expressions] $dateTrunc requires date to be a date`);
  if (typeOf(unit) !== 'string' || unit === 'millisecond' || !DATE_UNITS.includes(unit))
    throw new Error(`[expressions] $dateTrunc requires unit to be a recognized date unit except millisecond`);
  if (!Number.isInteger(binSize) || binSize < 1) throw new Error(`[expressions] $dateTrunc requires binSize to be a positive integer`);
  const date = parseDate(value);
  if (isNaN(date.getTime())) throw new Error(`[expressions] $dateTrunc requires a valid date`);
  if (unit === 'week' && spec.startOfWeek !== undefined && evaluateOperand(spec.startOfWeek, ctx) == null) return { result: null };
  return { result: truncateDate(date, unit, binSize, startOfWeek) };
};

const handleTypeExtras = (op, expr, ctx) => {
  if (op === '$literal') return { result: expr[op] };

  if (op === '$mergeObjects') {
    const value = evaluateOperand(expr[op], ctx);
    const docs = typeOf(value) === 'array' ? value : [value];
    const out = {};
    for (const doc of docs) {
      if (doc == null) continue;
      if (typeOf(doc) !== 'object') throw new Error(`[expressions] $mergeObjects requires document inputs`);
      // Own-property assignment only: Object.assign would route a doc-controlled
      // '__proto__' key through the inherited setter.
      for (const key of Object.keys(doc)) setOwnProperty(out, key, doc[key]);
    }
    return { result: out };
  }

  if (op === '$objectToArray') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    if (typeOf(value) !== 'object') throw new Error(`[expressions] $objectToArray requires a document argument`);
    return { result: Object.entries(value).map(([k, v]) => ({ k, v })) };
  }

  if (op === '$getField' || op === '$setField' || op === '$unsetField') {
    let spec = expr[op];
    // Shorthand form: { $getField: <string> } reads from $$CURRENT.
    if (op === '$getField' && typeOf(spec) !== 'object') spec = { field: spec };
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] ${op} requires an object argument`);
    if (spec.field === undefined) throw new Error(`[expressions] ${op} requires a field`);
    const field = evaluateOperand(spec.field, ctx);
    if (typeOf(field) !== 'string') throw new Error(`[expressions] ${op} requires field to be a string`);
    const hasInput = spec.input !== undefined;
    if (op === '$setField' || op === '$unsetField') {
      if (!hasInput) throw new Error(`[expressions] ${op} requires an input`);
      const input = evaluateOperand(spec.input, ctx);
      if (input == null) return { result: null };
      if (typeOf(input) !== 'object') throw new Error(`[expressions] ${op} requires input to be a document`);
      if (op === '$unsetField') return { result: withoutField(input, field) };
      if (!('value' in spec)) throw new Error(`[expressions] $setField requires a value`);
      const value = evaluateOperand(spec.value, ctx);
      if (value === undefined) return { result: withoutField(input, field) };
      return { result: { ...input, [field]: value } };
    }
    const input = hasInput ? evaluateOperand(spec.input, ctx) : typeOf(ctx) === 'object' ? rootDocument(ctx) : undefined;
    if (input == null) return { result: null };
    if (typeOf(input) !== 'object') throw new Error(`[expressions] ${op} requires input to be a document`);
    return { result: field in input ? input[field] : undefined };
  }
};

const withoutField = (input, field) => {
  const out = { ...input };
  delete out[field];
  return out;
};

const handleConditional = (op, expr, ctx) => {
  if (op === '$cond') {
    const args = expr[op];
    if (typeOf(args) === 'array' && args.length === 3) {
      return {
        result: evaluateOperand(args[0], ctx) ? evaluateOperand(args[1], ctx) : evaluateOperand(args[2], ctx),
      };
    }

    if (typeOf(args) === 'object') {
      const { if: ifExpr, then: thenExpr, else: elseExpr } = args;
      return {
        result: evaluateOperand(ifExpr, ctx) ? evaluateOperand(thenExpr, ctx) : evaluateOperand(elseExpr, ctx),
      };
    }

    throw new Error(`[expressions] $cond requires an array of 3 arguments or an if/then/else object`);
  }

  if (op === '$let') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object' || typeOf(spec.vars) !== 'object' || spec.in === undefined)
      throw new Error(`[expressions] $let requires an object with vars and in fields`);
    const scope = {};
    for (const [name, value] of Object.entries(spec.vars)) scope[name] = evaluateOperand(value, ctx);
    return { result: evaluateExpression(spec.in, localScope(ctx, scope)) };
  }

  if (op === '$ifNull') {
    const args = expr[op];
    if (typeOf(args) !== 'array')
      throw new Error(`[expressions] $ifNull requires an array of at least ${MIN_OPERAND_COUNT} operands`);
    for (const arg of args) {
      const value = evaluateOperand(arg, ctx);
      if (value != null) return { result: value };
    }
    return { result: null };
  }

  if (op === '$switch') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object') throw new Error(`[expressions] $switch requires an object argument`);
    const branches = spec.branches || [];
    for (const br of branches) {
      if (evaluateOperand(br.case, ctx)) return { result: evaluateOperand(br.then, ctx) };
    }
    if (spec.default !== undefined) return { result: evaluateOperand(spec.default, ctx) };
    throw new Error(`[expressions] $switch could not find a matching branch`);
  }

  return undefined;
};

const convertNumeric = (value, target) => {
  if (value == null) return null;
  if (typeOf(value) === 'boolean') return value ? 1 : 0;
  if (typeOf(value) === 'number') {
    // A double-to-double (or decimal) conversion is a no-op, even for NaN and Infinity.
    if (target === 'double' || target === 'decimal') return value;
    if (!Number.isFinite(value)) throw new Error(`[expressions] cannot convert ${value} to ${target}`);
    return Math.trunc(value);
  }
  if (typeOf(value) === 'string') {
    const text = value.trim();
    const valid =
      target === 'int' ? /^[+-]?\d+$/.test(text) : /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text);
    const number = valid ? Number(text) : NaN;
    if (!Number.isFinite(number)) throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to ${target}`);
    return target === 'int' ? Math.trunc(number) : number;
  }
  throw new Error(`[expressions] cannot convert value to ${target}`);
};

const convertToType = (value, to) => {
  if (!['double', 'decimal', 'int', 'long', 'string', 'bool', 'date'].includes(to))
    throw new Error(`[expressions] unsupported conversion to: ${to}`);
  const kind = typeOf(value);
  const sameType = { string: 'string', boolean: 'bool', date: 'date' };
  if (sameType[kind] === to) return value;
  if (to === 'double' || to === 'decimal') return convertNumeric(value, 'double');
  if (to === 'int') {
    const result = convertNumeric(value, 'int');
    if (result != null && (result < -2147483648 || result > 2147483647))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to int`);
    return result;
  }
  if (to === 'long') {
    const result = convertNumeric(value, 'int');
    if (result != null && !Number.isSafeInteger(result))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to long`);
    return result;
  }
  if (to === 'string') {
    if (value instanceof Date) return value.toISOString();
    if (kind !== 'number' && kind !== 'boolean')
      throw new Error(`[expressions] $convert does not support conversion to string from: ${kind}`);
    return String(value);
  }
  if (to === 'bool') {
    // MongoDB converts every string (including 'false' and '') and every
    // date/array/object to true; only numbers follow zero/nonzero rules.
    if (kind === 'string' || kind === 'date' || kind === 'array' || kind === 'object') return true;
    if (kind !== 'number') throw new Error(`[expressions] $convert does not support conversion to bool from: ${kind}`);
    return value !== 0;
  }
  if (to === 'date') {
    // Only numbers, dates and ISO-prefixed strings convert to date; booleans and
    // other types throw, like MongoDB.
    const kind2 = typeOf(value);
    if (kind2 !== 'number' && kind2 !== 'date' && !(kind2 === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to date`);
    // Lenient parsing rolls invalid ISO dates over: validate the calendar date first.
    if (kind2 === 'string' && isoDateOutOfRange(value))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to date`);
    const d = parseDate(value);
    if (isNaN(d.getTime())) throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to date`);
    return d;
  }
};

const handleTypeConversion = (op, expr, ctx) => {
  if (op === '$toString') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    if (value instanceof Date) return { result: value.toISOString() };
    const kind = typeOf(value);
    if (kind !== 'string' && kind !== 'number' && kind !== 'boolean')
      throw new Error(`[expressions] $toString does not support type: ${kind}`);
    return { result: String(value) };
  }

  if (op === '$toInt') {
    const value = evaluateOperand(expr[op], ctx);
    const result = convertNumeric(value, 'int');
    if (result != null && (result < -2147483648 || result > 2147483647))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to int`);
    return { result };
  }

  if (op === '$toDouble') {
    const value = evaluateOperand(expr[op], ctx);
    return { result: convertNumeric(value, 'double') };
  }

  if (op === '$toDate') {
    const v = evaluateOperand(expr[op], ctx);
    if (v == null) return { result: null };
    // Booleans and other non-date-like types throw, like MongoDB.
    const kind = typeOf(v);
    if (kind !== 'number' && kind !== 'date' && !(kind === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(v)} to date`);
    // Lenient parsing rolls invalid ISO dates over: validate the calendar date first.
    if (kind === 'string' && isoDateOutOfRange(v))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(v)} to date`);
    const d = parseDate(v);
    if (isNaN(d.getTime())) throw new Error(`[expressions] cannot convert ${JSON.stringify(v)} to date`);
    return { result: d };
  }

  if (op === '$toBool') {
    const value = evaluateOperand(expr[op], ctx);
    if (value == null) return { result: null };
    return { result: value !== 0 && value !== false };
  }

  if (op === '$toLong') {
    const value = evaluateOperand(expr[op], ctx);
    const result = convertNumeric(value, 'int');
    if (result != null && !Number.isSafeInteger(result))
      throw new Error(`[expressions] cannot convert ${JSON.stringify(value)} to long`);
    return { result };
  }

  if (op === '$toDecimal') {
    const value = evaluateOperand(expr[op], ctx);
    // Qar has no Decimal128 type; decimal resolves to a double, like $toDouble.
    return { result: convertNumeric(value, 'double') };
  }

  if (op === '$convert') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object' || spec.input === undefined || spec.to === undefined)
      throw new Error(`[expressions] $convert requires an input and to field`);
    const value = evaluateOperand(spec.input, ctx);
    if (value == null) return { result: spec.onNull !== undefined ? evaluateOperand(spec.onNull, ctx) : null };
    const typeNumbers = { 1: 'double', 2: 'string', 7: 'objectId', 8: 'bool', 9: 'date', 16: 'int', 18: 'long', 19: 'decimal' };
    try {
      let to = evaluateOperand(spec.to, ctx);
      if (typeOf(to) === 'number') {
        const name = typeNumbers[to];
        if (name === undefined) throw new Error(`[expressions] unsupported conversion to: ${to}`);
        to = name;
      }
      return { result: convertToType(value, to) };
    } catch (error) {
      if (spec.onError === undefined) throw error;
      return { result: evaluateOperand(spec.onError, ctx) };
    }
  }

  if (op === '$type') {
    const value = evaluateOperand(expr[op], ctx);
    if (value === undefined) return { result: 'missing' };
    if (value === null) return { result: 'null' };
    if (value instanceof RegExp) return { result: 'regex' };
    const names = { number: 'double', string: 'string', boolean: 'bool', date: 'date', array: 'array', object: 'object' };
    const name = names[typeOf(value)];
    if (!name) throw new Error(`[expressions] $type does not support type: ${typeOf(value)}`);
    return { result: name };
  }

  return undefined;
};

const handleStringHelpers = (op, expr, ctx) => {
  if (op === '$concat') {
    const parts = expr[op];
    if (typeOf(parts) !== 'array') throw new Error(`[expressions] $concat requires an array of operands`);
    const values = parts.map((p) => evaluateOperand(p, ctx));
    if (values.some((v) => v == null)) return { result: null };
    return { result: values.join('') };
  }

  if (op === '$toLower') {
    const v = evaluateOperand(expr[op], ctx);
    return { result: v == null ? '' : String(v).toLowerCase() };
  }

  if (op === '$toUpper') {
    const v = evaluateOperand(expr[op], ctx);
    return { result: v == null ? '' : String(v).toUpperCase() };
  }

  if (op === '$substr') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_SUBSTR_ARGS)
      throw new Error(`[expressions] $substr requires an array of at least ${MIN_SUBSTR_ARGS} arguments`);
    const value = evaluateOperand(args[0], ctx);
    // A nullish string yields the empty string, like MongoDB's legacy $substr.
    if (value == null) return { result: '' };
    const start = evaluateOperand(args[1], ctx);
    const len = evaluateOperand(args[2], ctx);
    if (typeOf(start) !== 'number' || !Number.isInteger(start))
      throw new Error(`[expressions] $substr requires an integer start`);
    if (typeOf(len) !== 'number' || !Number.isInteger(len))
      throw new Error(`[expressions] $substr requires an integer length`);
    const chars = Array.from(String(value));
    // Negative start yields ""; negative length yields the rest of the string.
    if (start < 0) {
      return { result: '' };
    }
    return { result: len < 0 ? chars.slice(start).join('') : chars.slice(start, start + len).join('') };
  }

  if (op === '$substrCP') {
    const args = expr[op];
    if (typeOf(args) !== 'array' || args.length < MIN_SUBSTR_ARGS)
      throw new Error(`[expressions] $substrCP requires an array of at least ${MIN_SUBSTR_ARGS} arguments`);
    const value = evaluateOperand(args[0], ctx);
    // A nullish string yields the empty string, like MongoDB.
    if (value == null) return { result: '' };
    const start = evaluateOperand(args[1], ctx);
    const len = evaluateOperand(args[2], ctx);
    if (typeOf(start) !== 'number' || !Number.isInteger(start) || start < 0)
      throw new Error(`[expressions] $substrCP requires a non-negative integer start`);
    if (typeOf(len) !== 'number' || !Number.isInteger(len) || len < 0)
      throw new Error(`[expressions] $substrCP requires a non-negative integer length`);
    return { result: Array.from(String(value)).slice(start, start + len).join('') };
  }

  if (op === '$trim' || op === '$ltrim' || op === '$rtrim') {
    const spec = expr[op];
    if (typeOf(spec) !== 'object' || spec.input === undefined)
      throw new Error(`[expressions] ${op} requires an input field`);
    const value = evaluateOperand(spec.input, ctx);
    if (value == null) return { result: null };
    if (typeOf(value) !== 'string') throw new Error(`[expressions] ${op} requires a string input`);
    const chars = spec.chars !== undefined ? String(evaluateOperand(spec.chars, ctx)) : ' \t\n\r\u000B\u000C';
    const escaped = chars.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
    const left = new RegExp(`^[${escaped}]+`);
    const right = new RegExp(`[${escaped}]+$`);
    return {
      result:
        op === '$trim' ? value.replace(left, '').replace(right, '') : op === '$ltrim' ? value.replace(left, '') : value.replace(right, ''),
    };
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
    handleMathExtras,
    handleBitwise,
    handleComparison,
    handleArrayMembership,
    handleSetOperators,
    handleStringOperators,
    handleArrayOperators,
    handleDateOperators,
    handleDateArithmetic,
    handleTypeExtras,
    handleConditional,
    handleTypeConversion,
    handleStringHelpers,
  ];

  for (const h of handlers) {
    const res = h(op, expr, ctx);
    if (res !== undefined) return res.result;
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
