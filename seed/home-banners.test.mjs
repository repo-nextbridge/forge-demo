// ★ THE HOME BANNERS TELL THE TRUTH — each one opens the product it shows, at the price printed in the picture.
//
//   node --test seed/home-banners.test.mjs        (or: bash bin/test.sh)
//
// A price drawn into an image cannot follow the catalogue: change the product and the banner keeps promising the
// old number, with every other check green. So what each PICTURE says is written down here, read off the artwork,
// and held against the product the banner links to. The alt text is held to the same numbers, because for a
// shopper who cannot see the art it IS the banner.
//
// ⚠️ New art means a new line in `ART`, typed while looking at the image. A banner without a line is a finding.
//
// The rule returns its findings and runs twice: over the real data (must be empty) and over copies broken in
// exactly the ways it exists to catch (must name them). The tracked files are never written.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const DATASET = join(dirname(fileURLToPath(import.meta.url)), 'dataset');
const read = (file) => JSON.parse(readFileSync(join(DATASET, file), 'utf8'));
const CATALOG = read('catalog.json');
const STOREFRONT = read('storefront.json');
const MANIFEST = read('assets/catalog/catalog-manifest.json');

// Amounts in cents, as the catalogue keeps them. `shows` is the product in the picture.
const ART = {
  'air-max-excee': { shows: 'mens-nike-air-max-excee', percent: 23 },
  'keen-jasper': { shows: 'keen-kids-jasper-ii-toddler-little-kid', price: 39000 },
  'strip-calf-belt': { shows: 'brooks-brothers-calf-textured-leather-belt', percent: 23, was: 37690, price: 29000 },
  paolo: { shows: 'mens-bruno-magli-paolo' },
  'ultraboost-5x': { shows: 'mens-adidas-ultraboost-5x-running-shoes', percent: 23, was: 103990, price: 80000 },
  'dr-martens-2976': {
    shows: 'unisex-dr-martens-2976-yellow-stitch-smooth-leather-chelsea-boots',
    percent: 23,
    was: 116990,
    price: 90000,
  },
  'shelf-targhee-apex': { shows: 'mens-keen-targhee-apex-waterproof-hiking-boots', percent: 23, was: 128690, price: 99000 },
};

const brl = (cents) => {
  const [whole, rest] = (cents / 100).toFixed(2).split('.');
  return `R$ ${whole.replace(/\B(?=(\d{3})+$)/g, '.')},${rest}`;
};

/** Every banner the home declares, whichever app places it. A shelf's banner has no alt field to carry. */
function homeBanners(storefront) {
  const home = (block) => block.slot.startsWith('storefront:home.');
  return [
    ...storefront.banners.filter(home).flatMap((b) => b.media.map((m) => ({ name: m.banner, link: m.link, alt: m.alt ?? '' }))),
    ...storefront.shelves
      .filter((s) => home(s) && s.banner)
      .map((s) => ({ name: s.banner, link: s.config.banner_link, alt: null })),
  ];
}

function bannerProblems(storefront, catalog, art = ART) {
  const byHandle = new Map(catalog.products.map((p) => [p.handle, p]));
  const out = [];
  for (const { name, link, alt } of homeBanners(storefront)) {
    const says = art[name];
    if (!says) {
      out.push(`${name}: nothing written down about what this picture says`);
      continue;
    }
    const product = byHandle.get(says.shows);
    if (!product) {
      out.push(`${name}: the catalogue does not sell ${says.shows}`);
      continue;
    }
    const address = `/${product.categoryPath.replaceAll('.', '/')}/${product.handle}`;
    if (link !== address) out.push(`${name}: opens ${link}, the product is at ${address}`);
    for (const sku of product.skus) {
      const off = sku.compare_at_amount ? Math.round(100 * (1 - sku.amount / sku.compare_at_amount)) : 0;
      if (!(sku.amount > 0)) out.push(`${name}: ${sku.code} has no price`);
      if (says.price !== undefined && sku.amount !== says.price) out.push(`${name}: prints ${brl(says.price)}, ${sku.code} costs ${brl(sku.amount)}`);
      if (says.was !== undefined && sku.compare_at_amount !== says.was) out.push(`${name}: prints a list price ${sku.code} does not have`);
      if (says.percent !== undefined && off !== says.percent) out.push(`${name}: prints ${says.percent}% off, ${sku.code} is ${off}% off`);
    }
    if (alt === null) continue;
    const spoken = [
      ...(says.percent === undefined ? [] : [`${says.percent}%`]),
      ...[says.was, says.price].filter((n) => n !== undefined).map(brl),
    ];
    if (!alt) out.push(`${name}: the picture carries text and the alt is empty`);
    for (const piece of spoken) if (!alt.includes(piece)) out.push(`${name}: the alt does not say ${piece}`);
    for (const piece of alt.match(/R\$ [\d.]+,\d\d|\d+%/g) ?? [])
      if (!spoken.includes(piece)) out.push(`${name}: the alt says ${piece}, the picture does not`);
  }
  return out;
}

test('★ every home banner opens the product it shows, at the price it prints', () => {
  assert.deepEqual(bannerProblems(STOREFRONT, CATALOG), []);
  // ⟂ ANTI-VACUUM: the rule read every piece of art written down, not an empty home.
  assert.deepEqual(homeBanners(STOREFRONT).map((b) => b.name).sort(), Object.keys(ART).sort());
});

test('the art is on disk, JPEG like the library key says, and the carousel ships a mobile piece', () => {
  const dir = join(DATASET, 'assets/catalog');
  for (const { name } of homeBanners(STOREFRONT)) {
    const entry = MANIFEST.banners[name];
    assert.ok(entry, `${name} is not in the photo manifest`);
    for (const file of Object.values(entry)) {
      assert.ok(existsSync(join(dir, file)), `${name}: ${file} is missing`);
      assert.equal(readFileSync(join(dir, file)).subarray(0, 3).toString('hex'), 'ffd8ff', `${file} is not a JPEG`);
    }
  }
  const hero = STOREFRONT.banners.find((b) => b.slot === 'storefront:home.hero');
  for (const m of hero.media) assert.ok(MANIFEST.banners[m.banner].mobile, `${m.banner} has no mobile piece`);
});

test('⟂ a moved price, a category link, a stale alt and an unknown picture are each named', () => {
  const broken = (edit) => {
    const storefront = structuredClone(STOREFRONT);
    const catalog = { products: structuredClone(CATALOG.products.filter((p) => Object.values(ART).some((a) => a.shows === p.handle))) };
    edit(storefront, catalog);
    return bannerProblems(storefront, catalog).join('\n');
  };
  const product = (c, name) => c.products.find((p) => p.handle === ART[name].shows);
  assert.equal(broken(() => {}), '');
  assert.match(broken((_, c) => { product(c, 'keen-jasper').skus[0].amount = 38000; }), /keen-jasper: prints R\$ 390,00/);
  assert.match(broken((_, c) => { product(c, 'paolo').skus[0].amount = 0; }), /paolo: .* has no price/);
  assert.match(broken((s) => { s.banners[0].media[0].link = '/tenis'; }), /air-max-excee: opens \/tenis/);
  assert.match(broken((s) => { s.banners[1].media[0].alt = 'Até 20% off'; }), /strip-calf-belt: the alt says 20%/);
  assert.match(broken((s) => { s.banners[0].media[0].banner = 'mystery'; }), /mystery: nothing written down/);
});
