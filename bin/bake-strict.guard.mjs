// ★ THE BAKE RUNS THE STRICT PROOF BEFORE IT BAKES.
//
//   node --test bin/bake-strict.guard.mjs        (or: bash bin/test.sh)
//
// A plain `bin/test.sh` answers NOT CHECKED for every rule whose input is absent (no fork `node_modules`, no
// release tree) and still exits 0 — on a v0.3.3 adoption that green hid a manifest evaluator that could not
// read one manifest. Only `FORGE_STRICT_CHECKS=1` turns a rule that could not run into a red, and the README
// (§5) calls it THE proof that this repository adopts a release. So the workflow that publishes the images
// runs it, with what it needs to grade everything (both forks installed, the release's oven as the release
// tree, no bench override), and it runs BEFORE `bin/bake.sh`: a red proof publishes nothing.
//
// Graded from the workflow's text with comments stripped, so a step left behind a `#` does not count.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const codeOf = (yaml) => yaml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
const WORKFLOW = codeOf(readFileSync(join(ROOT, '.github', 'workflows', 'bake.yml'), 'utf8'));

/** The workflow's steps, each one the text from its `- ` to the next. */
function steps() {
  return WORKFLOW.split(/\n(?=\s{6}- )/).slice(1);
}

const strictIndex = () => steps().findIndex((s) => /FORGE_STRICT_CHECKS=1\s+bash bin\/test\.sh/.test(s));

test('★★ bake.yml runs `FORGE_STRICT_CHECKS=1 bash bin/test.sh`', () => {
  assert.ok(strictIndex() >= 0, 'no step of bake.yml runs the strict proof');
});

test('★★ and it runs BEFORE the bake — a red proof publishes nothing', () => {
  const bake = steps().findIndex((s) => /bash bin\/bake\.sh/.test(s));
  assert.ok(bake >= 0, 'bake.yml no longer runs bin/bake.sh — this guard is grading the wrong file');
  assert.ok(strictIndex() >= 0 && strictIndex() < bake, 'the strict proof runs after the images are pushed');
});

test('★ with what it needs to grade everything: both forks installed, the oven as the tree, no bench override', () => {
  const all = steps();
  const strict = all[strictIndex()] ?? '';
  const before = all.slice(0, strictIndex() + 1).join('\n');
  assert.match(before, /cd storefront-coffee && npm ci/, 'the coffee fork is not installed — its suite would be NOT CHECKED');
  assert.match(before, /cd totem && npm ci/, 'the totem fork is not installed — its suite would be NOT CHECKED');
  assert.match(strict, /FORGE_OVEN_IMAGE:\s*\$\{\{\s*steps\.oven\.outputs\.ref\s*\}\}/, 'the release tree is not handed over');
  assert.match(strict, /env -u FORGE_MONOREPO /, 'a bench override could stand in for the release tree');
});

// ⛔ A FRESH RUNNER HAS NO `apps/*/node_modules`. Both forks compile `apps/demo-setup`, and only
// `bin/link-instance-apps.mjs` writes its `node_modules/`; `bin/bake.sh` calls it, but AFTER this proof. A laptop
// kept links from earlier runs, so the fork typecheck was green there and red on every bake of the runner.
test('★★ and each fork\'s instance apps are linked after its install and before the proof', () => {
  const all = steps();
  const before = all.slice(0, strictIndex() + 1).join('\n');
  for (const fork of ['storefront-coffee', 'totem']) {
    const install = before.indexOf(`cd ${fork} && npm ci`);
    const link = before.indexOf(`node bin/link-instance-apps.mjs ${fork}`);
    assert.ok(link >= 0, `${fork}: its instance apps are not linked before the strict proof — the fork typecheck cannot resolve them on a fresh runner`);
    assert.ok(install >= 0 && install < link, `${fork}: the link runs before the fork is installed — it links from an empty node_modules`);
  }
});

// ⛔ A FRESH RUNNER HAS NO `restic`, NO `busybox:1` AND NO `caddy:2`, and three guards need them to run at all.
// Strict, a rule that cannot run is a red: every bake of the runner stopped at NOT CHECKED 11 while a laptop
// that had all three graded everything.
test('★★ and what three guards need (restic, busybox:1, caddy:2) is put on the runner before the proof', () => {
  const before = steps().slice(0, strictIndex()).join('\n');
  assert.match(before, /restic_\$\{v\}_linux_amd64\.bz2[\s\S]*sha256sum -c[\s\S]*\/usr\/local\/bin\/restic/, 'no restic before the strict proof — bin/backup-box.guard.mjs is NOT CHECKED');
  assert.match(before, /docker pull[^\n]*\bbusybox:1\b/, 'no busybox:1 before the strict proof — the stale-mount repair guard is NOT CHECKED');
  assert.match(before, /docker pull[^\n]*\bcaddy:2\b/, 'no caddy:2 before the strict proof — the trusted-peer edge rule is NOT CHECKED');
});

