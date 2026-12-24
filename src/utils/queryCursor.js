import { applyQuery } from './applyQuery.js';
import { sortDocuments } from './object.js';
import { projectCollection } from './projection.js';
import { typeOf } from './typeOf.js';

class QueryCursor {
  constructor(items = [], query = {}, projection = null, indexManager = null) {
    this._items = items || [];
    this._query = query || {};
    this._projection = projection || null;
    this._indexManager = indexManager;
    this._sortSpec = null;
    this._skip = 0;
    this._limit = null;
  }

  sort(spec = {}) {
    // An invalid sort spec must fail loudly: a silently dropped sort returns
    // unsorted results while the caller explicitly requested an order.
    if (typeOf(spec) !== 'object') {
      throw new TypeError('Invalid sort spec: expected an object of field/direction pairs');
    }
    this._sortSpec = spec;
    return this;
  }

  project(spec = null) {
    this._projection = spec && typeOf(spec) === 'object' ? spec : this._projection;
    return this;
  }

  skip(n = 0) {
    this._skip = Math.max(0, parseInt(String(n), 10) || 0);
    return this;
  }

  limit(n = 0) {
    const val = Number(n);
    // A negative limit returns up to |n| documents, like MongoDB.
    this._limit = Number.isFinite(val) && val !== 0 ? Math.floor(Math.abs(val)) : null;
    return this;
  }

  toArray() {
    const queried = applyQuery(this._items, this._query, { indexManager: this._indexManager });
    const sorted = this._sortSpec ? sortDocuments(queried, this._sortSpec) : queried;
    const skipped = this._skip && this._skip > 0 ? sorted.slice(this._skip) : sorted;
    const limited = this._limit != null ? skipped.slice(0, this._limit) : skipped;
    // projectCollection also deep-copies results when no projection is set.
    return projectCollection(limited, this._projection, this._query);
  }

  static from(items, query = {}, projection = null, indexManager = null) {
    return new QueryCursor(items, query, projection, indexManager);
  }
}

export { QueryCursor };
