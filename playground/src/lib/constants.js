// ---------- deterministic sample data: 5 collections, 30-50 records each ----------
const rnd = (() => { let s = 7; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const pad = (n, w = 2) => String(n).padStart(w, '0');

const FIRST = ['Alice', 'Ben', 'Chloe', 'Dan', 'Emma', 'Felix', 'Grace', 'Henry', 'Isla', 'Jack', 'Kara', 'Liam', 'Mia', 'Noah', 'Olivia', 'Peter', 'Quinn', 'Ruby', 'Sam', 'Tara'];
const LAST = ['Smith', 'Miller', 'Johnson', 'Brown', 'Taylor', 'Davis'];
const CITIES = { US: ['New York', 'Chicago', 'Austin'], GB: ['London', 'Manchester'], DE: ['Berlin', 'Munich'], FR: ['Paris', 'Lyon'], ES: ['Madrid', 'Barcelona'] };

export const CUSTOMERS = Array.from({ length: 30 }, (_, i) => {
  const country = Object.keys(CITIES)[i % Object.keys(CITIES).length];
  return {
    _id: i + 1,
    name: `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length)]}`,
    country,
    city: CITIES[country][i % CITIES[country].length],
    segment: pick(['retail', 'retail', 'business', 'vip']),
    memberSince: `20${pad(18 + (i % 8))}-0${1 + (i % 9)}-15`,
  };
});

const NOUNS = ['SSD', 'RAM', 'GPU', 'Monitor', 'Keyboard', 'Mouse', 'Headset', 'Webcam', 'Dock', 'Cable', 'Licence', 'Router'];
const ADJS = ['Pro', 'Lite', 'Max'];
const PRODUCT_CATS = ['storage', 'memory', 'video', 'display', 'accessories', 'audio', 'network', 'software'];

export const PRODUCTS = Array.from({ length: 32 }, (_, i) => ({
  sku: `P-${pad(i + 1)}`,
  title: `${NOUNS[i % NOUNS.length]} ${ADJS[Math.floor(i / NOUNS.length)]}`,
  category: PRODUCT_CATS[i % PRODUCT_CATS.length],
  price: 19 + Math.floor(rnd() * 96) * 5,
  stock: Math.floor(rnd() * 45),
}));

export const ORDERS = Array.from({ length: 40 }, (_, i) => {
  const cust = CUSTOMERS[(i * 3 + Math.floor(i / 30)) % CUSTOMERS.length];
  const items = Array.from({ length: 1 + (i % 3) }, (_, j) => {
    const p = PRODUCTS[(i * 2 + j * 7 + 3) % PRODUCTS.length];
    return { sku: p.sku, price: p.price, quantity: 1 + ((i + j) % 3) };
  });
  return {
    _id: i + 1,
    orderId: `ORD-${pad(i + 1, 3)}`,
    status: pick(['completed', 'completed', 'completed', 'processing', 'shipped', 'cancelled', 'refunded']),
    amount: items.reduce((t, it) => t + it.price * it.quantity, 0),
    date: `2026-${i < 20 ? '11' : '12'}-${pad(1 + ((i * 13) % 28))}`,
    customer: { name: cust.name, country: cust.country },
    category: PRODUCTS.find((p) => p.sku === items[0].sku).category,
    tags: [...(i % 3 === 0 ? ['priority'] : []), ...(i % 4 === 1 ? ['online'] : []), ...(i % 5 === 2 ? ['gift'] : [])],
    items,
  };
});

export const REVIEWS = Array.from({ length: 44 }, (_, i) => ({
  _id: i + 1,
  sku: PRODUCTS[(i * 5 + 1) % PRODUCTS.length].sku,
  author: CUSTOMERS[(i * 7 + 2) % CUSTOMERS.length].name,
  rating: pick([5, 4, 4, 5, 3, 4, 5, 2, 4, 5, 1, 3]),
  verified: i % 3 !== 0,
  date: `2026-1${i % 2}-${pad(1 + ((i * 11) % 28))}`,
}));

export const EVENTS = Array.from({ length: 48 }, (_, i) => ({
  _id: i + 1,
  type: pick(['visit', 'visit', 'visit', 'cart', 'cart', 'purchase', 'refund']),
  userId: 1 + ((i * 5) % 30),
  ts: `2026-12-${pad(1 + (i % 14))}T${pad(8 + (i % 12))}:${pad((i * 7) % 60)}:00Z`,
  ms: 20 + Math.floor(rnd() * 400),
}));

export const RESULT_GOALS = [
  ['records', 'Show records', 'The records matching your conditions'],
  ['count', 'Count records', 'How many match?'],
  ['grouped', 'Summarize', 'Group records and calculate totals'],
  ['distinct', 'Distinct values', 'One field, without duplicates'],
  ['first', 'First match', 'Just one record'],
  ['exists', 'Does it exist?', 'A yes/no answer'],
];

export const QUERY_OPS = [
  ['eq', 'equals'], ['ne', 'not equal'], ['gt', 'greater than'], ['gte', 'at least'],
  ['lt', 'less than'], ['lte', 'at most'], ['in', 'one of'], ['nin', 'none of'],
  ['exists', 'exists?'], ['regex', 'regex match'], ['size', 'array size'],
  ['all', 'contains all'], ['elemMatch', 'item matches'],
  ['type', 'field type'], ['mod', 'modulo'],
];

export const ACCS = [
  ['count', 'Count'], ['sum', 'Sum'], ['avg', 'Average'], ['min', 'Minimum'],
  ['max', 'Maximum'], ['push', 'List values'], ['first', 'First value'], ['last', 'Last value'],
];

export const CALCS = [
  ['pickField', 'Pick field (rename)'],
  ['multiply', 'Multiply (A × B)'], ['divide', 'Divide (A ÷ B)'], ['concat', 'Join texts'],
  ['toUpper', 'Uppercase'], ['toLower', 'Lowercase'], ['ifNull', 'Replace empty value'],
];

export const EXPR_OPS = [['$eq', 'equals'], ['$ne', 'not equal'], ['$gt', 'greater than'], ['$gte', 'at least'], ['$lt', 'less than'], ['$lte', 'at most']];

export const OP_PHRASES = {
  eq: 'equals', ne: 'does not equal', gt: 'is greater than', gte: 'is at least', lt: 'is less than',
  lte: 'is at most', in: 'is one of', nin: 'is none of', exists: 'exists', regex: 'contains text',
  size: 'has array length', all: 'contains all of', elemMatch: 'has an element matching',
  type: 'is of type', mod: 'has remainder',
};

export const PRO_TEMPLATES = [
  ['Basics', `orders.find({ status: 'completed', 'customer.country': 'US' }).toArray();`],
  ['Operators', `orders.find({
  amount: { $gte: 80, $lt: 500 },
  status: { $in: ['completed', 'processing'] },
  'customer.country': 'US',
  tags: { $in: ['priority'] },
}).toArray();`],
  ['$elemMatch', `orders.find({
  items: { $elemMatch: { price: { $gte: 100 }, quantity: { $gte: 2 } } },
}).toArray();`],
  ['$expr', `orders.find({ $expr: { $gt: ['$amount', 100] } }).sort({ amount: -1 }).toArray();`],
  ['Regex', `orders.find({ orderId: { $regex: 'ord-00', $options: 'i' } }).toArray();`],
  ['Cursor', `orders.find({ status: 'completed' }).sort({ amount: -1 }).skip(0).limit(2).toArray();`],
  ['Group', `orders.aggregate([
  { $group: { _id: '$status', total: { $sum: 1 }, revenue: { $sum: '$amount' } } },
  { $sort: { revenue: -1 } },
]);`],
  ['KPI', `orders.aggregate([
  { $group: { _id: null, total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } } } },
  { $project: { _id: 0, total: 1, completed: 1, completionRate: { $multiply: [{ $divide: ['$completed', '$total'] }, 100] } } },
]);`],
  ['Histogram', `orders.aggregate([
  { $group: {
    _id: { $switch: {
      branches: [
        { case: { $lt: ['$amount', 100] }, then: '0-99' },
        { case: { $lt: ['$amount', 300] }, then: '100-299' },
        { case: { $lt: ['$amount', 500] }, then: '300-499' },
      ],
      default: '500+',
    } },
    count: { $sum: 1 },
  } },
  { $sort: { _id: 1 } },
]);`],
  ['Join', `orders.aggregate([
  { $unwind: '$items' },
  { $lookup: { from: products, localField: 'items.sku', foreignField: 'sku', as: 'product' } },
  { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
  { $project: { orderId: 1, item: '$items.sku', product: '$product.title' } },
]);`],
  ['Pipeline', `orders.aggregate([
  { $match: { status: { $ne: 'cancelled' } } },
  { $unwind: '$items' },
  { $lookup: { from: products, localField: 'items.sku', foreignField: 'sku', as: 'product' } },
  { $unwind: '$product' },
  { $group: { _id: '$product.category', revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } }, units: { $sum: '$items.quantity' } } },
  { $sort: { revenue: -1 } },
  { $project: { _id: 0, category: '$_id', revenue: 1, units: 1 } },
]);`],
  ['Segments', `orders.aggregate([
  { $lookup: { from: customers, localField: 'customer.name', foreignField: 'name', as: 'cust' } },
  { $unwind: '$cust' },
  { $group: { _id: '$cust.segment', orders: { $sum: 1 }, revenue: { $sum: '$amount' } } },
  { $sort: { revenue: -1 } },
]);`],
  ['Ratings', `products.aggregate([
  { $lookup: { from: reviews, localField: 'sku', foreignField: 'sku', as: 'reviews' } },
  { $unwind: '$reviews' },
  { $group: { _id: '$sku', title: { $first: '$title' }, avgRating: { $avg: '$reviews.rating' }, reviewCount: { $sum: 1 } } },
  { $sort: { avgRating: -1 } },
  { $project: { _id: 0, sku: '$_id', title: 1, avgRating: 1, reviewCount: 1 } },
]);`],
  ['Funnel', `events.aggregate([
  { $group: {
    _id: '$userId',
    visits: { $sum: { $cond: [{ $eq: ['$type', 'visit'] }, 1, 0] } },
    purchases: { $sum: { $cond: [{ $eq: ['$type', 'purchase'] }, 1, 0] } },
  } },
  { $match: { visits: { $gt: 0 } } },
  { $project: { _id: 0, userId: '$_id', visits: 1, purchases: 1, rate: { $multiply: [{ $divide: ['$purchases', '$visits'] }, 100] } } },
  { $sort: { rate: -1 } },
  { $limit: 5 },
]);`],
  ['Transform', `orders.aggregate([
  { $project: {
    _id: 0,
    label: { $concat: ['$customer.name', ' — ', { $toUpper: '$customer.country' }] },
    amount: 1,
  } },
]);`],
  ['Distinct', `orders.distinct('category', { status: { $ne: 'cancelled' } });`],
];

export const DEFAULT_EDITOR = `orders
  .find({ status: { $in: ['completed', 'processing'] }, 'customer.country': 'US' })
  .sort({ amount: -1 })
  .limit(3)
  .toArray();`;

export const PRO_HINT_VARS = 'Qar, orders, products, customers, reviews, events';
