// ★★ `bin/seed.mjs --phase home` RUN FOR REAL, TWICE, against an EPHEMERAL fake kernel.
//
//   node --test bin/seed-home-phase.test.mjs        (or: bash bin/test.sh)
//
// The phase exists so that new banner art reaches a shop that is ALREADY OPEN. ⛔ It is proven here against an
// HTTP server on 127.0.0.1 that holds what it is told to place, and on a bench; never first on a deployed box.
//
// What is held:
//   · a home carrying another campaign ends carrying the declared one: same blocks, new art, link AND alt text;
//   · a slot the old home did not use is filled, and a block a person added beyond the declaration is left alone;
//   · nothing else is sent: no product, price, promotion, page, setting, install or removal;
//   · the second run writes NOTHING and uploads NOTHING.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const SEED = join(HERE, 'seed.mjs');
const DATASET = join(HERE, '..', 'seed', 'dataset');
const DECLARED = JSON.parse(readFileSync(join(DATASET, 'storefront.json'), 'utf8'));
const STORES = { tok_forgeco: ['forge', 'outlet'], tok_forgecafe: ['cafe', 'balcao'] };
const HUMAN = 'hp_human';

/** The shop before: the same slots with old art and no alt, the strip empty, and one banner a person added. */
function homeBefore() {
  const row = (extension_id, component, target, position, config, placement_id) => ({
    extension_id, component, declared_target: target, target, position, enabled: true, has_placement: true, active: true, placement_id, config,
  });
  const out = [];
  for (const b of DECLARED.banners.filter((b) => b.slot !== 'storefront:home.banner_strip'))
    out.push(row('banners', 'banner', b.slot, 0, { style: b.style, media: [{ asset_id: 'ast_old', link: '/tenis' }] }, `hp_${out.length}`));
  const seen = {};
  for (const s of DECLARED.shelves) out.push(row('shelves', 'shelf', s.slot, (seen[s.slot] = (seen[s.slot] ?? -1) + 1), { ...s.config }, `hp_${out.length}`));
  out.push(row('banners', 'banner', 'storefront:home.below_categories', 1, { style: 'mosaic', media: [{ asset_id: 'ast_hers' }] }, HUMAN));
  return out;
}

async function fakeKernel() {
  const rows = homeBefore();
  const assets = [];
  const bytes = new Map();
  const writes = [];
  let api = '';
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith('/bytes/')) {
      const key = url.pathname.slice('/bytes/'.length);
      if (req.method === 'PUT') bytes.set(key, raw);
      res.writeHead(bytes.has(key) ? 200 : 404);
      return res.end(req.method === 'GET' ? bytes.get(key) : undefined);
    }
    const stores = STORES[(req.headers.authorization ?? '').replace(/^Bearer /, '')];
    if (!stores) return send(401, { code: 'unauthorized' });
    const name = url.pathname.split('/').pop();
    if (req.method === 'POST') {
      const input = JSON.parse(raw.toString() || '{}');
      writes.push({ name, input });
      if (name === 'media.request_upload') {
        const provider_key = `t_1/${writes.length}-${input.filename}`;
        return send(200, { provider_key, upload_url: `${api}/bytes/${encodeURIComponent(provider_key)}` });
      }
      if (name === 'asset.create') {
        assets.push({ id: `ast_${assets.length}`, filename: input.filename, provider_key: input.provider_key, mime: input.mime, kind: 'image' });
        return send(200, { ok: true, value: { asset_id: assets.at(-1).id } });
      }
      if (name === 'composition.place')
        rows.push({ extension_id: input.extension_id, component: input.component, declared_target: input.slot, target: input.slot, position: 9, enabled: true, has_placement: true, active: true, placement_id: `hp_${rows.length}`, config: input.config });
      if (name === 'composition.update_config') rows.find((r) => r.placement_id === input.placement_id).config = input.config;
      return send(200, { ok: true });
    }
    if (name === 'stores') return send(200, stores.map((h) => ({ id: `sto_${h}`, handle: h, name: h, status: 'active' })));
    if (name === 'assets') return send(200, Number(url.searchParams.get('page') ?? 1) > 1 || Number(url.searchParams.get('offset') ?? 0) > 0 ? [] : assets);
    if (name === 'extension_composition') return send(200, url.searchParams.get('store') === 'sto_forge' ? rows : []);
    return send(500, { code: 'unexpected', message: `the fake kernel does not serve ${req.method} ${url.pathname}` });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  api = `http://127.0.0.1:${server.address().port}`;
  return { api, rows, assets, writes, close: () => server.close() };
}

async function seed(api, tenant) {
  const env = { ...process.env, FORGE_OPERATOR_TOKEN: `tok_${tenant}`, FORGE_REVALIDATE_SECRET: '', FORGE_SEED_DATASET_DIR: DATASET };
  try {
    const { stdout, stderr } = await run(process.execPath, [SEED, '--phase', 'home', '--tenant', tenant, '--api', api], { env, maxBuffer: 8 * 1024 * 1024 });
    return { code: 0, out: stdout + stderr };
  } catch (e) {
    return { code: e.code ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

test('★★★ an open shop with the old campaign ends with the declared one, alt text included, and the re-run writes nothing', async () => {
  const kernel = await fakeKernel();
  try {
    const first = await seed(kernel.api, 'forgeco');
    assert.equal(first.code, 0, first.out);
    assert.match(first.out, /home — done\. Nothing else was asked of this box\./, first.out);

    const nameOf = (id) => kernel.assets.find((a) => a.id === id)?.filename;
    for (const block of DECLARED.banners) {
      const row = kernel.rows.find((r) => r.extension_id === 'banners' && r.target === block.slot && r.placement_id !== HUMAN);
      assert.deepEqual(
        row.config.media.map((m) => [nameOf(m.asset_id), m.link, m.alt]),
        block.media.map((m) => [`banner-${m.banner}.jpg`, m.link, m.alt]),
        `${block.slot} is not what storefront.json declares`,
      );
    }
    assert.deepEqual(kernel.rows.find((r) => r.placement_id === HUMAN).config.media, [{ asset_id: 'ast_hers' }], "a person's block was touched");
    assert.deepEqual(
      [...new Set(kernel.writes.map((w) => w.name))].sort(),
      ['asset.create', 'composition.place', 'composition.update_config', 'media.request_upload'],
      'the phase sent a command that is not about the home',
    );
    assert.deepEqual(kernel.writes.filter((w) => w.name === 'composition.place').map((w) => w.input.slot), ['storefront:home.banner_strip']);

    kernel.writes.length = 0;
    const second = await seed(kernel.api, 'forgeco');
    assert.equal(second.code, 0, second.out);
    assert.deepEqual(kernel.writes, [], 'the second run wrote — the phase is not idempotent');
  } finally {
    kernel.close();
  }
});

test('a tenant without the sports store is a named no-op', async () => {
  const kernel = await fakeKernel();
  try {
    const r = await seed(kernel.api, 'forgecafe');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /home — the sports store is not on this tenant, skipped/);
    assert.deepEqual(kernel.writes, []);
  } finally {
    kernel.close();
  }
});
