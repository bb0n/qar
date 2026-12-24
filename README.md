<p align="center">
  <img src="docs/logo.svg" alt="Qar logo" width="96">
</p>
<p align="center">
<strong>
-=| MongoDB-style queries for plain JavaScript arrays. |=-
</strong>
</p>

<div align="center">

[![GitHub License](https://img.shields.io/github/license/toviszsolt/qar?style=flat)](https://github.com/toviszsolt/qar/blob/main/LICENSE) [![npm](https://img.shields.io/npm/v/qarjs?style=flat&color=red)](https://www.npmjs.com/package/qarjs) [![GitHub Repo stars](https://img.shields.io/github/stars/toviszsolt/qar?color=DAAA3F)](https://github.com/toviszsolt/qar/stargazers) [![Run tests](https://github.com/toviszsolt/qar/actions/workflows/main.yml/badge.svg)](https://github.com/toviszsolt/qar/actions/workflows/main.yml) [![codecov](https://codecov.io/gh/toviszsolt/qar/branch/main/graph/badge.svg?token=IONV9YMZXG)](https://codecov.io/gh/toviszsolt/qar) [![Sponsor](https://img.shields.io/static/v1?label=sponsor&message=❤&color=ff69b4)](https://github.com/sponsors/toviszsolt)

# What is Qar?

MongoDB-style queries for plain JavaScript arrays. Simple, lightweight, and perfect for JS Apps, static sites, and JSON data.

## Interactive Playground

Explore and build QAR queries visually or in code, with live results powered by the real `qarjs` engine running locally in your browser.

</div>

- **Guided builder** — combine filters (`$and` / `$or`, `$expr`, `$elemMatch`, regex, nested paths), grouping & accumulators, computed columns, and multi-collection `$lookup` / `$unwind` joins with point-and-click controls.
- **Query editor with code completion** — autocomplete for your collections' field paths, `$` operators and QAR methods (`Ctrl+Space`), an _Insert field_ picker, and Prettier formatting (`Shift+Alt+F`).
- **Instant live results** — every edit runs immediately and renders in a Table or JSON view with row counts and execution time.
- **Two-way code generation** — generate runnable `qarjs` JavaScript from visual queries and hand them off via _Edit in code_, or copy the snippet into your project.
- **Flexible data & examples** — load your own JSON collections, toggle individual columns (including nested fields), and start from curated presets in both modes.
- **Comfortable workspace** — light and dark themes, resizable panes, and schema-aware field suggestions.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/playground-demo-dark.gif">
    <img src="docs/playground-demo-light.gif" alt="Qar Playground demo — guided builder, code editor with autocomplete and live results" width="100%">
  </picture>
  <br><br>
  <a href="https://qarplay.toviszsolt.com/" target="_blank"><strong>Open the Live QAR Playground</strong></a>
</p>

<div align="center">

## Table of Contents

**General**

[Playground](#interactive-playground) ▪ [Why&nbsp;Qar?](#why-qar) ▪ [Use&nbsp;Cases](#use-cases) ▪ [Installation](#installation) ▪ [Quick&nbsp;Start](#quick-start)

**API Reference**

[API&nbsp;Reference](#api-reference) ▪ [Query&nbsp;Operators](#query-operators) ▪ [Nested&nbsp;Properties](#nested-properties) ▪ [Field&nbsp;Projection](#field-projection) ▪ [Behavior&nbsp;Guarantees](#behavior-guarantees) ▪ [Error&nbsp;Handling](#error-handling)

**Aggregation & Indexes**

[Aggregation&nbsp;Pipeline](#aggregation-pipeline) ▪ [Index&nbsp;Management&nbsp;(Large&nbsp;Datasets)](#index-management-large-datasets) ▪ [$skip&nbsp;Stage](#skip-stage) ▪ [$lookup&nbsp;Stage&nbsp;(Join)](#lookup-stage-join)

**Examples**

[Examples](#examples) ▪ [Advanced&nbsp;Examples](#advanced-examples) ▪ [Why&nbsp;Qar&nbsp;over&nbsp;alternatives?](#why-qar-over-alternatives)

**Other**

[TypeScript](#typescript) ▪ [Browser&nbsp;Support](#browser-support) ▪ [Guidelines](#guidelines) ▪ [License](#license)

---

## Sponsoring

If you find this project useful, please consider sponsoring me by:

[Donate&nbsp;via&nbsp;GitHub](https://github.com/sponsors/toviszsolt) ▪ [Donate&nbsp;via&nbsp;PayPal](https://www.paypal.com/paypalme/toviszsolt)

[Give&nbsp;the&nbsp;repo&nbsp;a&nbsp;Star](https://github.com/toviszsolt/qar) ▪ [Follow&nbsp;me&nbsp;on&nbsp;GitHub](https://github.com/toviszsolt) ▪ [Share&nbsp;the&nbsp;project&nbsp;on&nbsp;X](https://twitter.com/intent/tweet?text=Check%20out%20Qar%20-%20MongoDB-style%20queries%20for%20plain%20JavaScript%20arrays!%20Perfect%20for%20JS%20apps%20and%20static%20sites.%20https://github.com/toviszsolt/qar)

</div>

## Why Qar?

Qar runs MongoDB-style queries and aggregation pipelines over arrays of plain JavaScript values and objects. It is useful whenever data already lives in memory — API responses, JSON files, configuration objects, reports, event streams or test fixtures — and you need to filter, search or aggregate it with MongoDB-style syntax without setting up a database.

```javascript
import Qar from 'qarjs';

const products = new Qar(productsData);

// Simple queries
products.find({ category: 'electronics', price: { $lt: 500 } }).toArray();

// Chainable API with sorting and pagination
products.find({ inStock: true }).sort({ price: -1 }).limit(10).toArray();

// Field projection
products.find({ category: 'phones' }, { name: 1, price: 1, _id: 0 }).toArray();

// Aggregation pipeline
products.aggregate([
  { $match: { inStock: true } },
  { $group: { _id: '$category', count: { $sum: 1 } } },
  { $sort: { count: -1 } },
]);

// Get unique values
products.distinct('category'); // => ['electronics', 'clothing', 'books']
```

## Use Cases

Qar fits any workflow that already holds data in memory as an array of plain JavaScript objects. The main categories:

<details>
<summary><strong>Where Qar fits — 9 category groups</strong></summary>

- **Business and enterprise:** CRM records, ERP orders, HR skills, project tasks, procurement offers, financial summaries.
- **Developer infrastructure:** configuration engines, feature flags, permission checks, test data, mock APIs, event processing.
- **Data processing and integration:** access-log analysis, API payload normalization, data validation, duplicate detection.
- **E-commerce:** product catalogs, recommendations, cart and order analysis, price and stock checks, product attributes.
- **Content and media:** headless CMS documents, multilingual content, taxonomies, media metadata, document versions, content quality.
- **Analytics and reporting:** dashboards, time series, pivot-style grouping, KPIs, Top N lists, histograms.
- **IoT and sensor data:** readings, device state, threshold monitoring, device groups, telemetry statistics.
- **Knowledge graphs and structured relationships:** object relationships, connection counts, hierarchies, category trees, `$lookup` joins.
- **Specialized domains:** GIS attributes, game inventory, marketing segments, monitoring, ETL, workflow queues.

</details>

See [USE-CASES.md](./USE-CASES.md) for 49 runnable, copy-paste examples with input data, the Qar call and expected output comments, plus a short guide on when Qar fits and when a database is the better tool.

## Installation

```bash
npm install qarjs
```

```bash
yarn add qarjs
```

```bash
pnpm add qarjs
```

## Quick Start

```javascript
import Qar from 'qarjs';

const data = [
  { _id: 1, name: 'Alice', age: 20, role: 'user' },
  { _id: 2, name: 'Bob', age: 30, role: 'admin' },
  { _id: 3, name: 'Carol', age: 40, role: 'user' },
];

const users = new Qar(data);

// Find all users older than 25
users.find({ age: { $gt: 25 } }).toArray();
// => [{ _id: 2, ... }, { _id: 3, ... }]

// Find one admin
users.findOne({ role: 'admin' });
// => { _id: 2, name: 'Bob', age: 30, role: 'admin' }

// Count users
users.count({ role: 'user' });
// => 2

// Check if exists
users.exists({ name: 'Alice' });
// => true
```

For CommonJS consumers, the package exposes the constructor directly and keeps a `.default` alias for compatibility:

```javascript
const Qar = require('qarjs');
// Qar.default === Qar
```

## API Reference

### Constructor

```javascript
const collection = new Qar(arrayOfObjects);
```

Creates a new Qar instance with your array of objects.

#### Index management

Indexes are maintained per `Qar` instance: you create them explicitly, the query planner selects a usable index automatically, and Qar's matcher still evaluates the complete query.

- **`createIndex(keys, options?)`** — creates a single-field or compound index and returns its name. Options: `name`, `unique`, `sparse`, `partialFilterExpression`.
- **`getIndexes()`** — lists index descriptions.
- **`dropIndex(nameOrKey)`** — removes one index by name or key pattern.
- **`dropIndexes()`** — removes all indexes.

```javascript
users.createIndex({ tenantId: 1, status: 1, age: -1 });

users.getIndexes();
users.dropIndex('tenantId_1_status_1_age_-1');
```

Compound key order, index options, planner behavior and maintenance rules are detailed in [Index Management (Large Datasets)](#index-management-large-datasets).

### Methods

#### `find(query, projection?)`

Returns a cursor for chaining operations. Call `.toArray()` to execute.

```javascript
// Basic query
users.find({ age: { $gte: 30 } }).toArray();

// With projection
users.find({ role: 'admin' }, { name: 1, email: 1 }).toArray();

// Chainable
users.find({ active: true }).sort({ name: 1 }).skip(10).limit(5).toArray();
```

#### `findOne(query, projection?)`

Returns the first object matching the query, or `null` if not found. Supports the same projection behavior as `find()`.

```javascript
users.findOne({ name: 'Alice' });
// => { _id: 1, name: 'Alice', ... } or null

users.findOne({ role: 'admin' }, { name: 1, email: 1 });
// => { name: 'Bob', email: 'bob@example.com' }
```

#### `count(query)`

Returns the number of objects matching the query.

```javascript
users.count({ role: 'admin' });
// => 1
```

#### `exists(query)`

Returns `true` if at least one object matches the query, `false` otherwise.

```javascript
users.exists({ age: { $lt: 18 } });
// => false
```

#### `distinct(field, query?)`

Returns an array of unique values for the specified field. Optionally filter items first with a query; Qar selects a suitable index automatically.

```javascript
users.distinct('role');
// => ['user', 'admin']

// With query filter - only distinct categories for active products
products.distinct('category', { active: true });
// => ['electronics', 'clothing']

// Also supports dotted paths
users.distinct('address.city');
// => ['New York', 'Los Angeles']

// $field syntax (leading $)
users.distinct('$role');
// => ['user', 'admin']
```

Like MongoDB, an array-valued field contributes each of its elements as a separate value (`[{tags:['a','b']},{tags:['b','c']}] → ['a','b','c']`), and values dedupe by deep equality, so embedded objects ignore key order.

#### `aggregate(pipeline)`

Execute an aggregation pipeline. See [Aggregation Pipeline](#aggregation-pipeline) section.

```javascript
users.aggregate([{ $match: { age: { $gte: 18 } } }, { $group: { _id: '$role', count: { $sum: 1 } } }]);
```

#### `toArray()`

Returns a deep copy of the raw array.

```javascript
users.toArray();
// => [{ ... }, { ... }, { ... }]
```

### Cursor Methods

When you call `find()`, you get a cursor that supports chaining:

#### `sort(spec)`

Sort results by one or more fields.

```javascript
// Single field, ascending
users.find({}).sort({ name: 1 }).toArray();

// Single field, descending
users.find({}).sort({ age: -1 }).toArray();

// Multiple fields
users.find({}).sort({ role: 1, age: -1 }).toArray();
// Mixed types sort by the MongoDB BSON type order:
// null/missing < numbers < strings < objects < arrays < booleans < dates
```

An invalid spec (for example a string or `null`) throws a `TypeError` instead of silently returning unsorted results.

#### `skip(n)`

Skip the first `n` results (useful for pagination).

```javascript
users.find({}).skip(10).toArray();
```

#### `limit(n)`

Limit results to `n` items. A negative `n` returns up to `|n|` items, like MongoDB's cursor semantics.

```javascript
users.find({}).limit(5).toArray();
users.find({}).limit(-5).toArray(); // same as limit(5)
```

#### `project(spec)`

Apply field projection (alternative to passing projection to `find()`).

```javascript
users.find({}).project({ name: 1, email: 1 }).toArray();
```

#### `toArray()`

Execute the query and return results as an array.

```javascript
users.find({ active: true }).sort({ createdAt: -1 }).limit(10).toArray();
```

## Query Operators

### Comparison Operators

| Operator | Description           | Example                                      |
| -------- | --------------------- | -------------------------------------------- |
| `$eq`    | Equal to              | `{ age: { $eq: 30 } }` or `{ age: 30 }`      |
| `$ne`    | Not equal to          | `{ role: { $ne: 'admin' } }`                 |
| `$gt`    | Greater than          | `{ price: { $gt: 100 } }`                    |
| `$gte`   | Greater than or equal | `{ age: { $gte: 18 } }`                      |
| `$lt`    | Less than             | `{ stock: { $lt: 10 } }`                     |
| `$lte`   | Less than or equal    | `{ rating: { $lte: 3 } }`                    |
| `$in`    | In array              | `{ status: { $in: ['active', 'pending'] } }` |
| `$nin`   | Not in array          | `{ role: { $nin: ['guest', 'banned'] } }`    |

### Logical Operators

| Operator | Description                    | Example                                               |
| -------- | ------------------------------ | ----------------------------------------------------- |
| `$and`   | All conditions must match      | `{ $and: [{ age: { $gt: 18 } }, { role: 'user' }] }`  |
| `$or`    | At least one condition matches | `{ $or: [{ role: 'admin' }, { role: 'moderator' }] }` |
| `$not`   | Inverts the query              | `{ $not: { age: { $lt: 18 } } }`                      |
| `$nor`   | None of the conditions match   | `{ $nor: [{ status: 'deleted' }, { banned: true }] }` |

### Element Operators

| Operator  | Description           | Example                        |
| --------- | --------------------- | ------------------------------ |
| `$exists` | Field exists (or not) | `{ email: { $exists: true } }` |
| `$type`   | Field type check      | `{ age: { $type: 'number' } }` |

Type values: `'string'`, `'number'`, `'boolean'`, `'array'`, `'object'`, `'null'`, `'undefined'`, `'date'`

### Array Operators

| Operator     | Description                     | Example                                              |
| ------------ | ------------------------------- | ---------------------------------------------------- |
| `$all`       | Array contains all values       | `{ tags: { $all: ['javascript', 'nodejs'] } }`       |
| `$size`      | Array has exact length          | `{ tags: { $size: 3 } }`                             |
| `$elemMatch` | Array contains matching element | `{ items: { $elemMatch: { price: { $gt: 100 } } } }` |

### Evaluation Operators

| Operator | Description                     | Example                                      |
| -------- | ------------------------------- | -------------------------------------------- |
| `$regex` | Regular expression match        | `{ name: { $regex: '^A', $options: 'i' } }`  |
| `$mod`   | Modulo operation                | `{ qty: { $mod: [4, 0] } }` (divisible by 4) |
| `$expr`  | Compare fields with expressions | `{ $expr: { $gt: ['$price', '$cost'] } }`    |

### Expression Operators (used in $expr)

#### Comparison

`$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`

```javascript
// Find products where price is less than MSRP
products.find({ $expr: { $lt: ['$price', '$msrp'] } });
```

#### Arithmetic

`$add`, `$subtract`, `$multiply`, `$divide`, `$mod`, `$abs`, `$floor`, `$ceil`, `$round`, `$trunc`, `$pow`, `$sqrt`, `$exp`, `$ln`, `$log`, `$log10`

```javascript
// Total value greater than 1000
products.find({
  $expr: { $gt: [{ $multiply: ['$price', '$quantity'] }, 1000] },
});

// Rounded to 2 decimals, MongoDB half-to-even rounding ($round: 10.5 -> 10, 11.5 -> 12)
products.aggregate([{ $project: { price: { $round: ['$price', 2] } } }]);

// Non-positive domain values throw, like MongoDB: $sqrt(-1), $ln(0), $log([0, 2])
products.find({ $expr: { $gte: [{ $sqrt: '$area' }, 5] } });

// pH value of a concentration sample
samples.aggregate([{ $project: { pH: { $multiply: [-1, { $log10: '$h3o' }] } } }]);
```

#### Bitwise

`$bitAnd`, `$bitOr`, `$bitXor`, `$bitNot`, `$rand`

```javascript
// Compose and test bit flags stored as integers
features.aggregate([
  {
    $project: {
      read: { $toBool: { $bitAnd: ['$flags', 4] } },
      write: { $toBool: { $bitAnd: ['$flags', 2] } },
      all: { $toBool: { $bitAnd: [{ $bitOr: ['$flags', 6] }, 6] } },
    },
  },
]);

// Flip a flag: $bitNot 2 -> -3
features.aggregate([{ $project: { flipped: { $bitXor: ['$flags', 2] } } }]);

// $rand returns a new random value in [0, 1) for every document
voters.find({ $expr: { $lt: [0.5, { $rand: {} }] } });
```

#### String

`$concat`, `$toLower`, `$toUpper`, `$substr`, `$substrCP`, `$strLenCP`, `$indexOfCP`, `$split`, `$trim`, `$ltrim`, `$rtrim`, `$regexMatch`, `$replaceAll`, `$strLenBytes`, `$indexOfBytes`, `$regexFind`, `$regexFindAll`, `$replaceOne`

```javascript
// Concatenate fields
users.find({
  $expr: { $eq: [{ $concat: ['$firstName', ' ', '$lastName'] }, 'John Doe'] },
});

// Normalize phone numbers
users.aggregate([{ $project: { phone: { $replaceAll: { input: '$phone', find: ' ', replacement: '' } } } }]);

// Byte-oriented variants: $strLenBytes counts UTF-8 bytes, $indexOfBytes returns a byte index
posts.aggregate([{ $project: { bytes: { $strLenBytes: '$title' } } }]);

// First regex match as { match, idx, captures } — idx is a code point index, null when nothing matches
posts.aggregate([{ $project: { tag: { $regexFind: { input: '$body', regex: '#(\\w+)' } } } }]);

// Every match as an array of { match, idx, captures } — empty array when nothing matches
posts.aggregate([{ $project: { tags: { $regexFindAll: { input: '$body', regex: '#(\\w+)' } } } }]);

// Replace the first occurrence only (a regex find replaces the first match, $replaceAll every one)
users.aggregate([{ $project: { name: { $replaceOne: { input: '$name', find: '  ', replacement: ' ' } } } }]);
```

#### Array

`$size`, `$arrayElemAt`, `$filter`, `$map`, `$reduce`, `$isArray`, `$first`, `$last`, `$slice`, `$concatArrays`, `$range`, `$zip`, `$sortArray`, `$maxN`, `$minN`

```javascript
// Products with more than 5 tags
products.find({ $expr: { $gt: [{ $size: '$tags' }, 5] } });

// Rest stops every 25 miles of a bike trip
distances.aggregate([{ $project: { city: 1, stops: { $range: [0, '$distance', 25] } } }]);

// Sort an array of embedded documents by a field (BSON type order)
engineers.aggregate([{ $project: { team: { $sortArray: { input: '$team', sortBy: { age: -1 } } } } }]);

// Top scores in descending order; $minN returns the smallest n in ascending order
players.aggregate([{ $project: { top: { $maxN: { n: 3, input: '$scores' } } } }]);
```

#### Set

`$setUnion`, `$setIntersection`, `$setDifference`, `$setEquals`, `$setIsSubset`, `$anyElementTrue`, `$allElementsTrue`

Set operators treat arrays as sets: order and duplicate entries are ignored, and the output contains no duplicates. Elements are compared for deep equality.

```javascript
// Posts whose tags include every required tag
posts.find({ $expr: { $setIsSubset: [['tech', 'hot'], '$tags'] } });

// Common tags of two lists, deduplicated
posts.aggregate([{ $project: { shared: { $setIntersection: ['$tags', '$featuredTags'] } } }]);
```

#### Date

`$year`, `$month`, `$dayOfMonth`, `$hour`, `$minute`, `$second`, `$dayOfWeek`, `$dayOfYear`, `$week`, `$isoWeek`, `$isoWeekYear`, `$isoDayOfWeek`, `$dateToString`, `$dateFromString`, `$dateAdd`, `$dateSubtract`, `$dateDiff`, `$dateTrunc`

```javascript
// Posts from 2024 — dates are stored as ISO strings, so $toDate converts first
posts.find({ $expr: { $eq: [{ $year: { $toDate: '$publishDate' } }, 2024] } });

// Format a date, and parse one back
posts.aggregate([
  {
    $project: {
      day: { $dateToString: { format: '%Y-%m-%d', date: { $toDate: '$publishDate' } } },
    },
  },
]);

// Parse log strings, keeping the raw value when parsing fails
logs.aggregate([
  {
    $project: { at: { $dateFromString: { dateString: '$timestamp', onError: '$timestamp' } } },
  },
]);

// Expected delivery 5 days after the order was placed
orders.aggregate([
  {
    $project: { dueDate: { $dateAdd: { startDate: { $toDate: '$createdAt' }, unit: 'day', amount: 5 } } },
  },
]);

// Group revenue by week, truncating timestamps to the week start
orders.aggregate([
  {
    $group: {
      _id: { week: { $dateTrunc: { date: { $toDate: '$createdAt' }, unit: 'week' } } },
      total: { $sum: '$amount' },
    },
  },
]);

// Days between placing and shipping
orders.aggregate([
  {
    $project: {
      days: { $dateDiff: { startDate: { $toDate: '$createdAt' }, endDate: { $toDate: '$shippedAt' }, unit: 'day' } },
    },
  },
]);
```

#### Conditional

`$cond`, `$ifNull`, `$switch`

```javascript
// Using $cond (if-then-else)
products.find({
  $expr: {
    $cond: [{ $gt: ['$stock', 0] }, { $eq: ['$status', 'available'] }, { $eq: ['$status', 'sold-out'] }],
  },
});
```

#### Type Conversion

`$toString`, `$toInt`, `$toDouble`, `$toDecimal`, `$toDate`, `$toBool`, `$toLong`, `$convert`, `$type`

Conversion follows MongoDB's `$convert` semantics: `null` and missing input return `null`, unsupported input throws.

```javascript
// Convert and compare
users.find({
  $expr: { $eq: [{ $toInt: '$age' }, 30] },
});

// $toDate accepts ISO-formatted strings only
users.find({
  $expr: { $gt: [{ $toDate: '$createdAt' }, { $toDate: '2026-01-01' }] },
});

// $convert with type name or BSON type number, onNull/onError fallbacks
orders.aggregate([
  {
    $project: {
      total: { $convert: { input: '$qty', to: 'int', onNull: 0 } },
      label: { $convert: { input: '$item', to: 2 } },
    },
  },
]);
```

// $type reports the value's type users.find({ $expr: { $eq: [{ $type: '$expiredAt' }, 'date'] } });

````

#### Documents

`$literal`, `$mergeObjects`, `$objectToArray`, `$getField`, `$setField`, `$unsetField`

```javascript
// Merge sub-documents into one
movies.aggregate([
  { $project: { title: 1, ratings: { $mergeObjects: ['$imdb', '$tomatoes'] } } },
]);

// Turn a dynamic document into [{ k, v }, ...] pairs
inventory.aggregate([
  { $project: { item: 1, warehouses: { $objectToArray: '$instock' } } },
]);

// Read and write fields whose names contain dots or dollar signs
inventory.find({
  $expr: { $gt: [{ $getField: 'price.usd' }, 200] },
});

inventory.aggregate([
  { $project: { doc: { $setField: { field: 'price.usd', input: '$$ROOT', value: '$price' } } } },
  { $project: { doc: { $unsetField: { field: 'price', input: '$doc' } } } },
]);
````

#### Variables

Inside `$expr` you can use MongoDB's system variables and define your own with `$let`. Dotted access works on all of them (`$$item.price`, `$$ROOT.user.name`).

| Variable         | Value                                                            |
| ---------------- | ---------------------------------------------------------------- |
| `$$ROOT`         | The full document being processed                                |
| `$$CURRENT`      | Same as `$$ROOT` (the document being processed)                  |
| `$$NOW`          | The current time as a `Date`                                     |
| `$$CLUSTER_TIME` | The current time as a `Date`                                     |
| `$$REMOVE`       | `undefined` — useful to conditionally omit a field in `$project` |

```javascript
// $let computes a value once and reuses it inside "in"
products.find({
  $expr: {
    $lt: [{ $let: { vars: { price: '$price' }, in: { $multiply: ['$$price', 0.9] } } }, 100],
  },
});
```

```javascript
// $$NOW: orders placed in the last 24 hours.
// Dates are stored as ISO strings, so $toDate converts them for comparison.
orders.find({
  $expr: { $gt: [{ $toDate: '$createdAt' }, { $subtract: ['$$NOW', 86400000] }] },
});

// $$ROOT reaches other fields of the same document, including nested ones
users.find({
  $expr: { $eq: ['$$ROOT.address.city', 'New York'] },
});
```

In aggregation `$project`, `$$REMOVE` omits a field conditionally:

```javascript
products.aggregate([
  {
    $project: {
      name: 1,
      stockNote: { $cond: [{ $gt: ['$stock', 0] }, 'in stock', '$$REMOVE'] },
    },
  },
]);
// => { name: 'Wireless Mouse' } when stock is 0 — no stockNote key at all
```

#### How `$expr` evaluates

- **Missing fields resolve to `null`** — `'$missingField'` evaluates as `null` and comparison operators handle it consistently with MongoDB (`$eq`/`$ne` compare missing as `null`).
- **`null` propagates through arithmetic** — any `null`/missing operand in `$add`, `$subtract`, `$multiply`, `$divide` or `$mod` makes the result `null`, and non-numeric operands throw, matching MongoDB.
- **Comparisons use the BSON type order** — `$lt`/`$lte`/`$gt`/`$gte`/`$in` order values as `null < numbers < strings < objects < arrays < booleans < dates`, so `{ $expr: { $lt: ['$price', 'abc'] } }` is `true` (numbers sort before strings), exactly like MongoDB.
- **Strict conversions** — `$toDate` accepts only ISO-formatted (`YYYY-MM-DD…`) strings, `$toInt` enforces the 32-bit range, `$toLong` the safe-integer range; invalid input throws instead of silently coercing.
- **Scoping inside `$filter`/`$map`/`$reduce`** — a bare `$field` refers to the **outer document**; the current element is available as `$$this` (or the custom `as` name), the accumulator as `$$value`, and `$$ROOT` works everywhere:

```javascript
// Filter high-value items: bare $premium reads the outer document,
// $$this reads the current element of the array
users.find({
  $expr: {
    $gt: [
      {
        $size: {
          $filter: {
            input: '$orders',
            as: 'order',
            cond: { $gt: ['$$order.total', 100] },
          },
        },
      },
      2,
    ],
  },
});
```

### Nested Properties

Use dot notation to query nested objects:

```javascript
const data = [
  { name: 'Alice', address: { city: 'New York', zip: '10001' } },
  { name: 'Bob', address: { city: 'Los Angeles', zip: '90001' } },
];

const collection = new Qar(data);

collection.find({ 'address.city': 'New York' }).toArray();
// => [{ name: 'Alice', ... }]
```

## Behavior Guarantees

- **Deep copies:** `find().toArray()`, `findOne`, `aggregate`, `distinct` and `toArray` return fresh data. Mutating a returned result never changes the caller-owned source array.
- **Strict validation:** unknown query, field and expression operators, unknown pipeline stages and invalid `$unwind`/`$lookup` specs throw an error, so typos fail fast instead of returning empty results. Invalid `$expr` operand shapes (for example a non-array `$eq` value) throw a parse-style error, matching MongoDB. Invalid query operator operands (for example a non-array `$in` value) evaluate to no match.
- **Object equality:** embedded object conditions ignore key order and compare `undefined` values precisely.
- **MongoDB null equality class:** a missing field, an explicit `undefined` and an explicit `null` are one equality class for `find`-style conditions — `{ field: null }`, `{ field: undefined }` and `{ $ne: null }` behave exactly like MongoDB (the common soft-delete idiom `{$ne: null}` matches only documents where the field exists and is not null). `$exists` still distinguishes a present `null` from a missing field. Aggregation `$eq`/`$ne` already used this semantics, so both paths agree.
- **Array element matching:** an array field matches an equality condition when the array itself or **any of its elements** equals it — `{ tags: 'b' }` matches `['a', 'b']`, and range operators (`$lt`/`$lte`/`$gt`/`$gte`) match element-wise too, like MongoDB's multikey semantics. `$elemMatch` supports scalar elements (`{ results: { $elemMatch: { $gte: 80, $lt: 85 } } }`), the `$and`/`$or`/`$nor`/`$not` logical operators over elements, and dotted paths.
- **Expression equality:** `$eq`/`$ne` compare a missing field as `null` and treat `NaN` as equal to itself. Embedded objects compare key-order-insensitively — MongoDB's aggregation `$eq` is key-order-sensitive, but Qar deliberately keeps this consistent with the query matcher above.
- **BSON type ordering:** comparisons (`$lt`/`$lte`/`$gt`/`$gte`/`$in`), `sort()` and `$group` `$min`/`$max` use MongoDB's canonical type order — `null < numbers < strings < objects < arrays < booleans < dates` — so mixed-type comparisons return the same result as MongoDB, and sorting mixed types is deterministic. `$group` `$min`/`$max` ignore `null` and missing values and return `null` when no other value exists.
- **BSON type ordering:** comparisons (`$lt`/`$lte`/`$gt`/`$gte`/`$in`), `sort()` and `$group` `$min`/`$max` use MongoDB's canonical type order — `null < numbers < strings < objects < arrays < booleans < dates` — so mixed-type comparisons return the same result as MongoDB, and sorting mixed types is deterministic. Sorting an array field compares its smallest element on ascending sorts and its largest element on descending sorts; an empty array sorts before `null`/missing values, like MongoDB.
- **Projection modes:** projections are either all-inclusion (`1`/`true`/`$elemMatch`/`field.$`) or all-exclusion (`0`/`false`/`$slice`); mixing the two throws, except `_id`, which may be excluded from an inclusion projection like MongoDB. Any other value throws instead of silently degrading. `$slice` is an exclusion projection: other fields pass through untouched. Nested object specs (`{ field: { nested: 1 } }`) behave exactly like their dotted form (`{ 'field.nested': 1 }`).
- **Expression date arithmetic:** `$add`/`$subtract` support `date ± number` → date and `date − date` → milliseconds, like MongoDB.
- **Grouping and join keys:** `$group` `_id` values and `$lookup` field values are matched by type and structure, not by string coercion. `1` and `"1"` stay separate, embedded objects ignore key order and arrays compare element by element. A missing group key groups together with `null`, like MongoDB. Only plain data is supported as a key: `RegExp`, `Map`, `Set`, `BigInt`, functions and symbols throw an error.
- **Group accumulators:** `$group` requires `_id` and known accumulators (`$sum`, `$avg`, `$min`, `$max`, `$push`, `$first`, `$last`, `$addToSet`, `$count`) and throws on anything else, so typo'd accumulators fail fast. `$push` and `$addToSet` skip missing values; `$addToSet` dedupes by deep equality keeping first-seen order; `$first`/`$last`/`$min`/`$max` return `null` for missing results. `$unwind` output omits the field for missing paths and empty arrays under `preserveNullAndEmptyArrays` (only real `null` values keep the field as `null`), and `includeArrayIndex` names a field holding the element index.
- **Aggregation projection and joins:** the aggregation `$project` stage accepts `1`/`true` as include and `0`/`false` as exclude values, throws on mixing (except `_id`) and on unsupported values, and omits computed fields that resolve to missing (like `$$REMOVE`). `$lookup` treats a missing or `null` value on either side as `null` for matching, matches array-valued fields through their elements (and whole arrays structurally), deduplicates matches for array local fields, and writes dotted `as` paths as nested fields.
- **Numeric accumulators:** `$sum` and `$avg` count only actual numbers. `null`, strings (including numeric strings), booleans and `NaN` are ignored; `$avg` returns `null` when a group has no numeric values.

## Error Handling

Qar fails fast: shapes that MongoDB rejects throw an error instead of silently returning empty or wrong results.

| Situation                                                                      | What happens                      |
| ------------------------------------------------------------------------------ | --------------------------------- |
| Unknown query / projection / expression operator                               | Throws (typo safety)              |
| Unknown aggregation pipeline stage                                             | Throws                            |
| Invalid `$unwind` or `$lookup` spec                                            | Throws                            |
| Unknown or malformed `$group` accumulator / missing `_id`                       | Throws, like MongoDB              |
| Mixing inclusion and exclusion in a `$project` (except `_id`)                   | Throws, like MongoDB              |
| Unsupported `$project` value (e.g. `{ field: 'x' }`)                            | Throws, like MongoDB              |
| Mixing inclusion and exclusion projection fields (except `_id`)                | Throws, like MongoDB              |
| Unsupported projection value (e.g. `{ field: 'foo' }`)                         | Throws, like MongoDB              |
| Invalid `$slice` projection spec (wrong length, non-numeric, non-positive limit) | Throws, like MongoDB            |
| Invalid `$expr` operand shape (e.g. non-array `$eq` value)                     | Throws, like MongoDB              |
| Non-numeric operand in `$add` / `$subtract` / `$multiply` / `$divide` / `$mod` | Throws, like MongoDB              |
| `$divide` or `$mod` by zero                                                    | Throws                            |
| Unsupported input in `$toDate` / `$toInt` / `$toString` / …                    | Throws, like MongoDB's `$convert` |
| Invalid query operator operand (e.g. non-array `$in` value)                    | Evaluates to no match             |
| `null` / missing input in `$to*` conversions                                   | Returns `null`, like `$convert`   |

```javascript
// This throws — '$multipy' is not a known operator (typo safety)
products.find({ $expr: { $multipy: ['$price', 2] } });
// Error: [expressions] unknown operator: $multipy
```

## Field Projection

Control which fields are returned in results.

### Include/Exclude Fields

```javascript
// Include only specific fields
users.find({}, { name: 1, email: 1 });
// => [{ _id: 1, name: 'Alice', email: 'alice@...' }, ...]

// Exclude _id
users.find({}, { name: 1, email: 1, _id: 0 });
// => [{ name: 'Alice', email: 'alice@...' }, ...]

// Exclude specific fields
users.find({}, { password: 0, secretKey: 0 });
// => All fields except password and secretKey
```

### Array Slicing with $slice

Limit array elements returned. `$slice` is an exclusion projection: every other field passes through untouched, and `_id` may still be excluded alongside it.

```javascript
// Get only first 3 comments
posts.find({}, { title: 1, comments: { $slice: 3 } });

// Get last 5 items
posts.find({}, { title: 1, recentViews: { $slice: -5 } });

// Multiple slices
posts.find(
  {},
  {
    title: 1,
    comments: { $slice: 3 },
    tags: { $slice: 5 },
  },
);

// [skip, limit] form: skip the first 2, then take up to 3
posts.find({}, { comments: { $slice: [2, 3] } });

// Invalid specs (wrong lengths, non-numeric values, non-positive limits) throw
```

### Nested and Dotted Paths

Nested object specs and dotted paths are interchangeable, and array fields are traversed element-wise like MongoDB:

```javascript
// Both of these project only 'instock.qty' from every array element
inventory.find({}, { 'instock.qty': 1 });
inventory.find({}, { instock: { qty: 1 } });
// => [{ instock: [{ qty: 35 }, { qty: 15 }] }, ...]

// Exclusion removes the subfield from every array element
inventory.find({}, { 'instock.warehouse': 0 });

// A numeric segment addresses an array element directly
inventory.find({}, { 'instock.0.qty': 1 });
```

### Positional Operator ($)

Return only the first matching array element:

```javascript
// Only return the first comment by Alice
posts.find({ 'comments.author': 'Alice' }, { 'comments.$': 1 });
```

### $elemMatch Projection

Return only the first array element matching a condition:

```javascript
// Only return comments with more than 10 likes
posts.find(
  {},
  {
    title: 1,
    comments: { $elemMatch: { likes: { $gt: 10 } } },
  },
);
```

## Index Management (Large Datasets)

Qar maintains indexes per `Qar` instance. You create them explicitly; the query planner then selects a usable index automatically. Indexes accelerate candidate selection, while Qar's normal matcher still evaluates the complete query — so an index never changes which documents a query returns, only how quickly they are found.

### Creating Indexes

Indexes are declared with `createIndex()`, passing a key pattern where the field name is the key and `1` / `-1` marks ascending or descending direction. A single field gives a single-field index; several fields give a compound index:

```javascript
const users = new Qar([
  { id: 1, tenantId: 'tenant-a', email: 'alice@example.com', active: true, age: 30, tags: ['admin', 'editor'] },
  { id: 2, tenantId: 'tenant-a', email: 'bob@example.com', active: true, age: 22, tags: ['editor'] },
  { id: 3, tenantId: 'tenant-b', email: 'carol@example.com', active: false, age: 41, tags: ['viewer'] },
]);

// Single-field index
users.createIndex({ email: 1 });

// Compound index on three fields
users.createIndex({ tenantId: 1, active: 1, age: -1 });
```

**Key order is significant.** The planner uses a compound index from its leftmost field onward: equality predicates may extend the prefix, and a range predicate may be used on the next field. For example, a query on `active` alone cannot use an index beginning with `tenantId`.

Indexes are managed per instance with:

```javascript
users.getIndexes(); // list existing indexes
users.dropIndex('email_1'); // drop by index name
users.dropIndex({ tenantId: 1, active: 1, age: -1 }); // drop by key pattern
users.dropIndexes(); // drop all indexes
```

### Index Options

`createIndex()` accepts an options object as its second argument. Each option is optional:

```javascript
users.createIndex({ email: 1 }, { name: 'unique_email', unique: true });
users.createIndex({ active: 1 }, { sparse: true });
users.createIndex({ tenantId: 1, active: 1 }, { partialFilterExpression: { active: true } });
```

| Option | What it does |
| --- | --- |
| `name` | Explicit index name (used by `dropIndex()`). Otherwise the key pattern implies the name, e.g. `email_1`. |
| `unique` | Rejects documents that produce a duplicate complete index-key tuple. |
| `sparse` | Omits documents where an indexed field path is missing. |
| `partialFilterExpression` | Indexes only documents matching a filter. |

**Unique indexes** validate complete index-key tuples when the index is created. A few details are worth knowing:

- In a **non-sparse** unique index, a missing field and an explicit `null` share the same key; an explicit `undefined` remains distinct.
- A **sparse** unique index checks only the documents included in the sparse index.
- A **partial** unique index checks only the documents matching its filter.

**Lookup semantics** stay consistent with the matcher: equality lookups for the null equality class (`null`, `undefined`, missing) consult both key forms, so an indexed `{ field: null }` query returns the same documents as an unindexed scan. A **sparse** index omits the missing-field documents, so it cannot serve null-class equality lookups or `$in` lists that contain `null`/`undefined` (the lookup would miss the omitted documents) and the query falls back to a scan; with an equality prefix on the leading fields it serves the prefix documents as a superset the matcher filters down.

**Sparse indexes** omit a document only when _every_ indexed field path is missing:

- For a compound sparse index, the document is included when at least one indexed path exists; missing components are represented as `null` in the compound key.
- Explicit `undefined` and `null` count as present values and remain indexed.

**Partial indexes** (`partialFilterExpression`) restrict the index to a subset of documents:

- The filter must be a non-empty, flat set of field predicates. Top-level logical filter expressions are not supported.
- `sparse` cannot be combined with a partial filter.
- The planner uses a partial index only when the query contains conditions that _exactly prove_ the indexed filter. Stronger-but-different predicates and logical query forms fall back to a scan.

### How the Query Planner Uses Indexes

When you query, the planner inspects the query's conditions and looks for an index it can serve them from. If none fits, it falls back to a scan, and Qar's normal matcher still evaluates the complete query either way.

**Equality prefix.** The planner uses a compound index from its leftmost field onward: equality predicates may extend the prefix, and a range predicate may be used on the next field.

**Supported operators.** Equality, `$eq`, `$in`, `$all`, `$gt`, `$gte`, `$lt` and `$lte` can all use suitable indexes.

**Range bounds.** Range scans support number, string and boolean bounds. Date values are supported internally by the index manager, but the public constructor currently rejects `Date` objects in source data.

**Multikey (array) fields.** Array-valued fields are indexed by their distinct elements and by the whole array value:

- The planner can build candidate unions with `$in` and candidate intersections with `$all`.
- The final Qar matcher still applies its own array semantics, so a scalar equality condition does not match an array element.
- A compound multikey index rejects a document that has array values in more than one indexed field.

**Scan fallbacks.** Some queries cannot be served from an index and always scan:

- `$nin`
- Range predicates on an index containing array values
- Queries whose conditions do not exactly prove a partial index's filter (for example stronger-but-different predicates or logical query forms)

**Which methods benefit.** Automatic index selection applies to `find()`, `findOne()`, `count()`, `exists()`, `distinct()`, and a first-stage aggregation `$match`. Compound key order and dotted field paths are preserved.

**What is not supported.** Index direction is retained in metadata, but indexes do not currently accelerate sorting. Index intersection and query-plan diagnostics are not implemented.

### Index Maintenance

**Index maintenance is the caller's responsibility.** Qar retains the original source-array reference and does not observe external mutations. If you insert, remove or reorder documents, or change an indexed field, rebuild or drop the affected indexes yourself. An out-of-date index can omit valid results.

Queries without a suitable index continue to use a full collection scan, so a stale index is a correctness risk, not just a performance one.

## Aggregation Pipeline

Perform advanced data processing with aggregation pipelines.

### Stages

#### $match

Filter documents (same syntax as `find()`):

```javascript
users.aggregate([{ $match: { age: { $gte: 18 } } }]);
```

#### $group

Group documents and calculate aggregated values:

```javascript
// Count users by role
users.aggregate([
  {
    $group: {
      _id: '$role',
      count: { $sum: 1 },
    },
  },
]);

// Multiple aggregations
products.aggregate([
  {
    $group: {
      _id: '$category',
      totalProducts: { $sum: 1 },
      avgPrice: { $avg: '$price' },
      maxPrice: { $max: '$price' },
      minPrice: { $min: '$price' },
    },
  },
]);
```

**Accumulator Operators:**

- `$sum` - Sum values
- `$avg` - Calculate average
- `$max` - Maximum value
- `$min` - Minimum value
- `$push` - Build array of values
- `$first` - First value in group
- `$last` - Last value in group

#### $sort

Sort documents:

```javascript
users.aggregate([{ $group: { _id: '$city', count: { $sum: 1 } } }, { $sort: { count: -1 } }]);
```

#### $project

Reshape documents and create computed fields. Include values are `1` or `true`, exclusion values are `0` or `false`; mixing the two throws, except `_id`, which may be excluded from an inclusion `$project`. Unsupported values throw, and computed fields that resolve to missing are omitted:

```javascript
users.aggregate([
  {
    $project: {
      name: 1,
      email: true,
      fullName: { $concat: ['$firstName', ' ', '$lastName'] },
    },
  },
]);
```

#### $limit

Limit number of documents:

```javascript
users.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 5 }]);
```

#### $unwind

Deconstruct an array field into separate documents:

```javascript
const posts = new Qar([
  { title: 'Post 1', tags: ['js', 'node'] },
  { title: 'Post 2', tags: ['react', 'js'] },
]);

posts.aggregate([{ $unwind: '$tags' }, { $group: { _id: '$tags', count: { $sum: 1 } } }]);
// => [{ _id: 'js', count: 2 }, { _id: 'node', count: 1 }, { _id: 'react', count: 1 }]
```

You may also pass an options object instead of a string. The runtime accepts `path` (or the aliases `$path` or `field`), an optional `preserveNullAndEmptyArrays` boolean and an optional `includeArrayIndex` field name. When `preserveNullAndEmptyArrays` is `true`, documents with a `null` value keep the field as `null`; documents missing the field or having empty arrays are preserved with the field **omitted**, like MongoDB. `includeArrayIndex` names a new field holding the element index (`null` on preserved documents).

```javascript
// Using object form with aliases and preserveNullAndEmptyArrays
posts.aggregate([
  { $unwind: { path: '$tags', preserveNullAndEmptyArrays: true } },
  { $group: { _id: '$tags', count: { $sum: 1 } } },
]);

// Track element positions
posts.aggregate([{ $unwind: { path: '$tags', includeArrayIndex: 'tagIndex' } }]);
```

### Complete Example

```javascript
// Analyze product sales by category
const salesReport = products.aggregate([
  // Filter in-stock products
  { $match: { inStock: true } },

  // Calculate total value per product
  {
    $project: {
      category: 1,
      totalValue: { $multiply: ['$price', '$quantity'] },
    },
  },

  // Group by category
  {
    $group: {
      _id: '$category',
      totalRevenue: { $sum: '$totalValue' },
      productCount: { $sum: 1 },
      avgValue: { $avg: '$totalValue' },
    },
  },

  // Sort by revenue
  { $sort: { totalRevenue: -1 } },

  // Skip first 2 categories
  { $skip: 2 },

  // Top 10 categories
  { $limit: 10 },
]);
```

### Pipeline Stages

| Stage      | Description                  |
| ---------- | ---------------------------- |
| `$match`   | Filter documents             |
| `$group`   | Group and aggregate          |
| `$sort`    | Sort documents               |
| `$project` | Reshape documents            |
| `$limit`   | Limit results                |
| `$skip`    | Skip N documents             |
| `$unwind`  | Deconstruct array            |
| `$lookup`  | Join with another collection |

### $skip Stage

Skips the specified number of documents.

```javascript
products.aggregate([
  { $match: { inStock: true } },
  { $sort: { price: -1 } },
  { $skip: 5 }, // Skip top 5 most expensive
  { $limit: 10 }, // Get next 10
]);
```

### $lookup Stage (Join)

Performs a left outer join to another collection.

```javascript
const orders = new Qar(ordersData);
const users = new Qar(usersData);

// Join orders with users
const ordersWithUsers = orders.aggregate([
  {
    $lookup: {
      from: users, // Target collection (Qar instance or array)
      localField: 'userId', // Field in orders
      foreignField: '_id', // Field in users
      as: 'user', // Output array field
    },
  },
  { $unwind: '$user' }, // Flatten the joined array
  { $project: { orderId: 1, 'user.name': 1, 'user.email': 1, total: 1 } },
]);
```

> **Note:** The `from` parameter can be either a Qar instance or a plain array of objects. Both `localField` and `foreignField` support dot notation for nested fields. A missing or `null` value on either side is treated as `null` for matching (so a missing local field matches foreign documents with a missing or `null` foreign field), and array-valued fields match through their elements, like MongoDB. The `as` field may be a dotted path, creating nested output fields.

## Examples

### JS App Static Data

Perfect for querying JSON data in JavaScript applications:

```javascript
// app/products/page.tsx
import productsData from '@/data/products.json';
import Qar from 'qarjs';

const products = new Qar(productsData);

export default function ProductsPage({ searchParams }) {
  const filtered = products
    .find({
      category: searchParams.category,
      price: { $lte: Number(searchParams.maxPrice) || 1000 },
      inStock: true,
    })
    .sort({ price: 1 })
    .skip((Number(searchParams.page) - 1) * 20)
    .limit(20)
    .toArray();

  return <ProductList items={filtered} />;
}
```

### API Routes

```javascript
// app/api/search/route.ts
import data from '@/data/items.json';
import Qar from 'qarjs';

const items = new Qar(data);

export async function GET(request) {
  const q = request.nextUrl.searchParams.get('q');

  const results = items
    .find({
      $or: [{ name: { $regex: q, $options: 'i' } }, { description: { $regex: q, $options: 'i' } }],
    })
    .limit(50)
    .toArray();

  return Response.json(results);
}
```

### Static Site Generation

```javascript
import blogPosts from './posts.json';
import Qar from 'qarjs';

const posts = new Qar(blogPosts);

// Get published posts by category
const techPosts = posts
  .find({
    category: 'technology',
    published: true,
    publishDate: { $lte: new Date().toISOString() },
  })
  .sort({ publishDate: -1 })
  .toArray();

// Get featured post
const featured = posts.findOne({ featured: true });

// Count drafts
const draftCount = posts.count({ published: false });

// Get all categories with post counts
const categories = posts.aggregate([
  { $match: { published: true } },
  { $group: { _id: '$category', count: { $sum: 1 } } },
  { $sort: { count: -1 } },
]);
```

## Why Qar over alternatives?

| Feature               | Qar      | mingo      | sift.js | lodash   |
| --------------------- | -------- | ---------- | ------- | -------- |
| MongoDB-style queries | ✅       | ✅         | ✅      | ❌       |
| Chainable API         | ✅       | ⚠️ Limited | ❌      | ✅       |
| Aggregation pipeline  | ✅       | ✅         | ❌      | ❌       |
| Field projection      | ✅       | ✅         | ❌      | ❌       |
| Expression operators  | ✅ 108   | ✅         | ❌      | ❌       |
| Zero dependencies     | ✅       | ✅         | ✅      | ❌       |
| Bundle size (gzipped) | ✅ ~16KB | ❌ ~33KB   | ✅ ~3KB | ❌ ~26KB |

Bundle sizes are measured the same way for every library: a full, minified ESM bundle built with esbuild and gzipped at level 9. For mingo this includes its complete default operator context; tree-shaking a custom context can reduce it.

**Qar is perfect when you:**

- Work with static JSON data in JavaScript applications or static sites
- Want MongoDB-style queries without a database
- Need aggregation and data transformation
- Want a clean, intuitive API
- Care about bundle size

**Not recommended for:**

- Very large datasets - use a real database
- Real-time data updates - use a database with subscriptions
- Complex JOIN operations across multiple collections

## Advanced Examples

### Complex Queries

```javascript
const users = new Qar(userData);

// Find active admins or moderators over 25
users
  .find({
    $and: [{ age: { $gt: 25 } }, { status: 'active' }, { $or: [{ role: 'admin' }, { role: 'moderator' }] }],
  })
  .toArray();

// Users NOT in specific roles
users
  .find({
    $nor: [{ role: 'guest' }, { role: 'banned' }],
  })
  .toArray();

// Regex search (case-insensitive)
users
  .find({
    email: { $regex: '@gmail\\.com$', $options: 'i' },
  })
  .toArray();

// Compare fields
products
  .find({
    $expr: { $lt: ['$currentPrice', '$originalPrice'] },
  })
  .toArray();
```

### Pagination

```javascript
const page = 2;
const pageSize = 20;

const results = products
  .find({ category: 'electronics' })
  .sort({ price: 1 })
  .skip((page - 1) * pageSize)
  .limit(pageSize)
  .toArray();

const total = products.count({ category: 'electronics' });
const totalPages = Math.ceil(total / pageSize);
```

### Multiple Collections

Each `Qar` instance wraps one array, but you can query them together with `$lookup` in an aggregation pipeline:

```javascript
const products = new Qar(productsData);
const orders = new Qar(ordersData);
const users = new Qar(usersData);

// Join orders with users and enrich with product info
const result = orders.aggregate([
  {
    $lookup: {
      from: users,
      localField: 'userId',
      foreignField: '_id',
      as: 'user',
    },
  },
  { $unwind: '$user' },
  {
    $project: {
      orderId: 1,
      total: 1,
      customerName: '$user.name',
      customerEmail: '$user.email',
    },
  },
  { $sort: { total: -1 } },
  { $limit: 10 },
]);

// Or query each collection independently
const electronics = products.find({ category: 'electronics' }).toArray();
const admins = users.find({ role: 'admin' }).toArray();
```

## TypeScript

Full TypeScript support included:

```typescript
import Qar from 'qarjs';

interface User {
  id: number;
  name: string;
  age: number;
  role: 'user' | 'admin';
}

const users = new Qar<User>(userData);

// Type-safe queries
const result = users.find({ age: { $gt: 25 } }).toArray(); // User[]
const admin = users.findOne({ role: 'admin' }); // User | null
const roles = users.distinct('role'); // string[]
```

## Browser Support

Works in all modern browsers and Node.js environments:

- Chrome/Edge: ✅
- Firefox: ✅
- Safari: ✅
- Node.js: ✅ (v14+)

## Guidelines

See [Code of Conduct](./CODE_OF_CONDUCT.md), [Contributing](./CONTRIBUTING.md), and [Security Policy](./SECURITY.md).

## License

MIT License © 2026 [Zsolt Tövis](https://github.com/toviszsolt)

---

If you find this project useful, please consider sponsoring me by: [Donate&nbsp;via&nbsp;GitHub](https://github.com/sponsors/toviszsolt) / [Donate&nbsp;via&nbsp;PayPal](https://www.paypal.com/paypalme/toviszsolt) / [Give&nbsp;the&nbsp;repo&nbsp;a&nbsp;Star](https://github.com/toviszsolt/qar) / [Follow&nbsp;me&nbsp;on&nbsp;GitHub](https://github.com/toviszsolt) / [Share&nbsp;the&nbsp;project&nbsp;on&nbsp;X](https://twitter.com/intent/tweet?text=Check%20out%20Qar%20-%20MongoDB-style%20queries%20for%20plain%20JavaScript%20arrays!%20Perfect%20for%20JS%20apps%20and%20static%20sites.%20https://github.com/toviszsolt/qar)

Made with ❤️ for developers who love clean APIs and don't need a heavy library with tons of dependencies.
