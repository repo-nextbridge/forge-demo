// The earned reviews — the minority of the coffee wall that carries the "verified purchase" seal.
//
// The seal is never this seed's to grant: the reviews app attests it itself (`review_verified_create`), by
// reading the order and checking it is the customer's, delivered, and carries the product. What these tests
// grade is the part this repository owns: WHICH order each earned voice is attested against, that the open
// form no longer writes those voices unbadged, that a guest order is never used, and that a wall with no
// purchase to attest says so instead of inventing one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COFFEE_REVIEWS,
  EARNED_AUTHORS,
  HELD_AUTHORS,
  planEarnedReviews,
  REVIEW_VOICES,
  reviewPlanFor,
  seedEarnedReviews,
} from './commerce.mjs';

const COFFEE_HANDLES = Object.keys(COFFEE_REVIEWS);

test('★★ every coffee carries earned voices, and they stay the MINORITY of its wall', () => {
  for (const handle of COFFEE_HANDLES) {
    const plan = reviewPlanFor(handle);
    const earned = plan.filter((v) => v.earned);
    assert.ok(earned.length >= 1, `${handle} has no earned voice — its PDP can never show the seal`);
    assert.ok(earned.length * 3 <= plan.length, `${handle}: ${earned.length} of ${plan.length} earned`);
    assert.ok(!earned.some((v) => v.hold), `${handle}: a held voice cannot also be earned`);
  }
  assert.equal(EARNED_AUTHORS.size, REVIEW_VOICES.filter((v) => v.earned).length, 'an earned author repeats');
  for (const a of EARNED_AUTHORS) assert.ok(!HELD_AUTHORS.has(a));
});

// ── a fake box: one café, two coffees, and the reviews app's attestation rules ─────────────────────────────

function cafeBox({ orders, lines }) {
  const products = [
    { product_id: 'prod_alv', handle: 'forge-alvorada', skus: [{ id: 'sku_alv_250', status: 'active' }, { id: 'sku_alv_1k', status: 'active' }] },
    { product_id: 'prod_not', handle: 'forge-noturno', skus: [{ id: 'sku_not_250', status: 'active' }] },
  ];
  const skuProduct = new Map(products.flatMap((p) => p.skus.map((k) => [k.id, p.product_id])));
  const rows = [];
  const calls = [];
  const detailReads = [];
  let next = 1;
  const read = async (name, params = {}) => {
    if (name === 'products') return { items: products };
    if (name === 'internal/extension_records') {
      const page = Number(params.page ?? 1);
      const size = Number(params.limit ?? 100);
      return { items: rows.slice((page - 1) * size, page * size), total: rows.length };
    }
    if (name === 'internal/orders_admin') {
      const offset = Number(params.offset ?? 0);
      const size = Number(params.limit ?? 100);
      const tab = params.tab === 'completed' ? orders.filter((o) => o.status === 'delivered') : orders;
      return { items: tab.slice(offset, offset + size), total: tab.length };
    }
    if (name === 'internal/order_admin') {
      detailReads.push(params.order_id);
      const order = orders.find((o) => o.id === params.order_id);
      return order ? { ...order, lines: (lines[order.id] ?? []).map((sku_id) => ({ sku_id })) } : null;
    }
    return null;
  };
  // The app's own rules (`extensions/reviews/attestation.ts`), restated: this is the box answering.
  const action = async (extension, name, input) => {
    calls.push([name, input]);
    assert.equal(extension, 'reviews');
    if (name === 'review_verified_create') {
      assert.ok(!('verified' in input), 'the seed handed the action its own seal');
      const order = orders.find((o) => o.id === input.order_id);
      if (!order || order.customer_id !== input.customer_id || order.status !== 'delivered') return null;
      if (!(lines[order.id] ?? []).some((s) => skuProduct.get(s) === input.product_id)) return null;
      const dup = rows.find((r) => r.order_id === input.order_id && r.product_id === input.product_id);
      if (dup) return { key: 'outcome.verified_review_exists', params: { id: dup.id } };
      const { customer_id, ...kept } = input;
      const row = { id: `rev_${next++}`, ...kept, verified: true, status: 'pending' };
      rows.push(row);
      return { key: 'outcome.verified_review_created', params: { id: row.id } };
    }
    if (name === 'review_approve') {
      const row = rows.find((r) => r.id === input.id);
      if (row) row.status = 'approved';
      return {};
    }
    throw new Error(`unexpected action ${name}`);
  };
  return { read, action, rows, calls, detailReads };
}

const STORE = { handle: 'cafe', id: 'sto_cafe' };

test('★★★ an earned voice is attested against a DELIVERED order of a NAMED customer that carries the coffee', async () => {
  const box = cafeBox({
    orders: [
      { id: 'ord_guest', number: 1, status: 'delivered', customer_id: null },
      { id: 'ord_open', number: 2, status: 'shipped', customer_id: 'cus_a' },
      { id: 'ord_a', number: 3, status: 'delivered', customer_id: 'cus_a' },
      { id: 'ord_b', number: 4, status: 'delivered', customer_id: 'cus_b' },
      { id: 'ord_c', number: 5, status: 'delivered', customer_id: 'cus_c' },
    ],
    lines: {
      ord_guest: ['sku_alv_250', 'sku_not_250'],
      ord_open: ['sku_alv_250', 'sku_not_250'],
      ord_a: ['sku_alv_1k'],
      ord_b: ['sku_alv_250', 'sku_not_250'],
      ord_c: ['sku_not_250'],
    },
  });
  const said = [];
  await seedEarnedReviews({ store: STORE, read: box.read, log: (l) => said.push(l), action: box.action });

  const verified = box.rows.filter((r) => r.verified);
  const earnedPlanned = ['forge-alvorada', 'forge-noturno'].flatMap((h) => reviewPlanFor(h).filter((v) => v.earned));
  assert.equal(verified.length, earnedPlanned.length, said.join('\n'));
  for (const row of verified) {
    assert.ok(['ord_a', 'ord_b', 'ord_c'].includes(row.order_id), `attested against ${row.order_id}`);
    assert.ok(EARNED_AUTHORS.has(row.author));
    assert.equal(row.status, 'approved', 'an earned row was left pending — the PDP serves approved rows only');
  }
  // one review per purchased line — never the same order twice for one coffee
  const pairs = verified.map((r) => `${r.order_id}::${r.product_id}`);
  assert.equal(new Set(pairs).size, pairs.length);
  assert.ok(!box.detailReads.includes('ord_guest') && !box.detailReads.includes('ord_open'),
    'a guest or undelivered order was even read — it can attest nothing');
});

test('★★ a second run writes nothing and approves nothing again', async () => {
  const box = cafeBox({
    orders: [
      { id: 'ord_a', number: 1, status: 'delivered', customer_id: 'cus_a' },
      { id: 'ord_b', number: 2, status: 'delivered', customer_id: 'cus_b' },
    ],
    lines: { ord_a: ['sku_alv_250', 'sku_not_250'], ord_b: ['sku_alv_250', 'sku_not_250'] },
  });
  const args = { store: STORE, read: box.read, log: () => {}, action: box.action };
  await seedEarnedReviews(args);
  const after = box.rows.length;
  box.calls.length = 0;
  await seedEarnedReviews(args);
  assert.equal(box.rows.length, after);
  assert.deepEqual(box.calls, [], 'the converged run still called the app');
});

test('⛔ no purchase to attest is SAID, by coffee and voice — never invented, never thrown', async () => {
  const box = cafeBox({
    orders: [{ id: 'ord_a', number: 1, status: 'delivered', customer_id: 'cus_a' }],
    lines: { ord_a: ['sku_not_250'] },
  });
  const said = [];
  await seedEarnedReviews({ store: STORE, read: box.read, log: (l) => said.push(l), action: box.action });
  assert.ok(box.rows.every((r) => r.product_id === 'prod_not'), 'a review was attested for a coffee nobody bought');
  assert.match(said.join('\n'), /forge-alvorada/);
  assert.match(said.join('\n'), /no delivered order/);
});

test('★ the plan prefers a different customer per voice of one coffee', async () => {
  const catalogue = [{ product_id: 'prod_alv', handle: 'forge-alvorada', skus: [{ id: 's1' }] }];
  const orders = [
    { id: 'o1', number: 1, status: 'delivered', customer_id: 'cus_a' },
    { id: 'o2', number: 2, status: 'delivered', customer_id: 'cus_a' },
    { id: 'o3', number: 3, status: 'delivered', customer_id: 'cus_b' },
  ];
  const { assign } = await planEarnedReviews({
    catalogue,
    orders,
    voices: COFFEE_REVIEWS,
    existing: [],
    linesOf: async () => ['s1'],
  });
  const customers = assign.map((a) => a.order.customer_id);
  assert.equal(new Set(customers).size, customers.length, `one customer wrote twice: ${customers}`);
});
