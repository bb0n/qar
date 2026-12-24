import { isPlainObject } from './object.js';
import { typeOf } from './typeOf.js';

const validateDatabaseLike = (value, path = '', ancestors = new WeakSet()) => {
  const type = typeOf(value);

  if (['null', 'undefined', 'string', 'number', 'boolean'].includes(type)) return;

  if (type === 'array') {
    if (ancestors.has(value)) {
      throw new TypeError(`${path}: circular reference not allowed (database-like values must be trees)`);
    }
    ancestors.add(value);
    for (let i = 0; i < value.length; i++) {
      validateDatabaseLike(value[i], `${path}/${i}`, ancestors);
    }
    ancestors.delete(value);
    return;
  }

  if (isPlainObject(value)) {
    if (ancestors.has(value)) {
      throw new TypeError(`${path}: circular reference not allowed (database-like values must be trees)`);
    }
    ancestors.add(value);
    for (const key of Object.keys(value)) {
      validateDatabaseLike(value[key], `${path}/${key}`, ancestors);
    }
    ancestors.delete(value);
    return;
  }

  const constructorName = value.constructor?.name ?? type;
  throw new TypeError(
    `${path || '(root)'}: ${constructorName} not allowed (database-like types only: null, undefined, string, number, boolean, Array, plain Object)`,
  );
};

export { isPlainObject, validateDatabaseLike };
