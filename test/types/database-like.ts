import Qar, { type DatabaseLikeValue } from '../../dist/qar.js';

interface User {
  name: string;
  createdAt: string;
}
type Post = { title: string; tags: string[]; meta: { views: number } | null };

// Plain-object documents (aliases and interfaces, nested arrays and objects, unions) are accepted.
const users = new Qar<User>([{ name: 'Alice', createdAt: '2024-01-01' }]);
const posts = new Qar<Post>([{ title: 'Hi', tags: ['a'], meta: { views: 3 } }]);
const empty: Qar<User> = new Qar<User>([]);
const inferred = new Qar([{ name: 'Bob', createdAt: '2024-01-02' }]);
const mapped: DatabaseLikeValue<User> = { name: 'Carol', createdAt: '2024-01-03' };
const names: string[] = users.find({ name: { $regex: '^A' } }).toArray().map((u) => u.name);

// @ts-expect-error Stored items must be database-like: the runtime rejects Date values inside items.
new Qar([{ createdAt: new Date() }]);

// @ts-expect-error A function value anywhere inside items throws at runtime.
new Qar([{ run: () => undefined }]);

// @ts-expect-error A RegExp value anywhere inside items throws at runtime.
new Qar([{ pattern: /a/ }]);

// @ts-expect-error A Map value anywhere inside items throws at runtime.
new Qar([{ mapping: new Map() }]);

// @ts-expect-error A Date value nested inside arrays/objects throws at runtime.
new Qar([{ deep: { when: new Date() } }]);

console.log(users, posts, empty, inferred, mapped, names.length);
