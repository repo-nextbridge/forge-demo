// ★★ THE DEMO CATALOGUE'S STORE NAMES — titles, product refs and SKU codes the way a Brazilian shop writes them.
//
//   node --test seed/dataset-names.test.mjs        (or: bash bin/test.sh)
//
// The dataset was converted from an English marketplace feed, and the feed's names overflowed every surface a
// shopper and an operator read: titles up to 107 characters ("UGG Kids Bailey Slippers (Little Kid/Big Kid)")
// and SKU codes up to 113 built from the whole handle ("ADIDAS_GOLF_BRAIDED_STRETCH_BELT-MARINHO"). The
// catalogue now follows the pattern of the platform's reference dataset:
//
//   · title — product type in Portuguese + brand + model (+ attributes), at most 40 characters;
//   · ref   — ONE reference per product, shared by all its SKUs: three capitals + four digits (`CIN0001`),
//             unique in the dataset;
//   · code  — ref + colour (three capitals, first) + the other axes (`CIN0001-MAR`, `BCK0501-39`); a product
//             with a single SKU is coded by its ref alone.
//
// ⛔ AND WHAT DID NOT MOVE IS PART OF THE RULE. The handle is every public URL of the shop and the folder of the
// published photo tree; the provider_key is the photo's address in that tree; the EAN is the barcode. Renaming
// is allowed to touch none of them, so their fingerprint is pinned below as measured on the dataset BEFORE the
// rename. A change that moves one of them must be a decision, and this test is where it gets made.
//
// ★ NO TWO PRODUCTS SHARE A TITLE. Five identical cards for one searched name cannot be told apart.
// Where the rename alone cannot tell a family apart, the shop chose the names itself
// (`dataset-names.approved.json → titles`, kept verbatim by the rename) and this test holds them.
//
// ★ THE DUPLICATE LISTINGS ARE GONE, BY DECISION. The source carried some products two or three times under
// handles that differ by a numeric suffix. `dataset-names.approved.json → remove` names the ones this shop
// dropped; the fingerprint is the measured one minus exactly those, and the photo manifest (what a cold box
// downloads and what the photo version hashes) indexes exactly the products the catalogue sells.
//
// ★ THE OUTLET SELLS DATASET PRODUCTS (`seed/outlet.mjs`: "Same handles, SAME SKU CODES"). It is born first
// and the massive seed converges a SKU only when its code matches, so an outlet still carrying the old codes
// would be born with the old names and never repaired. Its titles and codes are held to the dataset's.
//
// Each rule returns its findings and runs twice: over the real data (must be empty) and over a copy broken in
// exactly the way it exists to catch (must name it). The tracked files are never written.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SEED = dirname(fileURLToPath(import.meta.url));
const { products } = JSON.parse(readFileSync(join(SEED, 'dataset', 'catalog.json'), 'utf8'));
const outlet = JSON.parse(readFileSync(join(SEED, 'outlet.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(SEED, 'dataset', 'assets', 'catalog', 'catalog-manifest.json'), 'utf8'));
const approved = JSON.parse(readFileSync(join(SEED, 'dataset-names.approved.json'), 'utf8'));

export const MAX_TITLE = 40;
const REF_SHAPE = /^[A-Z]{3}\d{4}$/;
const COLOUR = /^[A-Z]{3}$/;
const AXIS = /^[A-Z0-9]+$/;

/**
 * Handles, photo keys and EANs, in catalogue order — measured on the dataset before the rename (2 790
 * products, 44 427 SKUs) with the dropped duplicate listings left out (2 741 products, 44 061 SKUs). Typed on
 * purpose: deriving it from the file would agree with whatever the file says.
 */
const IDENTITY_FINGERPRINT = 'ea4d662e4c697104934498806eb672f56def5d86ef5af83961f15d4d24648b09';
const PRODUCTS = 2741;
const SKUS = 44061;

const clone = (value) => JSON.parse(JSON.stringify(value));
const keys = (media) => (media ?? []).map((m) => m.provider_key);

function identityFingerprint(list) {
  const print = list.map((p) => [p.handle, keys(p.media), p.skus.map((s) => [s.ean, keys(s.media)])]);
  return createHash('sha256').update(JSON.stringify(print)).digest('hex');
}

// ── the rules ───────────────────────────────────────────────────────────────────────────────────────────

function titleProblems(list) {
  const problems = [];
  for (const p of list) {
    if (typeof p.title !== 'string' || p.title.trim() === '') problems.push(`${p.handle}: empty title`);
    else if (p.title.length > MAX_TITLE) problems.push(`${p.handle}: title "${p.title}" is ${p.title.length} > ${MAX_TITLE}`);
  }
  return problems;
}

function refProblems(list) {
  const problems = [];
  const owner = new Map();
  for (const p of list) {
    const refs = new Set(p.skus.map((s) => s.ref));
    if (refs.size !== 1) {
      problems.push(`${p.handle}: its SKUs carry ${refs.size} refs (${[...refs].join(', ')}), a product has one`);
      continue;
    }
    const [ref] = refs;
    if (!REF_SHAPE.test(ref ?? '')) problems.push(`${p.handle}: ref "${ref}" is not three capitals + four digits`);
    if (owner.has(ref)) problems.push(`${p.handle}: ref ${ref} is already ${owner.get(ref)}'s`);
    else owner.set(ref, p.handle);
  }
  return problems;
}

function codeProblems(list) {
  const problems = [];
  const owner = new Map();
  for (const p of list) {
    const ref = p.skus[0]?.ref;
    for (const s of p.skus) {
      if (owner.has(s.code)) problems.push(`${p.handle}: code ${s.code} is already ${owner.get(s.code)}'s`);
      else owner.set(s.code, p.handle);
      if (p.skus.length === 1) {
        if (s.code !== ref) problems.push(`${p.handle}: single SKU coded "${s.code}", not its ref ${ref}`);
        continue;
      }
      const [head, ...tokens] = s.code.split('-');
      const axes = s.option_values ?? [];
      const colour = axes.some((v) => v.option.toLowerCase() === 'cor');
      if (head !== ref) problems.push(`${p.handle}: code "${s.code}" does not start with its ref ${ref}`);
      else if (tokens.length !== axes.length) {
        problems.push(`${p.handle}: code "${s.code}" has ${tokens.length} axis token(s) for ${axes.length} option value(s)`);
      } else if (colour && !COLOUR.test(tokens[0])) {
        problems.push(`${p.handle}: code "${s.code}" does not lead with a three-letter colour`);
      } else if (!tokens.every((t) => AXIS.test(t))) {
        problems.push(`${p.handle}: code "${s.code}" has an axis token that is not capitals/digits`);
      }
    }
  }
  return problems;
}

function outletProblems(outletProducts, list) {
  const problems = [];
  const byHandle = new Map(list.map((p) => [p.handle, p]));
  for (const o of outletProducts) {
    const p = byHandle.get(o.handle);
    if (!p) {
      problems.push(`outlet ${o.handle}: no dataset product has this handle`);
      continue;
    }
    if (o.title !== p.title) problems.push(`outlet ${o.handle}: title "${o.title}", the dataset says "${p.title}"`);
    for (const s of o.skus) {
      const d = p.skus.find((x) => x.code === s.code);
      if (!d) problems.push(`outlet ${o.handle}: SKU code ${s.code} is not one of the dataset's`);
      else {
        if (s.ean !== d.ean) problems.push(`outlet ${o.handle}: ${s.code} has EAN ${s.ean}, the dataset ${d.ean}`);
        if (s.ref !== d.ref) problems.push(`outlet ${o.handle}: ${s.code} has ref ${s.ref}, the dataset ${d.ref}`);
      }
    }
  }
  return problems;
}

/** Titles shared by more than one product (case and spacing ignored), and approved titles the catalogue lost. */
export function sharedTitleProblems(list, decision) {
  const problems = [];
  const by = new Map();
  for (const p of list) {
    const key = p.title.toLowerCase().replace(/\s+/g, ' ').trim();
    by.set(key, [...(by.get(key) ?? []), p.handle]);
  }
  for (const [title, handles] of by) if (handles.length > 1) problems.push(`"${title}" is the title of ${handles.join(', ')}`);
  const byHandle = new Map(list.map((p) => [p.handle, p]));
  for (const [handle, title] of Object.entries(decision.titles ?? {})) {
    const p = byHandle.get(handle);
    if (!p) problems.push(`${handle}: has an approved title and is not in the catalogue`);
    else if (p.title !== title) problems.push(`${handle}: titled "${p.title}", the shop approved "${title}"`);
  }
  return problems;
}

/** A dropped listing still in the catalogue, the manifest off the catalogue, or a handle both dropped and named. */
export function droppedListingProblems(list, photoIndex, decision) {
  const problems = [];
  const sold = new Set(list.map((p) => p.handle));
  const indexed = new Set(Object.keys(photoIndex.products ?? {}));
  for (const h of decision.remove) {
    if (sold.has(h)) problems.push(`${h}: dropped, but the catalogue still sells it`);
    if (h in (decision.titles ?? {})) problems.push(`${h}: dropped and given a title at once`);
  }
  for (const h of indexed) if (!sold.has(h)) problems.push(`manifest ${h}: indexes photos of a product the catalogue does not sell`);
  for (const h of sold) if (!indexed.has(h)) problems.push(`manifest: no photo entry for ${h}`);
  return problems;
}

// ── over the real data ──────────────────────────────────────────────────────────────────────────────────

test('handles, photo keys and EANs are the ones measured before the rename', () => {
  assert.equal(products.length, PRODUCTS);
  assert.equal(products.reduce((n, p) => n + p.skus.length, 0), SKUS);
  assert.equal(identityFingerprint(products), IDENTITY_FINGERPRINT);
});

test('no two products share a title, and every approved title is the one the catalogue carries', () => {
  assert.deepEqual(sharedTitleProblems(products, approved), []);
});

test('the dropped duplicate listings are out of the catalogue and of the photo manifest', () => {
  assert.equal(approved.remove.length, 49);
  assert.deepEqual(droppedListingProblems(products, manifest, approved), []);
});

test(`every title is non-empty and at most ${MAX_TITLE} characters`, () => {
  assert.deepEqual(titleProblems(products), []);
});

test('every product has one ref of its own shape, unique in the dataset', () => {
  assert.deepEqual(refProblems(products), []);
});

test('every SKU code is ref + colour + axes (or the ref alone for a single SKU), unique in the dataset', () => {
  assert.deepEqual(codeProblems(products), []);
});

test('the outlet sells the dataset products under the dataset titles, codes, refs and EANs', () => {
  assert.ok(outlet.products.length > 0);
  assert.deepEqual(outletProblems(outlet.products, products), []);
});

// ── each rule catches what it exists for ────────────────────────────────────────────────────────────────

const multi = products.find((p) => p.skus.length > 2 && p.skus[0].option_values?.some((v) => v.option === 'Cor'));
const single = products.find((p) => p.skus.length === 1);

test('the fingerprint moves when a handle, a photo key or an EAN moves', () => {
  for (const breakIt of [
    (l) => { l[7].handle = `${l[7].handle}-x`; },
    (l) => { l[7].media[0].provider_key = 'other.jpg'; },
    (l) => { l[7].skus[0].ean = '7890000000000'; },
  ]) {
    const copy = clone(products.slice(0, 20));
    breakIt(copy);
    assert.notEqual(identityFingerprint(copy), identityFingerprint(products.slice(0, 20)));
  }
});

test('a dropped listing left in the catalogue, an orphan manifest entry and a dropped-and-named handle are named', () => {
  const kept = products.slice(0, 3);
  const index = { products: Object.fromEntries(kept.map((p) => [p.handle, {}])) };
  const decision = { remove: ['gone-listing'], titles: {} };
  assert.deepEqual(droppedListingProblems(kept, index, decision), []);
  const stillSold = [...kept, { ...kept[0], handle: 'gone-listing' }];
  index.products['gone-listing'] = {};
  assert.match(droppedListingProblems(stillSold, index, decision).join('\n'), /gone-listing: dropped, but the catalogue still sells it/);
  delete index.products['gone-listing'];
  index.products['orphan-photos'] = {};
  assert.match(droppedListingProblems(kept, index, decision).join('\n'), /manifest orphan-photos: indexes photos/);
  assert.match(droppedListingProblems(kept, index, { remove: [kept[1].handle], titles: { [kept[1].handle]: 'X' } }).join('\n'), /dropped and given a title at once/);
});

test('a shared title and an approved title the catalogue lost are named', () => {
  const two = clone(products.slice(0, 2));
  assert.deepEqual(sharedTitleProblems(two, { titles: { [two[0].handle]: two[0].title } }), []);
  two[1].title = `  ${two[0].title.toUpperCase()} `;
  assert.match(sharedTitleProblems(two, { titles: {} }).join('\n'), new RegExp(`is the title of ${two[0].handle}, ${two[1].handle}`));
  assert.match(sharedTitleProblems(two, { titles: { [two[0].handle]: 'Another Name' } }).join('\n'), /the shop approved "Another Name"/);
});

test('a title over the limit is named', () => {
  const p = clone(multi);
  p.title = 'x'.repeat(MAX_TITLE + 1);
  assert.match(titleProblems([p]).join('\n'), new RegExp(p.handle));
});

test('two refs on one product, a malformed ref and a shared ref are named', () => {
  const two = clone(multi);
  two.skus[1].ref = 'ZZZ9999';
  assert.match(refProblems([two]).join('\n'), /2 refs/);
  const bad = clone(single);
  bad.skus[0].ref = 'ADIDAS_GOLF';
  assert.match(refProblems([bad]).join('\n'), /not three capitals/);
  assert.match(refProblems([clone(multi), clone(multi)]).join('\n'), /already/);
});

test('a code off its ref, missing an axis, without the colour first or repeated is named', () => {
  const off = clone(multi);
  off.skus[0].code = 'ADIDAS_GOLF_BRAIDED_STRETCH_BELT-MARINHO';
  assert.match(codeProblems([off]).join('\n'), /does not start with its ref/);
  const short = clone(multi);
  short.skus[0].code = short.skus[0].ref + '-X1-X2-X3';
  assert.match(codeProblems([short]).join('\n'), /axis token/);
  const colourLast = clone(multi);
  const [head, ...tokens] = colourLast.skus[0].code.split('-');
  colourLast.skus[0].code = [head, ...tokens.reverse().map((t) => (COLOUR.test(t) ? '42' : t))].join('-');
  assert.match(codeProblems([colourLast]).join('\n'), /colour/);
  const twice = clone(multi);
  twice.skus[1].code = twice.skus[0].code;
  assert.match(codeProblems([twice]).join('\n'), /already/);
  const lone = clone(single);
  lone.skus[0].code = `${lone.skus[0].ref}-PRE`;
  assert.match(codeProblems([lone]).join('\n'), /single SKU/);
});

test('an outlet product with an old title, an unknown code, another EAN or another ref is named', () => {
  const o = clone(outlet.products[0]);
  o.title = `${o.title} (old)`;
  o.skus[0].code = 'MENS_SOMETHING-39';
  o.skus[1].ean = '7890000000000';
  o.skus[1].ref = 'ZZZ9999';
  const found = outletProblems([o], products).join('\n');
  assert.match(found, /title/);
  assert.match(found, /not one of the dataset's/);
  assert.match(found, /EAN/);
  assert.match(found, /ref ZZZ9999/);
});
