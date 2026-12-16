// ★★ v031/G (item 25) — THE SEVEN CONTENT CHECKS, PROVEN AGAINST BOXES THAT ARE RIGHT AND BOXES THAT ARE NOT.
//
//   node --test bin/verify-content.test.mjs        (or: bash bin/test.sh)
//
// ⛔ NEVER AGAINST A REAL BOX. Every box here is FABRICATED from the tracked dataset by a fake read face written
// in THIS file — and written independently of `bin/verify-content.mjs`: publication and facet counting are
// re-implemented below on purpose, because a fake that called the verifier's own `assortmentOf`/
// `expectedFacets` would agree with any bug in them and prove nothing.
//
// What is held:
//   1 · a box born right from `seed/dataset/` is GREEN, end to end, through the real CLI over HTTP;
//   2 · a box born WITHOUT the idle shelf is RED — and the run names exactly which checks see it, and why the
//       others cannot (they grade things the idle shelf does not touch; see the test's own comment);
//   3 · each of the checks has its own sabotage, and goes red alone;
//   4 · a read that stops publishing a name is the verifier's ⚑ (exit 2), never a ✗ about the box.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { assortmentOf, CHECKS, gather, judge, loadDataset } from './verify-content.mjs';
import { ADMIN_WIDGETS_SLOT } from '../seed/widgets.mjs';

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const VERIFIER = join(HERE, 'verify-content.mjs');
const DS = loadDataset();
const OWNER = DS.storefront.owner;
const clone = (x) => structuredClone(x);

// ── the fake kernel — INDEPENDENT of the verifier ──────────────────────────────────────────────────────────

/** Publication as the seeder does it, re-written here: idle never; a handle list, or a category regex. */
function publish(store, products, idle) {
  const out = [];
  for (const p of products) {
    if (idle.includes(p.handle)) continue;
    if ((store.assortment.handles ?? []).includes(p.handle)) out.push(p);
    else if (store.assortment.categories !== undefined && new RegExp(store.assortment.categories).test(p.categoryPath)) out.push(p);
  }
  return out;
}

/** What `read.products?facets=1` counts, re-written here: per facetable key, products per String(value). */
function facetsOver(products, facetable) {
  const custom_fields = [];
  for (const key of facetable) {
    const tally = {};
    for (const p of products) {
      const v = p.metadata?.[key];
      if (v === undefined || v === null || v === '') continue;
      tally[String(v)] = (tally[String(v)] ?? 0) + 1;
    }
    const values = Object.entries(tally).map(([value, count]) => ({ value, count }));
    if (values.length) custom_fields.push({ key, values });
  }
  return { options: [], custom_fields, price: null, brands: [] };
}

const doc = (p, i) => ({
  product_id: `prod_${i}`,
  handle: p.handle,
  title: p.title,
  status: 'active',
  metadata: p.metadata ?? {},
  media: p.media?.length ? p.media : p.skus.flatMap((s) => s.media ?? []),
  skus: p.skus.map((s, j) => ({ id: `sku_${i}_${j}`, code: s.code, amount: s.amount, is_default: Boolean(s.is_default) })),
  categories: [{ category_id: `cat_${p.categoryPath}`, path: p.categoryPath, is_primary: true }],
  available: true,
});

const SEEDER_SCOPES = ['catalog.category.write', 'catalog.product.publish', 'catalog.product.write', 'shipping.write', 'inventory.adjust'];

/** The forgeco tenant as a birth from `ds` leaves it. `idleShelf: false` = the box of a dataset with no shelf. */
function bornBox(ds = DS, { idleShelf = true } = {}) {
  const idle = idleShelf ? (ds.catalog.idle_shelf?.handles ?? []) : [];
  const ids = new Map(ds.catalog.products.map((p, i) => [p.handle, i]));
  const tenantStores = ['forge', 'outlet'];
  const stores = tenantStores.map((h) => ({ id: `sto_${h}`, handle: h }));
  const published = {};
  for (const s of ds.catalog.stores.filter((s) => tenantStores.includes(s.handle))) {
    published[`sto_${s.handle}`] = publish(s, ds.catalog.products, idle).map((p) => doc(p, ids.get(p.handle)));
  }
  const forgeDocs = published[`sto_${OWNER}`];
  const admin = (ds.storefront.admin_widgets ?? []).concat('subscriptions/latest_subscriptions').map((name, i) => ({
    extension_id: name.split('/')[0], component: name.split('/')[1], declared_target: ADMIN_WIDGETS_SLOT, target: ADMIN_WIDGETS_SLOT,
    position: i, enabled: true, has_placement: true, placement_id: `plc_admin_${i}`, config: {}, active: true,
  }));
  const shelves = (ds.storefront.shelves ?? []).map((s, i) => ({
    extension_id: 'shelves', component: 'shelf', declared_target: s.slot, target: s.slot, position: i, enabled: true,
    has_placement: true, placement_id: `plc_shelf_${i}`, config: { ...s.config }, active: true,
  }));
  return {
    stores,
    published,
    categories: Object.fromEntries(ds.catalog.categories.map((c, i) => [`cat_${i}`, { name: c.name, path: c.path, status: 'active', icon_media: c.icon_provider_key ?? null, icon_kind: c.icon_provider_key ? 'image' : null }])),
    reviews: Object.keys(ds.showcase.reviews ?? {}).flatMap((h) => {
      const d = forgeDocs.find((p) => p.handle === h);
      return d ? [{ id: `rev_${h}`, created_at: '2026-10-07T00:00:00Z', product_id: d.product_id, rating: 5, body: 'ok', author: 'A', verified: true, status: 'approved' }] : [];
    }),
    // The recommendations app's `pairing` rows, as its seed leaves them: every hand-made pair of the dataset,
    // plus ONE pair per rule of `pairing.rules`, drawn here from the published shelf (base matching `when`,
    // partner matching `with`) — enough to hold the rule half without re-implementing the app's generator.
    pairs: [
      ...(ds.showcase.pairs ?? []).map((p) => [p.base, p.paired, p.position]),
      ...(ds.showcase.pairing?.rules ?? []).map((r) => {
        const base = forgeDocs.find((d) => new RegExp(r.when).test(d.categories[0].path));
        const partner = forgeDocs.find((d) => new RegExp(r.with).test(d.categories[0].path));
        return [base.handle, partner.handle, 1];
      }),
    ].map(([b, q, position], i) => {
      const id = (h) => forgeDocs.find((d) => d.handle === h)?.product_id ?? `prod_unpublished_${h}`;
      return { id: `pair_${i}`, created_at: '2026-10-07T00:00:00Z', product_id: id(b), paired_product_id: id(q), paired_handle: q, position };
    }),
    simulator: { card_rules: JSON.stringify(ds.storefront.payment_simulator.card_rules), card_default_outcome: ds.storefront.payment_simulator.card_default_outcome, pix_mode: 'manual' },
    installed: [{ installation_id: 'ins_1', extension_id: 'demo-data', status: 'active', scopes: [...SEEDER_SCOPES] }],
    customFields: ds.customFields.map((f, i) => ({ id: `cfd_${i}`, owner_entity: 'product', key: f.key, type: f.type, required: false, options: [], facetable: Boolean(f.facetable), source: 'app:demo-data', status: 'active', label: f.key, pii: null })),
    facetable: ds.customFields.filter((f) => f.facetable).map((f) => f.key),
    composition: { [`sto_${OWNER}`]: [...shelves, ...admin], sto_outlet: [...admin] },
    pages: [
      ...(ds.storefront.pages ?? []).map((p, i) => ({ id: `pg_${i}`, store_id: `sto_${OWNER}`, slug: p.slug, title: p.title, template_key: null, published: true, archived_at: null })),
      { id: 'pg_qa', store_id: `sto_${OWNER}`, slug: ds.storefront.qa_draft_page.slug, title: ds.storefront.qa_draft_page.title, template_key: null, published: false, archived_at: null },
    ],
    promotions: (ds.promotions ?? []).map((p, i) => ({ id: `promo_${i}`, name: p.name, label: p.label, state: 'active' })),
    home: homePage(ds),
  };
}

/** The home as the vitrine renders it: a linked picture per banner, the library's lower-cased `-m` for mobile. */
function homePage(ds) {
  const img = (name, alt) => `<picture><source srcSet="x"/><img src="/api/img/orig/1920/t_1/01abc-banner-${name}.jpg" alt="${alt.replaceAll('&', '&amp;')}" loading="lazy"/></picture>`;
  const a = (href, inner) => `<a data-part="link" href="${href}"><div>${inner}</div></a>`;
  const tiles = ds.storefront.banners.filter((b) => b.slot.startsWith('storefront:home.')).flatMap((b) =>
    b.media.map((m) => a(m.link, img(m.banner, m.alt ?? '') + (b.style === 'carousel' ? img(`${m.banner}-m`, m.alt ?? '') : ''))));
  const promos = ds.storefront.shelves.filter((s) => s.banner && s.slot.startsWith('storefront:home.')).map((s) => a(s.config.banner_link, img(s.banner, '')));
  return `<!doctype html><main><a href="/"><img src="/logo.svg" alt="forge"/></a>${[...tiles, ...promos].join('')}</main>`;
}

/** The read door over a fabricated box — the same routes the CLI calls. `drop` removes one key from one read. */
function doorOver(box, { drop } = {}) {
  const strip = (read, rows) => (drop?.read === read ? rows.map((r) => { const c = { ...r }; delete c[drop.key]; return c; }) : rows);
  const page = (all, q) => {
    const limit = Number(q.limit ?? 24);
    const p = Number(q.page ?? 1);
    return { items: all.slice((p - 1) * limit, p * limit), page: p, limit, total: all.length };
  };
  return {
    page: async () => box.home,
    internal: async (name, q = {}) => {
      if (name === 'stores') return strip('stores', box.stores.map((s) => ({ ...s, name: s.handle })));
      if (name === 'extension_composition') return strip('extension_composition', box.composition[q.store] ?? []);
      if (name === 'extension_records') {
        // The real read answers an EMPTY page for a model the app does not declare — never a 404 — so the fake does.
        const rows = q.extension === 'reviews' && q.model === 'review' ? box.reviews : q.extension === 'recommendations' && q.model === 'pairing' ? box.pairs : [];
        return page(strip('extension_records', rows), q);
      }
      if (name === 'extension_config') return q.extension === 'payment-reference' ? box.simulator : null;
      if (name === 'installed_extensions') return strip('installed_extensions', box.installed);
      if (name === 'custom_field_definitions') return strip('custom_field_definitions', box.customFields);
      if (name === 'pages') return page(strip('pages', box.pages.filter((p) => !q.store_id || p.store_id === q.store_id)), q);
      if (name === 'promotions_admin') {
        const off = Number(q.offset ?? 0);
        return { items: strip('promotions_admin', box.promotions).slice(off, off + Number(q.limit ?? 25)), total: box.promotions.length };
      }
      throw new Error(`the fake face does not serve internal/${name}`);
    },
    publicRead: async (name, q = {}) => {
      if (name === 'categories') return Object.fromEntries(Object.entries(box.categories).map(([k, v]) => [k, drop?.read === 'categories' ? (({ [drop.key]: _, ...rest }) => rest)(v) : v]));
      if (name === 'products') {
        let rows = box.published[q.store] ?? null;
        if (!rows) return null;
        if (q.category) rows = rows.filter((p) => p.categories.some((c) => c.path === q.category || c.path.startsWith(`${q.category}.`)));
        const answer = page(strip('products', rows), q);
        if (q.facets === '1') answer.facets = box.facetsOverride?.[q.category ?? ''] ?? facetsOver(rows, box.facetable);
        return answer;
      }
      throw new Error(`the fake face does not serve ${name}`);
    },
  };
}

/** `gather` + `judge` in process: what the CLI does, without HTTP. Returns the judgement, keyed by check id. */
async function verdictOf(box, ds = DS, { carriesDataset = true, drop } = {}) {
  const collected = await gather(ds, doorOver(box, { drop }), { tenant: 'forgeco', carriesDataset });
  const { report, failures } = judge(ds, collected);
  const by = Object.fromEntries(report.map((r) => [r.check.id, r]));
  return { by, failures, red: report.filter((r) => r.bad).map((r) => r.check.id) };
}

/** The same box behind a real HTTP server, for the CLI. */
async function serve(box, opts) {
  const door = doorOver(box, opts);
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const q = Object.fromEntries(url.searchParams);
    const internal = url.pathname.startsWith('/v1/read/internal/');
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(await door.page('/'));
    }
    const name = url.pathname.replace(internal ? '/v1/read/internal/' : '/v1/read/', '');
    try {
      const body = internal ? await door.internal(name, q) : await door.publicRead(name, q);
      if (body === null) {
        res.writeHead(404, { 'content-type': 'application/json' });
        return res.end('{"error":{"kind":"not_found"}}');
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    } catch (error) {
      res.writeHead(500);
      res.end(String(error?.message ?? error));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { api: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

async function cli(api, tenant = 'forgeco') {
  try {
    const { stdout } = await run(process.execPath, [VERIFIER, '--api', api, '--tenant', tenant], {
      env: { ...process.env, FORGE_OPERATOR_TOKEN: 'tok_fake' },
      maxBuffer: 16 * 1024 * 1024,
    });
    return { code: 0, out: stdout };
  } catch (e) {
    return { code: e.code ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

// ── the tests ──────────────────────────────────────────────────────────────────────────────────────────────

test('⟂ ANTI-VACUUM — seven checks, named after the seven tests that left the product, and the home a shopper sees', () => {
  assert.deepEqual(CHECKS.map((c) => c.id), [
    'demo-close', 'demo-close.e2e', 'demo-coherence.e2e', 'demo-facets.e2e', 'idle-shelf', 'seed-curation-inventory', 'admin-widget-order-per-tenant.e2e',
    'home-banners',
  ]);
  assert.ok(DS.catalog.products.length > 2000, 'the tracked dataset is not the shoe catalogue');
  assert.ok((DS.catalog.idle_shelf?.handles ?? []).length > 0, 'the tracked dataset declares no idle shelf');
});

test('the assortment rule: `.` sells everything but the idle shelf, a handle list sells exactly itself', () => {
  const products = [{ handle: 'a', categoryPath: 'x' }, { handle: 'b', categoryPath: 'y.z' }, { handle: 'c', categoryPath: 'y' }];
  assert.deepEqual(assortmentOf({ assortment: { categories: '.' } }, products, ['b']).map((p) => p.handle), ['a', 'c']);
  assert.deepEqual(assortmentOf({ assortment: { handles: ['c'] } }, products).map((p) => p.handle), ['c']);
});

test('★★★ a box born RIGHT from seed/dataset is green — every one of them, end to end through the CLI', async () => {
  const face = await serve(bornBox());
  try {
    const { code, out } = await cli(face.api);
    for (const id of CHECKS.map((c) => c.id)) assert.match(out, new RegExp(`✓ \\[${id.replace('.', '\\.')}\\]`), out);
    assert.match(out, /VERDICT: the content is what the dataset declares\./, out);
    assert.equal(code, 0, out);
  } finally {
    face.close();
  }
});

test('★★★ DoD G·8 — a box born WITHOUT the idle shelf is RED, and the run says which checks saw it', async () => {
  // ⚠️ THE SPEC SAYS "the 7 checks red on a box without the idle_shelf". MEASURED HERE: the box publishes the
  // thirteen it should hold back, and THREE checks see that, because three of them grade what is published:
  // `idle-shelf` (thirteen on sale), `demo-coherence.e2e` (the window is not the assortment) and
  // `demo-facets.e2e` (every listing counts thirteen too many). The other four grade icons, reviews and the
  // card ficha (`demo-close`, `demo-close.e2e`), the curation inventory and the admin board — none of which the
  // idle shelf touches. Making them red on this box would take a shared precondition that turns every check
  // red together, i.e. ONE check wearing seven names. So the run is red, the three are named, the four are
  // asserted GREEN (so a change that silently made them depend on it would show), and each of the seven has
  // its OWN sabotage below.
  const face = await serve(bornBox(DS, { idleShelf: false }));
  try {
    const { code, out } = await cli(face.api);
    assert.equal(code, 1, out);
    for (const id of ['idle-shelf', 'demo-coherence.e2e', 'demo-facets.e2e']) assert.match(out, new RegExp(`✗ \\[${id.replace('.', '\\.')}\\]`), out);
    for (const id of ['demo-close', 'demo-close.e2e', 'seed-curation-inventory', 'admin-widget-order-per-tenant.e2e'])
      assert.match(out, new RegExp(`✓ \\[${id.replace('.', '\\.')}\\]`), out);
    assert.match(out, /no shop of this tenant publishes an idle product — ON SALE:/, out);
    assert.match(out, /NOT IN THE ASSORTMENT/, out);
  } finally {
    face.close();
  }
});

test('★★ and a DATASET with no idle shelf is red at its own check — the declaration itself is gone', async () => {
  const ds = clone(DS);
  delete ds.catalog.idle_shelf;
  const { red, by } = await verdictOf(bornBox(ds), ds);
  assert.ok(red.includes('idle-shelf'), JSON.stringify(by['idle-shelf']));
  assert.match(JSON.stringify(by['idle-shelf'].lines), /idle_shelf is ABSENT/);
});

// ── one sabotage per check, each alone ─────────────────────────────────────────────────────────────────────

const onlyRed = async (box, ds, id) => {
  const v = await verdictOf(box, ds);
  assert.deepEqual(v.red, [id], `expected ONLY ${id} red, got ${v.red.join(', ') || 'nothing'}`);
  return v.by[id];
};

test('SABOTAGE 1 · demo-close — a root category served WITHOUT its icon', async () => {
  const box = bornBox();
  const root = Object.values(box.categories).find((c) => c.path === 'botas');
  root.icon_media = null;
  const r = await onlyRed(box, DS, 'demo-close');
  assert.match(JSON.stringify(r.lines), /iconless on the box: botas/);
});

test('SABOTAGE 2 · demo-close.e2e — the simulator ficha was never written', async () => {
  const box = bornBox();
  box.simulator = null;
  const r = await onlyRed(box, DS, 'demo-close.e2e');
  assert.match(JSON.stringify(r.lines), /payment-reference has NO config/);
});

test('SABOTAGE 3 · demo-coherence.e2e — one published product lost its photo', async () => {
  const box = bornBox();
  box.published[`sto_${OWNER}`][0].media = [];
  const r = await onlyRed(box, DS, 'demo-coherence.e2e');
  assert.match(JSON.stringify(r.lines), /1 without media/);
});

test('SABOTAGE 3b · demo-coherence.e2e — the recommendations app holds NO pair (the curation lost its reader)', async () => {
  const box = bornBox();
  box.pairs = [];
  const r = await onlyRed(box, DS, 'demo-coherence.e2e');
  const lines = JSON.stringify(r.lines);
  assert.match(lines, /every curated buy-together pair is on the box/);
  for (const p of DS.showcase.pairs) assert.ok(lines.includes(`${p.base} → ${p.paired}`), `the red does not name ${p.base} → ${p.paired}`);
  assert.match(lines, /no pair on the box obeys/);
});

test('SABOTAGE 3c · demo-coherence.e2e — ONE curated pair is missing, and it is named', async () => {
  const box = bornBox();
  const [gone] = DS.showcase.pairs.slice(-1);
  box.pairs = box.pairs.filter((r) => r.paired_handle !== gone.paired);
  const r = await onlyRed(box, DS, 'demo-coherence.e2e');
  const bad = r.lines.filter((l) => !l.ok);
  assert.equal(bad.length, 1, JSON.stringify(bad));
  assert.match(bad[0].detail, new RegExp(`MISSING .*${gone.base} → ${gone.paired}`));
});

test('SABOTAGE 3d · demo-coherence.e2e — a pair pointed the other way is not the curated pair', async () => {
  const box = bornBox();
  const p = DS.showcase.pairs[0];
  const row = box.pairs.find((r) => r.paired_handle === p.paired);
  [row.product_id, row.paired_product_id] = [row.paired_product_id, row.product_id];
  const r = await onlyRed(box, DS, 'demo-coherence.e2e');
  assert.match(JSON.stringify(r.lines), new RegExp(`${p.base} → ${p.paired}`));
});

test('SABOTAGE 3e · demo-coherence.e2e — the pairs the RULES draw are gone, the hand-made ones stayed', async () => {
  const box = bornBox();
  box.pairs = box.pairs.slice(0, DS.showcase.pairs.length);
  const r = await onlyRed(box, DS, 'demo-coherence.e2e');
  const bad = r.lines.filter((l) => !l.ok);
  assert.equal(bad.length, 1, JSON.stringify(bad));
  for (const rule of DS.showcase.pairing.rules) assert.ok(bad[0].detail.includes(rule.when), bad[0].detail);
});

test('SABOTAGE 4 · demo-facets.e2e — a listing that lost an axis', async () => {
  const box = bornBox();
  const forge = box.published[`sto_${OWNER}`].filter((p) => p.categories[0].path.startsWith('tenis.'));
  const f = facetsOver(forge, box.facetable);
  f.custom_fields = f.custom_fields.filter((c) => c.key !== 'genero');
  box.facetsOverride = { tenis: f };
  const r = await onlyRed(box, DS, 'demo-facets.e2e');
  assert.match(JSON.stringify(r.lines), /genero ABSENT on the box/);
});

test('SABOTAGE 5 · idle-shelf — a hand-picked shelf the criterion would not choose', async () => {
  const ds = clone(DS);
  const handles = ds.catalog.idle_shelf.handles;
  const stranger = ds.catalog.products.find((p) => p.categoryPath === ds.catalog.products.find((q) => q.handle === handles[0]).categoryPath && p.handle !== handles[0] && p.skus.length > 1);
  handles[0] = stranger.handle;
  const r = await onlyRed(bornBox(ds), ds, 'idle-shelf');
  assert.match(JSON.stringify(r.lines), /derived .* declared/);
});

test('SABOTAGE 6 · seed-curation-inventory — a curated page that quietly stopped being declared', async () => {
  const ds = clone(DS);
  ds.storefront.pages = ds.storefront.pages.filter((p) => p.slug !== 'faq');
  const r = await onlyRed(bornBox(ds), ds, 'seed-curation-inventory');
  assert.match(JSON.stringify(r.lines), /CHANGED: the institutional pages/);
});

test('SABOTAGE 6b · seed-curation-inventory — the QA draft is PUBLISHED on the box', async () => {
  const box = bornBox();
  box.pages.find((p) => p.slug === DS.storefront.qa_draft_page.slug).published = true;
  await onlyRed(box, DS, 'seed-curation-inventory');
});

// ── ★★★ v032/F — THE BOX IS ASKED FOR THE PROMOTIONS THE WINDOW APPLIES, NOT THE SIXTEEN THE DATASET DECLARES ──
// Measured 09/10: two rebirths of the staging box ended red on «every promotion scenario is on the box —
// absent: PROMO-01A…, … (12)», and the box was right — `seed/vitrine.mjs` creates only the subset
// `seed/vitrine.json → promotions.apply` names. `bornBox` above fabricates all sixteen, which is why the suite
// never saw it. The subset here is read off `seed/vitrine.json` by THIS file, not through the verifier's import,
// so a verifier that went back to the sixteen (or to a typed list) disagrees with it.
const APPLIED = JSON.parse(readFileSync(join(HERE, '..', 'seed', 'vitrine.json'), 'utf8')).promotions.apply;
/** The box a correct birth leaves: only the scenarios the window applies. */
const windowBox = () => {
  const box = bornBox();
  box.promotions = box.promotions.filter((p) => APPLIED.includes(p.name));
  return box;
};

test('★★★ v032/F — a box holding ONLY what the window applies is green, end to end through the CLI', async () => {
  assert.ok(APPLIED.length > 0 && APPLIED.length < DS.promotions.length, `the premise moved: the window applies ${APPLIED.length} of ${DS.promotions.length}`);
  const box = windowBox();
  assert.equal(box.promotions.length, APPLIED.length, 'the fabricated box does not hold the applied subset');
  const face = await serve(box);
  try {
    const { code, out } = await cli(face.api);
    assert.match(out, /✓ every promotion scenario the window applies is on the box/, out);
    assert.match(out, new RegExp(`${APPLIED.length} of ${DS.promotions.length} scenario\\(s\\)`), out);
    assert.equal(code, 0, out);
  } finally {
    face.close();
  }
});

test('SABOTAGE 6c · seed-curation-inventory — ONE scenario the window applies is missing from the box', async () => {
  const box = windowBox();
  const lost = APPLIED[APPLIED.length - 1];
  box.promotions = box.promotions.filter((p) => p.name !== lost);
  const r = await onlyRed(box, DS, 'seed-curation-inventory');
  assert.match(JSON.stringify(r.lines), new RegExp(`absent: ${lost}`));
});

test('SABOTAGE 6d · seed-curation-inventory — the window applies a name the dataset no longer declares', async () => {
  // The seed refuses this loudly (`selectPromotions`); the verdict must not turn it into a shorter, greener list.
  const ds = clone(DS);
  const lost = APPLIED[0];
  ds.promotions = ds.promotions.filter((p) => p.name !== lost);
  const r = await onlyRed(windowBox(), ds, 'seed-curation-inventory');
  assert.match(JSON.stringify(r.lines), new RegExp(`threw: .*no longer declares: ${lost}`));
});

test('SABOTAGE 7 · admin-widget-order — the install order decided the board (subscriptions on top)', async () => {
  const box = bornBox();
  const rows = box.composition[`sto_${OWNER}`].filter((r) => r.target === ADMIN_WIDGETS_SLOT);
  for (const r of rows) r.position = r.extension_id === 'subscriptions' ? -1 : r.position;
  const r = await onlyRed(box, DS, 'admin-widget-order-per-tenant.e2e');
  assert.match(JSON.stringify(r.lines), /forgeco's admin home/);
});

test('★ a read that stops publishing `icon_media` is the verifier\'s WRONG QUESTION (exit 2), never a ✗', async () => {
  const face = await serve(bornBox(), { drop: { read: 'categories', key: 'icon_media' } });
  try {
    const { code, out } = await cli(face.api);
    assert.match(out, /⚑ WRONG QUESTION — read\.categories does not publish `icon_media`/, out);
    assert.ok(!out.includes('✗'), out);
    assert.equal(code, 2, out);
  } finally {
    face.close();
  }
});

test('a tenant that does not carry the dataset is judged on what IS its own: the inventory and its admin board', async () => {
  const v = await verdictOf(bornBox(), DS, { carriesDataset: false });
  for (const id of ['demo-close.e2e', 'demo-coherence.e2e', 'demo-facets.e2e', 'idle-shelf']) assert.ok(v.by[id].skip, `${id} was judged`);
  assert.equal(v.failures, 0);
  assert.ok(v.by['admin-widget-order-per-tenant.e2e'].lines[0].ok);
});

// ── the home a shopper is served ───────────────────────────────────────────────────────────────────────────

test('SABOTAGE · home-banners — an alt that never reached the page is named, with every row in the box still right', async () => {
  const box = bornBox();
  const { banner, alt } = DS.storefront.banners[0].media[0];
  assert.ok(alt, 'the first banner declares no alt, so this test would prove nothing');
  box.home = box.home.replaceAll(`alt="${alt}"`, 'alt=""');
  assert.match(JSON.stringify((await onlyRed(box, DS, 'home-banners')).lines), new RegExp(`${banner}: says \\\\"\\\\" to who cannot see it`));
});

test('SABOTAGE · home-banners — a banner opening somewhere else, and one that is not on the page', async () => {
  const [first, second] = DS.storefront.banners[0].media;
  const box = bornBox();
  box.home = box.home.replace(`href="${first.link}"`, 'href="/tenis"').replaceAll(`banner-${second.banner}`, 'banner-grande');
  const lines = JSON.stringify((await onlyRed(box, DS, 'home-banners')).lines);
  assert.ok(lines.includes(`${first.banner}: opens /tenis`), lines);
  assert.ok(lines.includes(`${second.banner}: not on the page`), lines);
});
