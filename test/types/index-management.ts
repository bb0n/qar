import Qar, {
  type DropIndexResult,
  type IndexDescription,
  type IndexOptions,
  type PartialFilterExpression,
} from '../../dist/qar.js';

type User = {
  tenantId: string;
  email: string;
  active: boolean;
  age: number;
};

const users = new Qar<User>([]);

// Valid single-field, compound, unique, sparse and partial indexes.
const emailIndexName: string = users.createIndex({ email: 1 });
users.createIndex({ tenantId: 1, active: 1, age: -1 }, { name: 'tenant_active_age' });
users.createIndex({ email: 1 }, { unique: true });
users.createIndex({ active: 1 }, { sparse: true });

const activeOnly: PartialFilterExpression = { active: true };
const partialOptions: IndexOptions = { partialFilterExpression: activeOnly };
users.createIndex({ tenantId: 1, active: 1 }, partialOptions);
users.createIndex({ tenantId: 1, active: 1 }, {
  sparse: false,
  partialFilterExpression: { active: true },
});

// Metadata and drop results match the runtime API.
const indexes: IndexDescription[] = users.getIndexes();
const dropResult: DropIndexResult = users.dropIndex(emailIndexName);
users.dropIndex({ tenantId: 1, active: 1, age: -1 });
users.dropIndexes();

// @ts-expect-error Index specifications must contain at least one field.
users.createIndex({});
// @ts-expect-error Index direction must be 1 or -1.
users.createIndex({ email: 0 });
// @ts-expect-error Sparse and partial indexes cannot be combined.
users.createIndex({ active: 1 }, { sparse: true, partialFilterExpression: { active: true } });
// @ts-expect-error Partial filters cannot use top-level logical operators.
users.createIndex({ active: 1 }, { partialFilterExpression: { $or: [{ active: true }] } });
// @ts-expect-error Partial filters must contain at least one field predicate.
users.createIndex({ active: 1 }, { partialFilterExpression: {} });

// @ts-expect-error Key-pattern drop requires at least one field.
users.dropIndex({});
