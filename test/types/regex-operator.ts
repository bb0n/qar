import Qar from '../../dist/qar.js';

type User = {
  name: string;
  email: string;
};

const users = new Qar<User>([{ name: 'Alice', email: 'alice@example.com' }]);

// String patterns (with flags in $options) are the supported form.
const matches: User[] = users.find({ email: { $regex: '^alice', $options: 'i' } }).toArray();

// @ts-expect-error $regex accepts string patterns only; a RegExp object matches nothing at runtime.
users.find({ email: { $regex: /alice/i } });

console.log(matches.length >= 0);
