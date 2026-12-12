// ★ STEP 9 OF A REMOTE BIRTH SPEAKS WHILE IT WORKS — the block, RUN, not read.
//
//   node --test bin/birth-remote-heartbeat.guard.mjs      (or: bash bin/test.sh)
//
// On a deployed box step 9 (`seed-demo`) takes 51–66 minutes, and it was `… | tail -8`: nothing on the terminal
// until the one-shot exited. What this guard reaches: the block between `# >>> THE REMOTE SPEAKING SEED` /
// `# <<< THE REMOTE SPEAKING SEED` of `bin/birth-remote.sh`, sourced into bash with a FAKE `remote_compose`
// (a one-shot that talks for ~3 s, and a database that answers one progress row) and a 1-second beat. No SSH,
// no container. Whether step 9 CALLS the block is asserted on the script's code with comments stripped.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = readFileSync(join(ROOT, 'bin', 'birth-remote.sh'), 'utf8');
const code = (text) =>
  text
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');

function block() {
  const m = SCRIPT.match(/\n# >>> THE REMOTE SPEAKING SEED\n([\s\S]*?)\n# <<< THE REMOTE SPEAKING SEED\n/);
  assert.ok(m, 'bin/birth-remote.sh no longer marks `# >>> THE REMOTE SPEAKING SEED` — this guard runs nothing');
  return m[1];
}

// A one-shot that talks for ~3 s and ends on twelve numbered lines; a database with one running action.
const FAKE = String.raw`
note() { printf '   %s\n' "$*" >&2; }
COMPOSE_FILES=(-f compose.yml)
BIRTH_WORKER=birth
remote_compose() {
  local a
  for a in "$@"; do
    case "$a" in
      run) echo '[seed-demo] media: catalog verified'; sleep 3
           for i in 1 2 3 4 5 6 7 8 9 10 11 12; do echo "[seed-demo] closing line $i"; done
           return "$STUB_RC" ;;
      exec) printf 'demo-data:populate\tproducts\t1287\t2790\n'; return 0 ;;
    esac
  done
}
`;

function run(rc) {
  const sh =
    block() +
    FAKE +
    `\nFORGE_SEED_HEARTBEAT_S=1 seed_demo_speaking_remote forgeco loja; r=$?\necho "END rc=$r" >&2; sleep 2.5\n`;
  return spawnSync('bash', ['-c', sh], { encoding: 'utf8', env: { ...process.env, STUB_RC: String(rc) } }).stderr;
}

test('★★ remote step 9 beats WHILE the one-shot runs, with the phase and count the box database holds', () => {
  const err = run(0);
  const beats = err.split('\n').filter((l) => l.includes('⏱'));
  assert.ok(beats.length >= 2, `a ~3 s one-shot with a 1 s beat produced ${beats.length} beat(s):\n${err}`);
  assert.match(beats[0], /forgeco · demo-data:populate — products 1287\/2790/);
  assert.match(err, /kernel: \[seed-demo\] media: catalog verified/);
});

test("it still ends on the kernel's LAST EIGHT lines, and the beat dies with it", () => {
  const err = run(0);
  const [before, after] = err.split('END rc=0');
  assert.ok(after !== undefined, `the function did not return rc=0:\n${err}`);
  for (let i = 5; i <= 12; i++) assert.match(before, new RegExp(`closing line ${i}\\n`));
  assert.doesNotMatch(before, /closing line 4\n/, 'more than the last eight lines were printed');
  assert.doesNotMatch(after, /⏱/, 'a beat arrived AFTER step 9 returned — the heartbeat outlived its seed');
});

test('a failing one-shot is a failing step: its exit code comes back', () => {
  assert.match(run(3), /END rc=3/);
});

test('the default beat is spaced for an hour-long step — a line every two minutes, not every second', () => {
  assert.match(code(block()), /every="\$\{FORGE_SEED_HEARTBEAT_S:-120\}"/);
});

test('step 9 calls the speaking seed and pipes the one-shot into nothing', () => {
  const step9 = code(SCRIPT).match(/\nfor t in \$TENANTS; do[\s\S]*?seed-demo failed[\s\S]*?\ndone\n/);
  assert.ok(step9, 'step 9 moved; this guard can no longer find it');
  assert.match(step9[0], /\bseed_demo_speaking_remote "\$t" "\$handle"/);
  assert.doesNotMatch(code(SCRIPT), /seed-demo\.js[^\n]*\|/, 'step 9 pipes seed-demo again — a pipe into tail is the silence');
});
