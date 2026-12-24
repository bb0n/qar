import { aggregate as runAggregate } from './utils/aggregate.js';
import { applyQuery } from './utils/applyQuery.js';
import { IndexManager } from './utils/indexManager.js';
import { deepEqual, objClone, objValueResolve } from './utils/object.js';
import { QueryCursor } from './utils/queryCursor.js';
import { typeOf } from './utils/typeOf.js';
import { validateDatabaseLike } from './utils/validate.js';

export default class Qar {
  constructor(items = []) {
    if (typeOf(items) !== 'array') {
      throw new TypeError('Items must be an array of objects');
    }
    validateDatabaseLike(items, '/items');
    this._items = items;
    this._indexManager = new IndexManager(this._items);
  }

  createIndex(keys, options = {}) {
    return this._indexManager.createIndex(keys, options);
  }

  getIndexes() {
    return this._indexManager.getIndexes();
  }

  dropIndex(index) {
    return this._indexManager.dropIndex(index);
  }

  dropIndexes() {
    return this._indexManager.dropIndexes();
  }

  find(query = {}, projection) {
    return QueryCursor.from(this._items, query, projection, this._indexManager);
  }

  findOne(query = {}, projection) {
    const res = this.find(query, projection).limit(1).toArray();
    return res.length > 0 ? res[0] : null;
  }

  count(query = {}) {
    return applyQuery(this._items, query, { indexManager: this._indexManager }).length;
  }

  exists(query = {}) {
    const filtered = applyQuery(this._items, query, { indexManager: this._indexManager });
    return filtered.length > 0;
  }

  distinct(field, query = {}) {
    if (!field) return [];
    const filtered = applyQuery(this._items, query, { indexManager: this._indexManager });
    const distinctItems = [];
    const addValue = (value) => {
      if (value === undefined) return;
      if (!distinctItems.some((existing) => deepEqual(existing, value))) distinctItems.push(value);
    };
    for (const item of filtered) {
      const itemValue =
        typeOf(field) === 'string' && field.startsWith('$')
          ? objValueResolve(item, field.slice(1))
          : objValueResolve(item, field);
      // MongoDB's distinct treats each element of an array field as a separate value.
      if (typeOf(itemValue) === 'array') {
        for (const element of itemValue) addValue(element);
      } else {
        addValue(itemValue);
      }
    }
    return distinctItems.map((value) => objClone(value));
  }

  aggregate(pipeline = []) {
    return runAggregate(this._items, pipeline, this._indexManager);
  }

  toArray() {
    return typeOf(this._items) === 'array' ? this._items.map((it) => objClone(it)) : [];
  }
}
