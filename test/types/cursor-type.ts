import Qar, { type QueryCursor } from '../../dist/qar.js';

type User = {
  name: string;
  age: number;
};

const users = new Qar<User>([
  { name: 'Alice', age: 30 },
  { name: 'Bob', age: 25 },
]);

// The cursor returned by find() can be named, annotated and passed around.
const cursor: QueryCursor<User> = users.find({ age: { $gt: 28 } });
const rows: User[] = cursor.sort({ age: 1 }).skip(0).limit(10).toArray();

// Wrapper functions can type the cursor instead of falling back to ReturnType workarounds.
function drain<T>(source: QueryCursor<T>): T[] {
  return source.toArray();
}

const all = drain(users.find({}));
const first: User | null = users.findOne({});

console.log(rows, all, first);
