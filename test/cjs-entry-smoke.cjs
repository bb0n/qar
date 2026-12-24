const assert = require('assert');
const Qar = require('..');

assert.strictEqual(typeof Qar, 'function');
assert.strictEqual(Qar.default, Qar);

const users = new Qar([
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
]);

assert.deepStrictEqual(users.find({ id: 1 }).toArray(), [{ id: 1, name: 'Alice' }]);
