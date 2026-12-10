// THE NIGHTLY BACKUP OF A BOX, PROVEN WITHOUT A BOX — bin/backup-box.sh against a fake docker and the REAL
// restic, into a throwaway local repository.
//
// What it holds:
//   · the two lists the script pins (which service is dumped, which volumes are archived) are the ones
//     bin/snapshot-pair.mjs decides — the box has no node to ask, so a copy is the only option, and a copy
//     nobody compares drifts the day a STATE volume is added;
//   · the two SQL questions are bin/snapshot.sh's, character for character (the restore proof compares counts);
//   · it never writes under gold/ (bin/demo-reset.sh restores gold/LATEST: a nightly take would move it);
//   · every refusal happens before a byte is written; `--plan` touches nothing;
//   · a night sends the dump, the counts, the ledger, the archived volume, the lock and the WHOLE .env and
//     .secrets — and what comes back out of restic is byte for byte what the box had, with valid SHA256SUMS;
//   · a failed dump sends nothing, and neither the staging dir nor the password file outlives the run;
//   · the password never reaches the output.
//
// The restic half needs a restic binary (RESTIC_BIN, or `restic` on PATH). Without one it is reported NOT
// CHECKED by name — never quietly passed.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';
import { after, test } from 'node:test';
import { STATE_DISPOSITION, statePlan } from './snapshot-pair.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const SCRIPT_PATH = join(ROOT, 'bin/backup-box.sh');
const SCRIPT = read('bin/backup-box.sh');
const codeOnly = (text) =>
  text
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
const sqlOf = (text, name) => {
  const m = new RegExp(`^${name}="([\\s\\S]*?)"$`, 'm').exec(text);
  assert.ok(m, `${name}= not found`);
  return m[1];
};

const resticBin = (() => {
  if (process.env.RESTIC_BIN) return process.env.RESTIC_BIN;
  const r = spawnSync('bash', ['-c', 'command -v restic'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
})();

const scratch = mkdtempSync(join(tmpdir(), 'backup-box-guard-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

// ── the pinned lists and questions ───────────────────────────────────────────────────────────────────────

test('the dumped service and the archived volumes are the ones bin/snapshot-pair.mjs decides', () => {
  const plan = statePlan(read('bin/box-down.sh'), STATE_DISPOSITION);
  const archive = plan.filter((p) => p.how === 'archive').map((p) => p.volume).sort();
  const dump = plan.filter((p) => p.how === 'dump').map((p) => p.service);
  const pinnedArchive = (/^ARCHIVE_VOLUMES='([^']*)'/m.exec(SCRIPT)?.[1] ?? '').split(/\s+/).filter(Boolean).sort();
  const pinnedDump = /^DUMP_SERVICE=(\S+)/m.exec(SCRIPT)?.[1];
  assert.deepEqual(pinnedArchive, archive, 'ARCHIVE_VOLUMES in bin/backup-box.sh differs from the archive dispositions');
  assert.deepEqual([pinnedDump], dump, 'DUMP_SERVICE in bin/backup-box.sh differs from the dump disposition');
});

test('the two SQL questions are bin/snapshot.sh\'s, character for character', () => {
  const snap = read('bin/snapshot.sh');
  for (const name of ['COUNTS_SQL', 'MIGRATIONS_SQL']) {
    assert.equal(sqlOf(SCRIPT, name), sqlOf(snap, name), `${name} drifted from bin/snapshot.sh`);
  }
});

test('it never writes under gold/ — the weekly reset restores gold/LATEST', () => {
  assert.doesNotMatch(codeOnly(SCRIPT), /gold\//);
  assert.doesNotMatch(codeOnly(SCRIPT), /snapshot\.sh/);
});

test('the deploy delivers it to the box', () => {
  const m = /^DELIVER=\(([\s\S]*?)^\)/m.exec(read('bin/deploy.sh'));
  assert.ok(m, 'DELIVER=( … ) not found in bin/deploy.sh');
  assert.match(m[1], /^\s*bin\/backup-box\.sh\s*$/m, 'bin/backup-box.sh is not in the DELIVER list of bin/deploy.sh');
});

// ── a fake box ───────────────────────────────────────────────────────────────────────────────────────────

const PASSWORD = `guard-${process.pid}-not-a-real-secret`;
const FAKE_DUMP = 'PGDMP fake custom-format dump\n';
const FAKE_COUNTS = 'forge_control.tenant\t2\ntenant_a.product\t2790\n';
const FAKE_MIGRATIONS = 'system/0001_control.sql\ntenant/0001_init.sql\n';

function fakeDocker(dir) {
  // One script for every docker gesture the backup makes, each recorded in calls.log.
  const bin = join(dir, 'fakebin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, 'docker'),
    `#!/usr/bin/env bash
echo "docker $*" >> "${dir}/calls.log"
args="$*"
case "$args" in
  *" exec -T postgres pg_dump "*) [ "\${FAKE_DUMP_FAILS:-0}" = 1 ] && exit 1; printf %b ${JSON.stringify(FAKE_DUMP.replace(/\n/g, "\\n"))} ;;
  *" exec -T postgres psql "*)
    sql="$(cat)"
    case "$sql" in
      *information_schema.tables*) printf %b ${JSON.stringify(FAKE_COUNTS.replace(/\t/g, '\\t').replace(/\n/g, '\\n'))} ;;
      *_system_migrations*) printf %b ${JSON.stringify(FAKE_MIGRATIONS.replace(/\n/g, '\\n'))} ;;
      *) exit 3 ;;
    esac ;;
  "volume inspect "*) [ "\${FAKE_MEDIA:-1}" = 1 ] ;;
  "run --rm -v "*)
    g="$(printf '%s\\n' "$@" | sed -n 's#^\\(.*\\):/g$#\\1#p')"
    mkdir -p "${dir}/media-src" && printf 'photo-bytes' > "${dir}/media-src/a.jpg"
    tar -C "${dir}/media-src" -cf "$g/vol-media.tar" . ;;
  *) echo "fake docker: unexpected call: $args" >&2; exit 9 ;;
esac
`,
  );
  chmodSync(join(bin, 'docker'), 0o755);
  return bin;
}

function fakeBox(name, { env = {}, secrets = {}, noSecretsFile = false } = {}) {
  const dir = join(scratch, name);
  const box = join(dir, 'box');
  mkdirSync(join(box, 'bin'), { recursive: true });
  const envLines = {
    COMPOSE_PROJECT_NAME: 'forge-demo',
    FORGE_BACKUP_REPOSITORY: join(dir, 'repo'),
    FORGE_BACKUP_TAG: 'box-guard',
    ...env,
  };
  writeFileSync(
    join(box, '.env'),
    Object.entries(envLines)
      .filter(([, v]) => v !== null)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(''),
  );
  const sec = {
    'forge-vault-key': 'vault-key-value',
    'forge-backup-restic-password': PASSWORD,
    'forge-backup-hmac-access-id': 'GOOG1EXAMPLE',
    'forge-backup-hmac-secret': 'hmac-secret-value',
    ...secrets,
  };
  if (!noSecretsFile) {
    writeFileSync(
      join(box, '.secrets'),
      Object.entries(sec)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(''),
    );
  }
  writeFileSync(join(box, 'forge.lock'), '{"forgeVersion":"0.0.0-guard"}\n');
  // The box's accessor, reduced to its bench backend (env-source.sh's own `secret`, without its requires).
  writeFileSync(
    join(box, 'env-source.sh'),
    `secret() { local line; line="$(grep "^$1=" "$(dirname "\${BASH_SOURCE[0]}")/.secrets" 2>/dev/null | tail -n1)"; [ -n "$line" ] || return 1; printf '%s' "\${line#*=}"; }\nPOSTGRES_USER=forge\nPOSTGRES_DB=forge\n`,
  );
  writeFileSync(join(box, 'bin/images-from-lock.sh'), ':\n');
  const fakebin = fakeDocker(dir);
  const tmp = join(dir, 'tmp');
  mkdirSync(tmp);
  return { dir, box, fakebin, tmp, repo: envLines.FORGE_BACKUP_REPOSITORY };
}

function run(fx, args = [], extraEnv = {}) {
  const r = spawnSync('bash', [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    env: {
      PATH: `${fx.fakebin}:${process.env.PATH}`,
      HOME: fx.dir,
      TMPDIR: fx.tmp,
      FORGE_BACKUP_BOX_DIR: fx.box,
      RESTIC_BIN: resticBin || 'restic-not-installed',
      RESTIC_CACHE_DIR: join(fx.dir, 'cache'),
      ...extraEnv,
    },
  });
  return { ...r, out: `${r.stdout}${r.stderr}` };
}

function restic(fx, args) {
  return spawnSync(resticBin, args, {
    encoding: 'utf8',
    env: { ...process.env, RESTIC_REPOSITORY: fx.repo, RESTIC_PASSWORD: PASSWORD, RESTIC_CACHE_DIR: join(fx.dir, 'cache') },
  });
}

// ── refusals ─────────────────────────────────────────────────────────────────────────────────────────────

test('every refusal comes before a byte is written, and names what is missing', () => {
  const cases = [
    ['no-repo', { env: { FORGE_BACKUP_REPOSITORY: null } }, /FORGE_BACKUP_REPOSITORY/],
    ['no-tag', { env: { FORGE_BACKUP_TAG: null } }, /FORGE_BACKUP_TAG/],
    ['no-secrets-file', { noSecretsFile: true }, /\.secrets/],
    ['no-password', { secrets: { 'forge-backup-restic-password': null } }, /forge-backup-restic-password/],
    ['no-hmac', { secrets: { 'forge-backup-hmac-secret': null } }, /forge-backup-hmac-secret/],
  ];
  for (const [name, opts, why] of cases) {
    const fx = fakeBox(`refuse-${name}`, opts);
    // A restic must be "present" for the later refusals to be reached; a stub that would fail loudly is enough.
    const r = run(fx, [], { RESTIC_BIN: '/bin/false' });
    assert.equal(r.status, 2, `${name}: expected refusal (2), got ${r.status}\n${r.out}`);
    assert.match(r.out, why, `${name}: the refusal does not name the cause\n${r.out}`);
    assert.ok(!existsSync(join(fx.box, 'backup')), `${name}: a refusal created the staging dir`);
    assert.ok(!existsSync(join(fx.dir, 'calls.log')), `${name}: a refusal spoke to docker`);
  }
});

test('--plan names the destination and the series, and touches nothing', () => {
  const fx = fakeBox('plan');
  const r = run(fx, ['--plan']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, new RegExp(fx.repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(r.out, /box-guard/);
  assert.ok(!existsSync(join(fx.box, 'backup')));
  assert.ok(!existsSync(join(fx.dir, 'calls.log')));
});

// ── the night, with the real restic ──────────────────────────────────────────────────────────────────────

test('a night: what comes back out of restic is byte for byte what the box had', (t) => {
  if (!resticBin) {
    t.skip('NOT CHECKED — no restic binary (set RESTIC_BIN or install it); the restic half of this guard did not run');
    return;
  }
  const fx = fakeBox('night');
  assert.equal(restic(fx, ['init']).status, 0, 'restic init');
  const r = run(fx);
  assert.equal(r.status, 0, r.out);
  assert.ok(!r.out.includes(PASSWORD), 'the restic password reached the output');

  const snaps = JSON.parse(restic(fx, ['snapshots', '--json']).stdout);
  assert.equal(snaps.length, 1);
  assert.deepEqual(snaps[0].tags, ['box-guard'], 'the snapshot does not carry the series tag');
  assert.equal(snaps[0].hostname, 'forge-demo', 'the snapshot host is not the compose project');
  const stage = join(fx.box, 'backup/staging');
  assert.deepEqual(snaps[0].paths, [stage]);

  const back = join(fx.dir, 'restored');
  const rr = restic(fx, ['restore', `latest:${stage}`, '--target', back]);
  assert.equal(rr.status, 0, rr.stderr);
  const files = readdirSync(back).sort();
  assert.deepEqual(files, ['SHA256SUMS', 'counts.tsv', 'db.dump', 'env.full', 'forge.lock', 'migrations.txt', 'origin', 'secrets.full', 'vol-media.tar']);
  assert.equal(readFileSync(join(back, 'db.dump'), 'utf8'), FAKE_DUMP);
  assert.equal(readFileSync(join(back, 'counts.tsv'), 'utf8'), FAKE_COUNTS);
  assert.equal(readFileSync(join(back, 'migrations.txt'), 'utf8'), FAKE_MIGRATIONS);
  assert.equal(readFileSync(join(back, 'env.full'), 'utf8'), readFileSync(join(fx.box, '.env'), 'utf8'));
  assert.equal(readFileSync(join(back, 'secrets.full'), 'utf8'), readFileSync(join(fx.box, '.secrets'), 'utf8'));
  assert.equal(readFileSync(join(back, 'forge.lock'), 'utf8'), readFileSync(join(fx.box, 'forge.lock'), 'utf8'));
  const sums = spawnSync('sha256sum', ['--quiet', '-c', 'SHA256SUMS'], { cwd: back, encoding: 'utf8' });
  assert.equal(sums.status, 0, `SHA256SUMS does not verify: ${sums.stdout}${sums.stderr}`);
  const tar = spawnSync('tar', ['-tf', join(back, 'vol-media.tar')], { encoding: 'utf8' });
  assert.match(tar.stdout, /a\.jpg/, 'the media archive does not hold the volume');

  assert.ok(!existsSync(stage), 'the staging dir outlived the run');
  assert.deepEqual(readdirSync(fx.tmp), [], 'the password file outlived the run');
  assert.ok(!existsSync(join(fx.box, 'gold')), 'it wrote a gold');
});

test('a failed dump sends nothing, and leaves nothing behind', (t) => {
  if (!resticBin) {
    t.skip('NOT CHECKED — no restic binary');
    return;
  }
  const fx = fakeBox('dump-fails');
  assert.equal(restic(fx, ['init']).status, 0);
  const r = run(fx, [], { FAKE_DUMP_FAILS: '1' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /pg_dump failed/);
  assert.equal(JSON.parse(restic(fx, ['snapshots', '--json']).stdout).length, 0, 'a snapshot was sent anyway');
  assert.ok(!existsSync(join(fx.box, 'backup/staging')));
  assert.deepEqual(readdirSync(fx.tmp), []);
});

test('a box without the media volume backs up without it, and says so', (t) => {
  if (!resticBin) {
    t.skip('NOT CHECKED — no restic binary');
    return;
  }
  const fx = fakeBox('no-media');
  assert.equal(restic(fx, ['init']).status, 0);
  const r = run(fx, [], { FAKE_MEDIA: '0' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /media · absent on this box/);
  const back = join(fx.dir, 'restored');
  restic(fx, ['restore', `latest:${join(fx.box, 'backup/staging')}`, '--target', back]);
  assert.ok(!existsSync(join(back, 'vol-media.tar')));
  assert.ok(existsSync(join(back, 'db.dump')));
});
