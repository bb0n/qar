import Qar, { type UnwindOptions } from '../../dist/qar.js';

type Post = {
  title: string;
  tags: string[];
};

const posts = new Qar<Post>([{ title: 'Hi', tags: ['a', 'b'] }]);

// All three runtime path aliases typecheck.
const withPath = posts.aggregate([{ $unwind: { path: '$tags' } }]);
const withDollarPath = posts.aggregate([{ $unwind: { $path: 'tags', preserveNullAndEmptyArrays: true } }]);
const withField = posts.aggregate([{ $unwind: { field: '$tags' } }]);
const stringForm = posts.aggregate([{ $unwind: 'tags' }]);

const options: UnwindOptions = { path: 'tags' };

// @ts-expect-error $unwind requires a path (path, $path or field) — the runtime throws without one.
posts.aggregate([{ $unwind: { preserveNullAndEmptyArrays: true } }]);

// @ts-expect-error Exactly one path alias may be set.
posts.aggregate([{ $unwind: { path: 'tags', field: 'tags' } }]);

console.log(withPath, withDollarPath, withField, stringForm, options);
