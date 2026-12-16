# forge-demo — the Forge demo instance

This repository **is one box**: the public demonstration store, and the first Forge instance that is not
Forge's own infrastructure. Cliente 1.

It holds what an instance holds — the pin, the configuration, the theme, the composition, its own app, its
birth data — and **no kernel code at all**. Forge arrives as four images, pinned by digest in `forge.lock`.
That is the whole relationship, and the reason there is never a merge:

| this repo owns | this repo pins |
|---|---|
| `compose.yml` and the infra · the themes · the apps it wrote · its data and configuration | the kernel, storefront, checkout and admin **images** |

If you find yourself copying something out of the Forge monorepo into here that is not an image reference or
a list, stop: the kernel is never forked, and everything a customer is supposed to change lives in one of
four places (an app, a decision, its own fields, its storefront).

```
compose.yml            the stack. Ours to edit — three ★-marked differences from the template, each with its reason.
forge.lock             the pin: which Forge this box runs, by digest, and where those bytes came from.
composition.json       WHICH APPS the images compose. An instance's answer, not the product's — and
                       since 02/09 that answer is EVERY app the platform offers (17) plus the two this box
                       wrote, because a demo that ships apps missing hides capabilities that exist. An app
                       the product carries and this box does NOT compose is named in `notComposed` with a
                       reason; `bin/composition.guard.mjs` grades that against the monorepo.
env-source.sh          the one file that knows this box's secrets. Sourced, never read from disk by a container.
.env.example           the boring configuration. Copy to `.env`.
apps/                  the apps THIS box wrote: `demo-setup` (§4b) and `payment-pos` (§4c) — the SOURCE. Their
                       front half is composed into storefront/checkout; their kernel half is MOUNTED (below).
                       §4 is where the third one went.
extensions/            the FORGE_EXTENSIONS_DIR mount — since KP-D2 (Forge v0.3.4) the PACKED kernel half of
                       both apps (`bin/pack-apps.sh`, committed): how they reach the release's pulled kernel.
                       GENERATED: edit `apps/<id>` ⇒ `bash bin/pack-apps.sh` ⇒ commit both. See §1.
themes/                the store themes (`theme_key` on a store names one). `outlet` and `coffee-store` arrive with D2 and C2.
seed/                  the birth data: the stores, the coffee and counter catalogues, the photos — and the
                       STOCK POOL (`catalog.json` → `stock_pool`), products this brand owns that no store
                       sells. They look like an oversight and are the opposite: step 10 builds the stock
                       screen's three alert states by ZEROING them, and refuses a pool under 13.
docs/capabilities/     what this box can DO that it could not before, one page each.
docs/operations/       how this box is OPERATED. `runbook-demo.md` is the online instance's runbook — the
                       deploy order, what to fill in, the weekly reset. This README is the BENCH; that is
                       the box anyone can reach.
bin/                   bake (+ bake-local) · lock-gate · pack-apps · images-from-lock ·
                       verify-composition · deploy · seed · snapshot (the GENERIC take/restore of a box:
                       dump + what the birth minted outside it) · demo-reset (the DEMO's policy over it —
                       docs/operations/runbook-demo.md §2.4)
caddy/                 Caddyfile (the real edge) and Caddyfile.local (the bench edge), plus ONE extension
                       folder per edge — `extra/` (site blocks, read by Caddyfile) and `extra-local/`
                       (fragments, read by Caddyfile.local). Sharing one folder killed the production
                       edge once: `*.caddy` matches `coffee.local.caddy`. See caddy/extra-local/README.md.
```

---

## ★★ 1. How this box is baked — from a Forge RELEASE, in this repository's CI (v032/C)

`image = release × list`. Since v0.3.2 this box bakes its own images exactly the way any customer of Forge
does, following `templates/instance/README.md` §5b in the product to the letter — **no checkout of the Forge
monorepo, anywhere**:

| input | where it comes from |
|---|---|
| **the release** | its published **oven** (`forge-oven:<tag>`), named by digest in the Release's own `forge.lock` (`images.oven`) and stamped with its tag at `/forge-oven/release`. The recipe — `infra/oven/Dockerfile` — is copied **out of the oven**. |
| **the list** | `composition.json`, as is. It declares `"axis": "instance"` (the oven of v0.3.2 reads the axis from the list and refuses `instanceApps` without it). |
| **our apps** | `apps/<id>/` (`instanceApps[].source`), handed over as the oven's `apps` build context. |
| **our two fronts** | `storefront-coffee/` and `totem/`, which install `@forgeco/*` **from npm, at the release's exact version** (`bin/fork-release-pin.guard.mjs`). |

**One script, two callers.** `bin/bake.sh` bakes FOUR images — storefront and checkout out of the recipe, plus
the two forks — and writes `forge.lock` with two it does not bake: the **kernel and the admin of the release**,
`{ "ref": "<release registry>/forge-<name>@sha256:…", "origin": "release" }`, copied from the Release's own
`forge.lock` (`--release-lock`; never typed), and `composition.mounted` naming the apps the pulled kernel
receives on its mount. See [where each image comes from](#where-each-image-comes-from-kp-d1-kp-d2).

- **CI** — `.github/workflows/bake.yml`, on every push to `main` that changes an input of the bake — not one that only changes `forge.lock` (its output), `docs/**` or this README — (and by hand): reads the release this
  repository pins, downloads that Release's `forge.lock`, pulls the oven, runs `bin/bake.sh --registry
  ghcr.io/<org>`, publishes `ghcr.io/<org>/forge-demo-<name>` and uploads the lock as the run's **`forge-lock`
  artifact**.
- **Bench** — `OVEN_IMAGE=<an oven stamped with the release> bash bin/bake-local.sh`: the same recipe into
  this daemon. Its refs name no registry host — the one thing that tells a bench lock apart (the admin's does:
  it is the release's). It downloads the Release's `forge.lock` with your `gh` login, or takes
  `FORGE_RELEASE_LOCK=<file>`.

### Where each image comes from (KP-D1, KP-D2)

| image | origin in `forge.lock` | registry | how a box pulls it |
|---|---|---|---|
| `storefront` · `checkout` | `own build` — baked here, with this box's list (both apps compiled in) | `ghcr.io/repo-nextbridge/forge-demo-*` (public) | anonymously |
| `storefront-coffee` · `totem` | `own build` — our forks | `ghcr.io/repo-nextbridge/forge-demo-*` (public) | anonymously |
| `kernel` · `admin` | **`release`** — the Forge release's own, by digest | the product's **private** Artifact Registry (`southamerica-east1-docker.pkg.dev`) | with a **1-hour token**, see below |

**Why the admin is pulled:** the product's doctrine is "pull by digest what does not differentiate the box,
bake what carries an app that draws a screen". No app of this box draws in the admin (`demo-setup` →
storefront, `payment-pos` → checkout), and the product's fence (`forge-lock-provenance`, run by
`bin/deploy.sh` step 1) stays green with `admin: release` — and turns red, naming the admin, the day an app
here declares an admin block (`bin/deploy.guard.mjs`).

**Why the kernel is pulled too (KP-D2, Forge v0.3.4).** Both apps have a kernel half — `demo-setup`'s manifest,
`payment-pos`'s payment driver — and until v0.3.4 the only way in was to be COMPOSED into a kernel this box
baked. v0.3.4 loads an instance app from a packed directory: `composition.json` declares both
`"kernel": "mounted"`, their kernel half is packed into `extensions/<id>` and committed, and the box mounts it at
`FORGE_EXTENSIONS_DIR` (compose.yml defaults it to `/app/extensions`). The fronts still compile both apps — a
React block reaches a front only by being built into it — so storefront and checkout are still baked here.
`forge.lock` says what is mounted (`composition.mounted`) and `bin/verify-composition.sh` (the release's v0.3.4
copy) proves it against the running kernel: `apps − mounted` in the image, and both apps served from the mount.

⛔ **Two things the kernel refuses, and who catches each first.** A kernel BAKED from this list composes both
apps and then finds them on the mount: the boot dies on a duplicate id — the product's fence refuses that lock
(`own build` kernel + `mounted`) before anything ships. And `apps` must be **the release's list, entry for
entry**: the pulled kernel composes exactly that list (v0.3.4's stated limitation); `bin/bake.sh` refuses a
difference before baking.

#### Regenerating `extensions/` when an app of this box changes

```bash
npm ci                    # the release's tools: `forge pack-extension` (@forgeco/cli) at the pinned version
bash bin/pack-apps.sh     # packs every `instanceApps` entry declared "kernel": "mounted" into extensions/<id>
git add apps/<id> extensions/<id>    # in the SAME change — the artifact carries its source's fingerprint
```

The artifact is stamped with the digest of the source it came from (`forge.sourceDigest`), and an artifact
OLDER than its source is refused by name by the product's fence, which runs in `bin/deploy.sh` (step 1) and in
the bake's CI — so a forgotten repack stops the deploy, not the box. Each app declares the kernels it fits
(`"forge": { "kernel": ">=0.3.4 <0.4.0" }` in its `package.json`): moving to a release outside that range means
widening the range and repacking. `bin/deploy.sh` recreates the kernel when a delivery changes `extensions/`
(the kernel reads its mount at boot only); on a bench, `docker compose up -d --force-recreate --no-deps kernel`.
Guards: `bin/mounted-apps.guard.mjs` (the chain, with its sabotages) and `bin/composed-apps-not-mounted.guard.mjs`
(no composed app on the mount, every mounted app on it).

**The customer gets access through a read-only service account — with no key.** The GCP organization forbids
service-account keys, so nothing is stored on the box or in this repository: `registry-access.json` (versioned,
not a secret) names the account per registry, and at deploy time `bin/deploy.sh` (step 3b) mints a short token
on the machine that deploys —

```bash
gcloud auth print-access-token --impersonate-service-account=<registry-access.json → serviceAccount>
```

— holds it in memory, hands it to the box on **ssh's stdin** for `docker login -u oauth2accesstoken
--password-stdin https://southamerica-east1-docker.pkg.dev`, pulls, and runs `docker logout` on the box. No
`gcloud`, no logged-in account, or no `roles/iam.serviceAccountTokenCreator` on that account ⇒ the deploy
refuses **by name, before anything is delivered** (`bin/registry-pull.guard.mjs`). The CI bake never pulls the
admin; it only writes its ref.

⚠️ **A bench `box-up` pulls the kernel and the admin too.** Log this machine's docker in once, the same way,
before the first `box-up` of a lock with `kernel`/`admin: release`:
`gcloud auth print-access-token --impersonate-service-account=<…> | docker login -u oauth2accesstoken --password-stdin https://southamerica-east1-docker.pkg.dev`.

### ⚠️ Without GCP: you can RUN this box, you cannot BAKE it (measured 2026-10-10, dx-i4)

**To run it, you need no oven — and, since the lock pins `kernel`/`admin: release` (KP-D1, KP-D2), read access
to the release's registry** (a 1-hour token, [above](#where-each-image-comes-from-kp-d1-kp-d2)). The baked images are on GHCR by
digest, and those packages are public: an anonymous pull token answers **200** for each of the six digests
(measured 2026-10-10, when six were baked; four are since KP-D1/KP-D2)
(`curl https://ghcr.io/token?scope=repository:repo-nextbridge/forge-demo-storefront:pull`, then the manifest by
digest — without the token it is 401, and a made-up digest is 404, so the 200 means something). `docker
compose` pulls them on the first `box-up`. That is the "EITHER" line of §2, and it is the path for anyone who
wants the box, not a new build of it.

**To bake it, today you need the oven, and the oven is behind GCP.** The only oven there is lives in the
product's Artifact Registry (`southamerica-east1-docker.pkg.dev/forge-500319/forge-kernel/forge-oven`), and
an anonymous pull is refused: `Unauthenticated requests do not have permission
"artifactregistry.repositories.downloadArtifacts"`. There is no public copy: no `forge-oven` package under
`ghcr.io/repo-nextbridge` (the anonymous token is refused there too), and the Release that would name it by
digest lives in the product repository, which is private. So a developer without access to that project
**cannot run `bin/bake-local.sh`**, and nothing in this repository can change that.

**What is missing, by name:** the release's oven published where a developer can pull it without a cloud
account (a public GHCR package beside the six above, or an image attached to a public Release), and the
release's `forge.lock` readable the same way. Both are the product's to publish, not this instance's. Until
then: change `apps/`, `storefront-coffee/` or `totem/` and let `bake.yml` bake it (§1, CI), or ask someone
with access for the oven's digest and a `docker login` to that registry.

**The lock has no `provenance` block any more.** Every image — the two forks included, which used to travel by
an unpinned `:local` tag — is `{ "ref": "ghcr.io/…@sha256:…", "origin": "own build", "built_from": "v0.3.2" }`.

**It comes back to this repository by PR, from a human.** The workflow runs with `contents: read` and commits
nothing; the lock is what decides what production runs, so it is reviewed like code
(`gh run download <run> -n forge-lock`, commit, PR — `docs/operations/runbook-demo.md` §2.1). `bin/deploy.sh`
reads only the committed file.

⛔ **And the old obligation is a mechanism now.** `bin/deploy.sh stag|prod` refuses, before it touches the
host, a lock with `provenance.origin: "local build"`, any image with `origin: "local build"`, or any ref with no
registry host (`bin/lock-gate.sh`, held by `bin/lock-is-not-local.guard.mjs`). `--allow-local` is a bench
switch and is refused for stag and prod.

★ **The packages on GHCR are PUBLIC** (owner's decision, 2026-10-09): the boxes pull without logging in. GHCR
creates every new package **private**, so after the **first push** of each `forge-demo-<name>` the owner makes
it public with one click in the package's settings. A box whose `.secrets` holds `GHCR_PULL_TOKEN` and
`GHCR_PULL_USER` logs in with them first — optional, and the value never leaves the host.

**What the CI needs from the owner (names only):** `vars.WIF_PROVIDER` — the Workload Identity provider that
may read the product's Artifact Registry, no service account — and `secrets.FORGE_RELEASE_TOKEN`, read access to
the product repository, which is private (this repository's `GITHUB_TOKEN` cannot read another repository's
Release).

**The guards grade against the release, not against a checkout.** `bin/release-tree.mjs` cuts the release's
tree out of the same oven (`docker run … tar`, ~90 MB, once per oven, cached under `~/.cache/forge-demo/`) and
every guard that compares this repository with the product reads it. **When the oven is out of reach** (a laptop
has no access to its registry), the tree is cut from the **tag's published source archive** instead
(`gh api repos/<product>/tarball/<tag>`, ~39 MB, ~5 s, same cache, the commit the tag named written in the mark) —
so `gh` read access to the product repository is enough to grade (POS-DEMO-TOOLS, 2026-10-20). `FORGE_MONOREPO`
survives only as a bench override, read in that one file. `node bin/release-tree.mjs` says what this machine
has and lacks.

---

## 2. Bringing it up

### ★★★ The everyday bench: the Forge kit, as a client uses it (IB-3, IB-5)

**A developer working on this demo brings it up with the bench the Forge instance template ships**
(`templates/instance/bench/`), copied into `bench/` **unchanged** — `bench-kit.lock` names the Forge commit and
each file's sha256, and `bin/bench-kit.guard.mjs` goes red, saying *"this is a product requirement, not a local
fix"*, the day a file of it is edited. This box is the product's first client: what the kit cannot express here
is written down as a requirement on the kit (the table below), never patched into the copy. Since MZ-7 the kit
is the one of MZ-5 (Forge `066095e15`; IB-9 took IB-8's, `3acffcd0f`; IB-7 took IB-6's, `b072a7433`; IB-5 took IB-4's, `4478fc230`), and the bench holds **the whole topology of
`seed/box.json`**: both tenants, their four stores, the café's own storefront and the counter's totem — reachable
by https from another device when promoted (`NN63`).

```bash
bash bench/up.sh                              # up: forgeco + forgecafe, the curated catalogue, café, totem, two admins
bash bench/promote.sh 192.168.1.20            # promote: https on any address of this machine (or `tailnet`)
bash bench/promote.sh localhost               # …and back
bash bench/down.sh -v                         # down, data and minted secrets dropped — the photo cache KEPT
FORGE_DEMO_BENCH_DATASET=1 bash bench/up.sh   # the massive catalogue too (step 9 + 11 + 12, speaking)
COMPOSE_PROJECT_NAME=b FORGE_BENCH_PORT_BLOCK=71 bash bench/up.sh   # a second bench on this machine
```

**The bench's name (kit of MZ-5).** `bench/bench.env` declares no `COMPOSE_PROJECT_NAME`, so the kit names the
bench `<directory>-<8 hex of this copy's real path>` (a clone in `…/mz7` is `mz7-6b9c0a97`): two copies with the
same directory name are two benches with nothing declared, and the same copy gets the same name on every run. A
second bench on this machine still needs its own **port block**; the name is only worth declaring when you want
to choose it. ★ **A bench born before (project = the directory's name alone) is found, not duplicated:** the
`up` says *«this copy's bench was born as project 'mz7' … kept, and recorded in .forge-bench/project»* and goes
on with the same volumes; `bash bench/down.sh -v` drops the record, and the next bench is born under the new name.
Measured 2026-10-13 on a clean clone in `…/mz7`, block 89: born with the old kit as `mz7`; the kit of MZ-5 over it,
nothing declared → kept `mz7` by its containers, the same `mz7_pgdata` (creation time unchanged) and the past kept
(*«forgecafe ALREADY HAS A PAST»*), no `mz7-6b9c0a97_*` volume; after a `down` without `-v` and with no record
(the state of a bench downed under the old kit) → kept again, by its volumes and its minted secrets; after
`down -v` → the next name is `mz7-6b9c0a97`.

No `.env`, no `.secrets`, no `env-source.sh`: the kit reads **only** `bench/bench.env` (production's `.env` is
never read; a FORGE_* of this shell it does not declare is dropped and named) and mints its own database
password, vault key and credentials into `.forge-bench/` (0600, never printed; one credential FILE per tenant,
`.forge-bench/tenants.json` says whose). Docker, `jq`, `curl` — and Node, for this box's seed hook.

Doors on block `NN` (default 82), all on `127.0.0.1`:

| door | what | promoted (`bench/promote.sh <host or IP>`) |
|---|---|---|
| `NN00` | the shop — forgeco's vitrine at `/`, the café's fork at `/s/<café store id>` (the id is in the summary and in `.forge-bench/hook.env`) | `NN43` https |
| `NN01` | admin, forgeco | `NN41` https |
| `NN21` | admin, forgecafe — the kit's admin runs in **host mode** (one admin, the tenant read from the address) | `NN81` https |
| `NN03` | the counter's totem (declared to the kit: `FORGE_BENCH_DOORS=FORGE_TOTEM_HTTP_PORT:03:82:https`) | `NN63` https (`FORGE_TOTEM_HTTPS_PORT`; `NN03` stays on this machine too) |
| `NN04` · `NN05` | the mailbox (the login codes) · the kernel | — |

Sign in at either admin door as `operator@bench.example.test`; the code is in the mailbox (`bash bench/mail.sh`,
with the same `COMPOSE_PROJECT_NAME`/`FORGE_BENCH_PORT_BLOCK` as the `up`) — or, on a bench declared to send for real,
in YOUR inbox: "Sending mail for real", below.
⚠️ The admin directory keys on `localhost:<port>`: `http://127.0.0.1:NN01` answers "unknown admin host".
⚠️ The doors moved from the `bin/box-up.sh` layout (`NN02` café admin there, `NN21` here; `NN05` the kernel here,
nothing there): a kit bench and a box-up bench on one machine need **different blocks**.
Step 6 (`seed-box`) checks each tenant's admin door at the address **the kit** claimed for it (the hook passes
`--admin-host` from `.forge-bench/tenants.json`, MZ-6), so a kit bench no longer warns «admin host
localhost:NN02 answers (nobody)» about box-up's café door; `bin/box-up.sh` passes nothing and keeps its own rule.

**What is the demo's enters through the kit's seams, and nothing else:** `bench/bench.env` (the declaration — the
one file under `bench/` that is ours: the two tenants, the totem's door, the services held for after the hook,
`FORGE_PUBLIC_ORIGIN=${FORGE_BENCH_ORIGIN}`, the kept photo cache), `bench-demo/compose.yml`
(`FORGE_BENCH_COMPOSE_FILES`: the fronts' server-side media base, nothing else now) and `bench-demo/seed-hook.sh`
(`FORGE_BENCH_SEED_HOOK`: steps 6, 3c/7, 6b, 8, **10** and 14-bis of the birth below for both tenants — and 9,
10b, 11, 12 with the dataset asked). Each file says, line by line, why. What the hook did not do is repeated by the kit at
the very end of `up` ("the seed hook reports: …").

**The photo cache is shared.** `bench/bench.env` names DX-I3's volume (`FORGE_SEED_PHOTOS_VOLUME=forge-seed-photos`,
the same name `.env.example` suggests for a box-up bench) and declares it kept: `bash bench/down.sh -v` says
*«kept, as bench/bench.env declares (FORGE_BENCH_KEEP_VOLUMES): forge-seed-photos»* and drops everything else.
Drop it yourself with `docker volume rm forge-seed-photos`. The caveats of "More than one bench" below hold: two
benches hydrating it at the same moment both pull; a bench that wants its own sets the name in the shell.

Measured on a clean clone of this branch (no `npm ci`, no `.env`), project `ib5`, block 68, 2026-10-10, `ms-s1`,
images already on the daemon (the numbers are also in "What it costs", below):

| gesture | RC | time | what was proved |
|---|---|---|---|
| `bash bench/up.sh` from nothing | 0 | **46,1 s** | forgeco: `/` 200 (`X-Forge-Served-By: storefront`, title "Forge"), `/checkout` 200, `/account/login` 200, an invented path 404; the café: `/s/<id>` 200 (`storefront-coffee`, "Forge Café"); the totem: `:NN03/` 200 ("Forge Café · Balcão"); 14-bis «every door of forgeco answers as it must (4)» and «… of forgecafe … (8)»; admin login on BOTH doors with the code read from the bench's mailbox, `/orders` signed in (`forge_admin_session_forgeco`, `…_forgecafe`, Secure) |
| `bash bench/promote.sh 192.168.1.221` | 0 | **39,8 s** | the doors over https on the LAN IP (`/`, `/checkout`, `/account/login`, the café's `/s/<id>`); login on `https://<ip>:NN41` and `:NN81`; the kernel's `FORGE_PUBLIC_ORIGIN` = the https door; 14-bis 4/4 and 8/8 through https; plain http on the IP refused; `tailscale` executed 0 times |
| `bash bench/promote.sh localhost` | 0 | **33,7 s** | the https door gone (`curl` exit 7); `FORGE_PUBLIC_ORIGIN` back to the loopback shop door; login again |
| `FORGE_DEMO_BENCH_DATASET=1 bash bench/up.sh` (photos cold, into the shared cache) | 0 | **33 min 40 s** (step 9 = 31 min) | the massive catalogue through the kit, for forgeco only (*«forgecafe does not carry the example dataset … not filled, as box-up does»*); step 9 speaking every minute (31 beats); 11 and 12 for BOTH tenants: «settled» (verify-seed) and «the content is what the dataset declares» (verify-content); 14-bis 4/4 and 8/8; a PDP and its photo 200 `image/jpeg` at the shop's door |
| `bash bench/down.sh -v` (with that catalogue) | 0 | **13,4 s** | every container, network and volume of the project gone; *«kept, as bench/bench.env declares (FORGE_BENCH_KEEP_VOLUMES): forge-seed-photos»* (3,6 GB) |

The IB-3 numbers (one tenant, no café, no totem): `up` 29,4 s, promote 28,6 s / 22,6 s — README "What it costs".

⚠️ **`/s/cafe` (the café's HANDLE) answers 404 from `storefront-coffee`; `/s/<café store id>` answers 200.** Not
the kit: a localhost birth of `bin/box-up.sh --tenant forgecafe` answers the same (measured 2026-10-10, block 68,
`/s/<id>` 200 `storefront-coffee`, `/s/cafe` 404 `storefront-coffee`). The edge routes `/s/cafe*` to the fork
(box-up's step 3c rule, the same on both), and the 404 is the fork's own answer (its `requireStore` refusing the
segment); 14-bis, which opens the café by id, grades 8/8 on both. Open the café by its id, as the summary prints it.

#### Sending mail for real (IB-9, kit of IB-8)

The bench's own mailbox (`NN04`) is the default and nothing leaves the machine — whatever `bench/bench.env` or the
shell says about SMTP (a `FORGE_SMTP_*` of the shell is dropped and named). To test the real thing — the
templates, the sender, the delivery — a developer **declares** the mailbox away, in the shell or in their own
copy of `bench/bench.env` (the commented section "where the mail goes" there; never commit it switched on):

```bash
echo '<the provider key>' > bench/smtp.pass        # git-ignored, survives `down -v` — or FORGE_SMTP_PASS=… in the shell
FORGE_BENCH_MAILBOX=none \
  FORGE_SMTP_HOST=smtp.resend.com FORGE_SMTP_USER=resend FORGE_SMTP_FROM=hi@forgecommerce.pro \
  FORGE_ADMIN_SEED_EMAIL=you@your-inbox \
  bash bench/up.sh
```

That is what the demo's production sends with (`env-source.sh`: Resend, port 587 by default). No mailbox starts;
the kernel gets the five `FORGE_SMTP_*` from a generated overlay (`.forge-bench/mail.compose.yml`, by reference —
the password is never written to a file of the bench nor printed); both tenants invite `FORGE_ADMIN_SEED_EMAIL`,
and the summary says *«the code is MAILED to …»*. `up` refuses, by name and before anything starts, an incomplete
set, the password in `bench/bench.env`, and an operator at a reserved test domain (the committed
`operator@bench.example.test` included: the code would bounce and nobody could sign in). An SMTP whose certificate
no public CA signs (a company relay): `FORGE_BENCH_SMTP_CA_FILE=<its CA, relative to this repo>`. Back to the
mailbox: the same `up` without `FORGE_BENCH_MAILBOX`.

Measured on a clean clone of `ib/9-demo-kit-smtp`, project `ib9`, block 88, 2026-10-11, with a stand-in SMTP
**outside the bench** (a mailpit on this machine's LAN address, STARTTLS with a CA of its own, refusing any
password but one — `curl` with a wrong one: exit 67; without the CA: exit 60), declared from the shell, password
in `bench/smtp.pass`: the default `up` **79 s**, both tenants' codes in the bench's mailbox; without the
password *«incomplete — missing: FORGE_SMTP_PASS … Nothing was started»*; with the committed operator *«…is at a
reserved test domain… Nothing was started»*; declared, `up` **29 s**, no `mailpit` container, the hook whole
(14-bis 4/4 and 8/8), and one login code per tenant arrived at the outside SMTP for the declared operator (an
address no tenant invited: 200 and no message); back to the mailbox **30 s**; `down -v` **12 s**.

★ **Declaring the mailbox away on a bench that had one no longer warns about an orphan (kit of MZ-5).** The
`mailpit` container of the previous `up` is removed at step 2 (`--remove-orphans`). Measured 2026-10-13, block 89,
stand-in SMTP on this machine's LAN address: **0** «Found orphan containers» lines on the `up`, `mailpit`
removed at step 2; the same `up` with the kit's previous `bench/up.sh` (the control): **2** (steps 2 and 3).

#### What the kit bench does not cover — `bin/box-up.sh` keeps it

| what this box does | on the kit bench | why / where it stays |
|---|---|---|
| `--tenant` (DX-I5): only the tenants you work on | ❌ both, always | the hook needs the café (its fork and totem are held for after it); a bench of forgeco alone would be `FORGE_BENCH_TENANTS=` in the shell **and** an empty `FORGE_BENCH_AFTER_HOOK` — not offered → `bin/box-up.sh --tenant` |
| the admin claims of an address a bench **older than IB-7** left | ❌ kept in the directory | the kit releases only what it recorded itself (`.forge-bench/admin-claims`, kit of IB-6); a bench promoted under the IB-5 kit and brought back before taking this one keeps its `<ip>:NN41/NN81` claims until `bash bench/down.sh -v` |
| the **admin switcher** between the two brands (`FORGE_ADMIN_SIBLINGS`, box-up 3d) | ❌ | not a kit concern; each admin door is reached by its own address |
| the box's other credentials: bulk reader (4b), `/enter` access keys (5b) | ❌ | the kit mints the platform credential only; the gate is retired (§4) |
| **10** the past (`seed-history`) | ✅ since SH-2, with two limits | forgeco only with the dataset asked (it has no delivery method without it); not completed to today on a later `up` until the next cut — "The past on the kit bench", below |
| **13** edge purge / bucket, **14** warming, **15** `verify-config`, the roteiro | ❌ | the kit never warms (and so needs no loopback door, DX-I2); 15 grades the six faces of a box → `bin/box-up.sh` (`--warm`, `--warm-only`, `--verdict-only`) |
| verdict 12 | ✅ only after 9 | verify-seed is red by construction without the massive catalogue |
| the remote birth, deploy, reset cycle | untouched | `bin/birth-remote.sh`, `bin/deploy.sh`, `bin/box-cycle.sh` |

What it covers since IB-5 and did not under IB-3: the **two tenants** and their two admin doors (kit
`FORGE_BENCH_TENANTS`, host mode), the **café's fork and the totem** (`FORGE_BENCH_DOORS`,
`FORGE_BENCH_AFTER_HOOK`, the ids handed back through `.forge-bench/hook.env`, the café's edge rule generated
from box-up's own template), the **shared photo cache** (`FORGE_BENCH_KEEP_VOLUMES`), and the origin that moves
with a promotion without a re-assignment per service (`FORGE_PUBLIC_ORIGIN=${FORGE_BENCH_ORIGIN}`).

What it covers since IB-7 (kit of IB-6, `b072a7433`) and did not under IB-5: the **totem from another device** —
the door is declared `:https`, so a promoted bench serves the counter on `https://<address>:NN63/` with the
bench's CA (the kit's step 6 proves it there; without the 4th field the summary says `⚠️ LOOPBACK ONLY`) — and
the **way back releases** the admin claims the promotion made (`promote.sh localhost`: *«admin <ip>:NN41
released — this bench no longer serves it»*; the directory keeps only `localhost:NN01`/`NN21`).

Measured on a clean clone of `ib/7-demo-totem-promovido`, project `ib7`, block 69, 2026-10-11, `tailscale` replaced
by a recorder (0 calls), Node at the floor `bin/require-node.sh` reads: `up` **43 s**; `promote.sh 192.168.1.221`
**40 s** — the totem 200 by `https://192.168.1.221:6963/` with `.forge-bench/trust.pem` ("Forge Café · Balcão";
without the CA curl exit 60, plain http on the IP exit 7), the vitrine and the café 200 by https, admin login by
https on `:6981` (forgecafe); `promote.sh localhost` **34 s** — both IP claims released, `:6963` exit 7, the totem
200 on `:6903`; `down.sh -v` **12 s**.

#### The past on the kit bench (SH-2) — born with 180 days, and what waits for the next cut

The hook runs box-up's step 10 on every `up`: `node dist/seed-history.js --tenant <t>` **inside the kernel,
through the kit's compose** (`bash bench/compose.sh run --rm kernel …`, like step 9), for every tenant, after the
curated seed (8) and the massive (9), before the window (11) — inside the buyer-mail silence step 8 opens (the hook
refuses a past on a tenant whose order mail is armed), with **one** delivery method active (`Entrega Padrão`; the
others are re-armed by a trap however the hook ends). It is the **default** because it is cheap: the café's 718
orders took **37 s**, and the whole `up` went from 43 s to **83 s**. `FORGE_DEMO_BENCH_HISTORY=0 bash bench/up.sh`
declines it, and the kit's final report says so.

What a dev sees, measured on a clean clone, project `sh2`, block 87, 2026-10-11: `read.sales_metrics` for
forgecafe **7d: 31 orders, R$ 13.596,70, 7 of 7 days with orders · 30d: 130 orders, R$ 57.489,70, 30 of 30 days**
(90d: 376); the admin home of `:NN21`, signed in, shows "RECEITA 30 dias R$ 57.489,70 · PEDIDOS 130". A second
`up` (**18 s**) keeps that past and stays green. With `FORGE_DEMO_BENCH_DATASET=1` on the same bench (**28 min
49 s**, step 9 = 25 min): forgeco's past (720 orders) in **29 s** after the massive, 10b, then 11 and 12 green for
both tenants and the live proof placed in all four stores; forgeco **7d: 60 orders · 30d: 161, R$ 66.136,40**, the
same on its admin home at `:NN01`.

Two limits, both said by the hook and repeated in the kit's report:

- **forgeco gets its past only with the dataset** (`FORGE_DEMO_BENCH_DATASET=1`). Without it forgeco has **no
  delivery method at all** (its logistics, like its catalogue, are the dataset's), so there is nothing to sell a
  past through: *«10 · forgeco has no delivery method — its logistics come with the massive catalogue»*.
- **On the pinned images a later `up` keeps the past it has and does not complete it to today.** Every `up` makes
  the same plain run, `seed-history --tenant <t>`, and reads what it did in its own JSON report
  (`bin/history-mode.sh`). `seed-history` of the images `forge.lock` pins (v0.3.2) is reset+seed: it SKIPS a tenant
  that already has a past (exit 0, `"skipped":true`, no `mode`), and the hook says *«forgecafe ALREADY HAS A PAST —
  kept, NOT completed to today»*. So a bench's past ends on the day of its first `up`, and its 7-day window empties
  a week later; until the next cut, a fresh past is `bash bench/down.sh -v` and `up` again.
- **From the next cut on, the same `up` completes it.** Since SH-1 (product PR #659) the script has **no flag**: it
  decides by the tenant's state and reports `"mode"` — `full` (a past written), `top-up` (a recorded past completed
  to today), `up-to-date` (nothing to add), `refused` (a past it will not touch; its log says why). The hook says
  each by name (*«its past COMPLETED TO TODAY in 3 s (51 orders added)»*, *«already up to date — nothing added»*,
  *«REFUSED to touch this past»*); none is a red `up`. Nothing changes here but the pin. Measured 2026-10-11 with
  the kernel built from the product at `e0f025738` answering the hook's one-shot on a bench whose café past ended
  ten days ago (`--end 2026-10-01`): 7d **0 → 33 orders, 0/7 → 7/7 days**; 30d **87 → 133, 20/30 → 30/30**; the
  next `up`: *«up to date»*, the numbers unchanged.

**The demo's reset** (`bin/demo-reset.sh`) asks the pinned kernel image which of the two it holds (the mode
`"up-to-date"` is in a state-deciding script's text and not in v0.3.2's) and says it on every run and `--plan`:
today *«the past: FROZEN»* — a restored box serves the gold's past, ending on the day the gold was taken. With an
image that completes by itself the reset says so (*«completes a recorded past to today by itself (seed-history
--tenant <t>, no flag, "mode":"top-up") — this reset does NOT run it yet»*): a restored box has its buyer mail armed
and two delivery methods active, and how a live box is silenced for it is not decided yet.

**The live proof order picks a sku IN STOCK** (`seed/commerce.mjs`, `firstSkuInStock`): the first active sku of the
store's listing with `available > 0` in `availability_by_skus`, not the first active one. Measured on another
machine 2026-10-11: step 11 of the massive bench died twice with `409 insufficient_stock` because the first active
sku had `available: 0`.

### The full birth — `bin/box-up.sh`, both tenants, every verdict

On a bench, in order. Every step is idempotent except the two one-shots, which say so.

```bash
cp .env.example .env                 # the bench's values are already in it
$EDITOR .env                         # ports: FORGE_BENCH_PORT_BLOCK, if 82xx is taken (§ More than one bench)

# the secrets. env-source.sh reads them from a gitignored `.secrets` on a bench;
# implement its `secret()` against a real secret manager anywhere else.
printf 'forge-postgres-password=%s\n' "$(openssl rand -hex 16)"  >> .secrets
printf 'forge-vault-key=%s\n'         "$(openssl rand -base64 32)" >> .secrets

npm ci                                      # the release's tools (forge, forge-lock-provenance), pinned
# EITHER the images of a bake.yml run (adopt its forge.lock — §1) and nothing else to build —
#   the committed lock's images are public on GHCR: no login, no cloud account (§1, "Without GCP"),
# OR, on a bench, the same six images baked here — no Forge checkout involved, but the oven is on the
#   product's Artifact Registry and an anonymous pull is refused (§1, "Without GCP"):
OVEN_IMAGE=<oven stamped with the release> bash bin/bake-local.sh

bash bin/box-up.sh                           # ← THE ONE COMMAND: a virgin box becomes this bench
                                             #   (not warmed: a local bench skips step 14 — `--warm` if you want it)
```

⚠️ **The two forks no longer need `bin/test.sh` to have run first** (v032/P4). Both install `apps/demo-setup` as
`file:../apps/demo-setup`, and webpack resolves that app's imports from ITS `node_modules/`. `bin/bake.sh` links
them itself, from the fork's own npm install (`bin/link-instance-apps.mjs`), between `npm ci` and `npm run
build`; `bin/build-links.guard.mjs` holds the order.

⚠️ **Every `docker build` above has a ceiling and a conscience.** On 2026-09-07 Docker Hub answered **500**
to the HEAD request for the base image these four Dockerfiles pull, while this box was baking: the admin
image did not rebuild, the bake refused to write the lock — correctly — and a human ran `docker pull` and repeated the command. In a pipeline that minute is a red build
with no cause of its own, and the habit it teaches is worse than the outage. `bin/docker-retry.sh` repeats
it, at most three times, with 5 s and 20 s between; it says every repeat out loud with the reason, because a
silent retry hides a sick registry.

**It is not `|| true`.** `bin/registry-transient.mjs` decides, and its rule is structural rather than a
contest between error strings: a failure INSIDE a build step is never repeated (that is how a one-in-three
defect becomes a green), a registry ANSWERING — a tag that does not exist, `unauthorized`, an unknown
manifest — is never repeated, and a failure it does not recognise is not repeated either. Only transport and
registry-side illness (5xx, 429, TLS/timeout/reset/EOF/DNS) buys an attempt, and the fixtures it is tested
against are buildkit output measured on a bench, not remembered.

### ⚠️ The host's Node — checked first, and it will refuse you

Half of the birth runs **on your machine**, not in a container: `seed-box.mjs`, `seed.mjs`,
`verify-seed.mjs` and `dataset-provenance.mjs` are host processes. So the `node` your shell resolves is a real
input of the install, exactly like `.env` is — and every script here that starts one refuses to begin on a
node older than the Forge kernel supports, naming **the version it found, the path it came from and the
floor**, before it reads a file, starts a container or writes a secret.

**This is a refusal and not a warning because the old node WORKED.** On the bench that produced it, two nodes
were installed and the interactive `PATH` resolved to the smaller one; every birth of 2026-09-03 ran under the
floor and finished green. *It ran* is not *it is supported*, and nothing on the box could tell them apart.

```
[node] refusing to start: the node on this PATH is older than the Forge kernel supports.
       found     v22.22.3
       from      /home/you/.local/bin/node
       required  node major >= …  (/path/to/forge.lock: node.minMajor)
```

⚠️ **AND `jq` MISSING IS A REFUSAL ABOUT `jq`, not about your node.** The floor lives inside `forge.lock`,
which is JSON, so a machine without `jq` cannot be graded at all — and the check stops there, before
`box-up.sh` ever reaches its own `jq is required`. It says so under its own tag, and it names the node it
found precisely so you do not go and install a different one:

```
[jq] refusing to start: `jq` is not installed, and this box cannot read its own pin without it.
     missing   jq   <- install THIS; it is the only thing wrong here
     node      v24.18.0  (/home/you/.nvm/versions/node/v24.18.0/bin/node)
               ^ found, and NOT what refused you: the floor was never graded, this stopped first
```

⚠️ **Um agendador — cron ou systemd — não tem `node` nenhum.** `env -i` com um `PATH` mínimo não acha `node`
nem `pnpm`; só o diretório do nvm tem o par compatível. O **ciclo agendado** (`bin/box-cycle.sh`, veja
`docs/operations/reset-cycle.md`) roda exatamente nesse ambiente, e é a primeira coisa que ele confere — antes
de destruir o banco. Dê esse diretório à unidade antes de ela rodar qualquer coisa daqui.

**The number is not this repository's.** It travels in `forge.lock`, the file this box pins the product with,
as `node.minMajor` — the floor already resolved to a whole major, because everything that acts on it is a shell
— next to `node.engines`, the range it was resolved from. `bin/require-node.sh` **reads** it and states nothing
of its own; `bin/bake.sh` **stamps** it, through the release's own derivation (`infra/cicd/node-floor.sh`,
copied out of the oven it bakes from). Raising the floor is a release, not an edit here.

⚠️ **A lock that states no floor is still a valid pin.** The field was added to an artifact that had already
left the product's hands, and the lifecycle is forward-only, so a lock stamped by an older release simply does
not answer the question. This box then says so and refuses nothing on account of it — it has no floor to check
and will not invent one. Re-stamp the pin to get the check back.

`bin/node-floor.guard.mjs` proves all of it by RUNNING the check: the same fake `node` against two locks with
different floors, in both directions; a lock with no floor letting an ancient node through while saying so; a
floor the lock states but a shell cannot grade being refused rather than rounded; and no tracked file here
declaring a floor of its own.

### What `bin/box-up.sh` does, in order

It is one command to TYPE, not one step. Fifteen, and each needs what the one before it produced — this is
the map of how the box is born:

```bash
bash bin/box-up.sh                     # the birth, on localhost — a LOCAL bench skips step 14 (DX-I6, below)
bash bin/box-up.sh --warm              # the birth WITH step 14, on a local bench too
bash bin/box-up.sh --no-warm           # the same birth WITHOUT step 14, anywhere (`--warm-only` warms it later)
bash bin/box-up.sh --warm-only         # step 14 alone, on a box that is already standing
bash bin/box-up.sh --plan [--[no-]warm] # print the roteiro this invocation would run, and do nothing
bash bin/box-up.sh --tenant forgecafe  # only the café (repeatable; or FORGE_BOX_TENANTS) — § Only the tenants you work on
```

★ **Os quatro juntos, em ordem, são o ciclo agendado** — derrubar, nascer, promover, aquecer:
`bash bin/box-cycle.sh --promote <destino>`. A ordem é a decisão (um nascimento **des-promove** o admin; e a
promoção recria todo front, então calor tomado antes dela morre junto com o contêiner). Um script, um
agendamento, e **este repositório não instala agendamento nenhum** — veja `docs/operations/reset-cycle.md`.

★ **The run says which steps it RAN and which it SKIPPED, with the reason** — `BIRTH_STEPS` declares them,
each step's own `say` stamps itself as it happens, and `bin/roteiro.mjs` prints and grades the ledger at the
end. ⛔ **A step that neither ran nor was declared skipped makes the birth exit non-zero**: a summary that
omits a step is how a birth quietly stops doing something and nobody notices. `bin/birth-roteiro.guard.mjs`
proves all of it — including that `--no-warm` drops step 14 and **not** 14-bis, because warmth is a report
and whether every shop can be signed in to is not.

| # | step | why it is where it is |
|---|---|---|
| 1 | `postgres` + `redis` | somewhere to put a schema before migrating one |
| 2 | `migrate` | system schema first; "tenants: none registered yet" is correct here, not an error |
| 3 | **`provision-ref` × tenant** | tenant + its FIRST store + FIRST operator + login driver + the admin-host claim |
| 4 | `admin-platform-token` | the ONE box credential that lets one admin container serve both tenants |
| 5 | kernel + edge + fronts | now that there is a tenant for them to serve |
| 5b | **`admin-access-key.mjs` × tenant** | the **redeemable key each tenant's `/enter` route trades for a session**, so the gate's "abrir o admin" lands **signed in** instead of on a login screen. Here because the key is a kernel command (the port has to be answering) and because a box that regenerates cannot ask a human to mint one after every rebirth. The admin is recreated at the end of the step: it reads the map at BOOT |
| 6 | **`seed-box.mjs` × tenant** | the remaining stores, the settings every screen inherits, and — for a tenant the mounted dataset is **not** about — its apps, its freight and its checkout flag |
| 6b | **`store-host.mjs` × tenant** | the **root store claims this box's address** in the kernel's directory (`tenant.store.update` → `host`), so `read.store.by_host` answers it. Without it the fronts route through their `FORGE_STORE_HOSTS` override and every consumer that asks the PORT — the warmer's address space first — is wrong while the shop looks perfect |
| 7 | **the totem** | last of the six images: it needs the counter store id step 6 resolved |
| 8 | **`seed.mjs` × tenant** | the **curated** data — what a human wrote, and what the assortment publishes, ending with the **cache bust** over every store the port lists |
| 9 | **`seed-demo` × DATASET tenant** | the **massive** catalogue — filled **only** into the tenant the mounted dataset is about (`dataset: true` in `seed/box.json`). The longest step of a bench birth; it prints a beat every 60 s (see "What it costs") |
| 10 | **`seed-history` × tenant** | the **past** — 180 days of it, written **inside the mail silence** |
| 10b | **wait for the dispatcher** | the silence only holds while the queue is behind it |
| 11 | **`seed.mjs --phase window` × tenant** | the shop **window**: promotions, blocks, the **admin home's widget order**, the **re-arm**, and the **cache bust** last — over every store the port lists, not just the sports shop |
| 12 | **`verify-seed.mjs` + `verify-content.mjs` × tenant** | the **verdict over the DATA** — the box graded on what it *holds* (and, since v031/G, on the CONTENT of `seed/dataset/`: the seven checks that left the product); a tenant that did not settle makes `box-up` exit non-zero |
| 13 | **`online-only.mjs`** | the edge and the bucket: **what only exists online**, run **after** the rebirth — see below for why "after" is the whole decision |
| 14 | **`warm-box.mjs` × tenant** | every store the **port** says has a public page (`storefront_enabled`), warmed and **measured** — and **reported**: warmth does **not** make `box-up` exit non-zero (see below). A store this repository **declares** and the box does not hold still does |
| 15 | **`verify-config.mjs`** | the **verdict over the CONFIGURATION** — the box graded on what it *is*. This is the one a rebirth eats |

(Not in the table because they are not steps of the birth: **3b/3c/3d** wire the host → store map, the coffee
fork's edge rule and the admin's brand switcher, each from an id or a file that only exists by then. **3c
writes two things from the one id it resolves**: the edge rule (into `caddy/extra-local/`, never `caddy/extra/`
— see below) AND `FORGE_COFFEE_STORE_ID` in `.env`, which is what tells the café's own vitrine **which shop it
is** — the store its clean addresses serve and whose institutional pages it renders. The id cannot be typed
into either, for the same reason, and `bin/coffee-store-id.guard.mjs` grades all four legs of it.)

### ★★ 13–15 are the reset's own tail: reborn → purge → warm → grade

What a reset has to guarantee: at the end of it **everything is up again** — including whatever only lives
online (a CDN, say) and dies with the reset.

**Warming is part of DONE, not a courtesy**, and the argument is commercial: this box gets evaluated on
performance too, and failing a performance test costs the sale. A box
handed over cold makes the **first visitor** pay for every cache this box could have filled by itself in the
minutes nobody was watching — and here that visitor may be whoever is evaluating it. Step 14 drives
`POST /api/warm`, which the **vitrine itself publishes** (guarded by `FORGE_REVALIDATE_SECRET`, the secret the
admin already uses to invalidate). One call warms three containers, because the run fetches
`$FORGE_PUBLIC_ORIGIN/…` and caddy routes each URL to whichever front owns it — the café's fork included.

### ★★ Step 14 REPORTS; it stopped grading — and that was the point

**This step is allowed to be a report and nothing more.** Three measurements, all from real births of this box:

1. **Red by construction** — ★ **and this one was repaired in pk21**, see below. The plan is not made of
   pages: ~420 pages plus ~20 400 **image derivatives** discovered in each HTML's `srcset` —
   `planned=20822`, `warmed=4964`, `15865 urls were never visited`. What cut it was the **vitrine's** own
   *default* (`DEFAULT_MAX_DURATION_MS = 15 * 60_000`, in the product — **removed in pk35/p1**). ⚠️ Not the
   same number as this box's `--deadline-ms`, which is only how long it waits for an answer. **Every** run
   ended this way.
2. **And it invented red.** `failed=198` and `failed=189` on two births — and the same brands and collections
   answered **200** on the idle box, with this same step reporting **`failed=0`**. Those are the load the
   warmer imposes on a box that is still settling: it is the last step of the birth and it races the tail of
   the seed.
3. **And the `p95` it publishes is not the visitor's.** `735 ms` for the coffee shop against **19–29 ms**
   measured with `curl` at the same instant.

★ **A step that is always red is a step people learn to skip** — and then it is worth nothing on the day it is
right. So warmth left the exit conjunction of `bin/box-up.sh`. ⛔ **Nothing was deleted, silenced or
`|| true`d**: the step still runs, and it now says **more** than it used to — every URL that **did not answer**
by name (with the status or timeout it gave), and every URL that was **never visited**, which is a different
fact and a different repair. The old report said `198 of 419 pages did not answer` and named **none** of them,
so nobody reading a birth could check whether the pages were broken or the warmer had overloaded a settling
box. They were the second.

### ⛔ …and the DERIVED ceiling is what cut the birth of 13/09 (pk35)

The section below is **history**, and it is kept because one image still runs it. On 2026-09-13 the derived
number came out **`4 034 947 ms`** and cut the `outlet` at **879/1 224** images, with `failed=0` and
`busy=0` — a box that was **working**, filling its derivative cache at ~330 images/min. A ceiling that grows
with the plan is still a ceiling **carrying a number of SIZE**, which this house forbade on 2026-09-11:
*limit by PROGRESS; the clock is a net, never a judge.*

`pk35/p1` moved the judge into the **product** — a window of **non-progress**
(`apps/storefront/src/lib/warm/limit.ts`), with `max_duration_ms` demoted to an **optional** safety net and a
new `report.stoppedBecause` (`finished` · `no-progress` · `safety-net`) saying which limit fired. ⇒ **Step 14
stopped sending a ceiling.**

⚠️ **With one MEASURED exception, and it is not a hedge.** This box pins its fronts by digest: the storefront
`forge.lock` pins today compiles `max_duration_ms")??9e5` into its warm route and carries the string
`stoppedBecause` **nowhere** (measured on the bench, 2026-09-13). An image that cannot say how it stopped is
an image that **cannot bound itself by progress** — it is on a clock either way, and a derived clock beats its
own 900 000 ms. So the derivation survives **exactly there**, and the report says so out loud. ⛔ The
discriminator is the **field**, never `skipped`: the same plan and the same cut, on a run that publishes
`no-progress`, gets **no ceiling at all**.

⚠️ **And where it survives, it survives as a NET.** The judge-sized version of that number is exactly what
cut the outlet: `4 034 947 ms`, against a final plan of `planned=22047` which, at the 180–200 ms/url that run
really cost, needed **4 043 880–4 493 200 ms** — short by 0.2–11%. It could not have been otherwise: the
observed plan is a **floor** (a run cut inside the pages pass never sees the images those pages would have
declared), and a number sized to a floor is a number that **decides**. So the surviving ceiling clears the
measured work by an order of magnitude (`NET_HEADROOM`) and is **named** a net — a multiple of a measurement,
never a number of size: a plan ten times bigger gets a net ten times bigger with no edit.

★ And `stoppedBecause` has **four** readings, not three: **absent** is *"this run cannot say"* — never
`finished`. It is the same rule the `busy` column already obeys.

### ★★★ The run's ceiling DERIVES FROM THE PLAN (pk21 — see above: superseded except on a pre-p1 image)

**The ceiling DERIVES FROM THE PLAN.** Measurement 1 above was not a fact about the box, it was a fact about a
**constant**: 20 800 planned URLs against 900 000 ms. ⚠️ And the note that this box "cannot raise" that
ceiling was simply **false** — `/api/warm?max_duration_ms=` overrode the vitrine's default
(`apps/storefront/src/app/api/warm/route.ts`, its `parse` block); the product had always exposed it. What was
missing was a number to send, and the only honest one is derived:

```
ceiling = (urls the run PLANNED + the urls its verify pass revisits) × (ms per url it MEASURED)
```

Both factors come from a run of **this** box: the plan it enumerated from the port, and its wall clock over
the URLs it warmed. So a catalogue twice the size gets a ceiling twice as large with **no edit anywhere** —
which a bigger constant could never do, and that is why none was chosen.

**The plan cannot be known before the run**: the pages come from the port's enumeration and the images come
from the **bytes** those pages serve (each `srcset`). So the **first** run is the *observation* — it runs
under the product's default, which is a first probe rather than a promise — and the **second** runs under the
ceiling derived from what the first one measured. On a box whose plan already fits, the first run is not cut
and **there is no second**. It derives **once** and reports; it does not chase.

📌 **What this does NOT repair, said plainly:** the **false** red of measurement 2. The only effect is
incidental and is not claimed as a fix — the derived re-run is a second visit made later, and the report
printed is the **last** run's, so a URL that failed only because of the birth's tail gets another chance to
answer. A URL that is really broken fails twice.

⛔ **One half of step 14 still fails the birth: a store `seed/box.json` DECLARES and the box does not hold**
(`bin/warm-box.mjs` exits **3**). That is not warmth — it is "the birth did not build it". Step 14 is **not**
the only step that sees it: since `b72eca4` step 14-bis (`bin/prove-doors.mjs`) walks the stores `seed/box.json`
declares against the ones the port lists, and a declared store the box does not hold is a ✗ there too (exit 1,
"declared in seed/box.json and NOT in this box"). The two are stated in both files because neither runs the
other. Step 12 still does **not** see it: it grades the stores the **port reports** (it compares handles only to
catch a wrong credential, so one missing store of two passes it).
`bin/reset-complete.guard.mjs` executes the real exit block and holds both halves in place.

⚠️ **Which stores have a page is the PORT's answer, and a skip is ANNOUNCED.** The same read that lists the
stores (`read.internal.stores`) publishes `storefront_enabled`, derived from each store's `status`, and
`bin/servable.mjs` is the one place that reads it — steps 14 and 14-bis both import it. A store the port says
has **no public page** is skipped **by name, with that reason**; a store simply missing from a report reads
exactly like a store that failed. ★ **`seed/box.json` declares no `servable` flag** (pk21): it used
to mark `balcao` `servable: false` by hand, which was a **second truth** about a store the same answer
already described, with nothing to keep the two in agreement — which is exactly why both steps had had to
learn the counter **by name**.

★★★ **The counter is OFF THE STREET, and that is a decision this box makes through the port** (pk22).
`seed/box.json` declares `status: "private"` on `balcao` — its front is the **totem**, so the reference
vitrine has no business serving it — and `bin/seed-box.mjs` writes it with `tenant.store.create` /
`tenant.store.update` at step 6. Everything else follows with **no list anywhere**: the kernel derives
`storefront_enabled: false` from that word, step 14 does not warm the counter's pages and step 14-bis
demands its `/s/<balcao>` **404**. ⚠️ **`private` is not «off»**: `/s/<balcao>/checkout`,
`/s/<balcao>/account` and `/s/<balcao>/account/login` are the **checkout** deployable and keep answering —
step 14-bis opens all three, by name — the port answers for the store exactly as before, and the totem keeps
selling. Put the counter back on the street with `"status": "active"` in that file; removing the key does
**not** leave it undecided (an undeclared status is «no opinion» and the column keeps `active`).
⛔ **The counter declares no Public URL**, and the measurement is in `_public_url_why` in `seed/box.json`:
`public_url` **is** the `host` column, which the kernel also turns into the order link in transactional
messages — declaring the totem's address there would put an «Acompanhar o pedido» button on every counter
receipt pointing at a route the totem does not serve.

⚠️ **The run SAYS which URLs it warmed, and on this box that is not the shopper's.** One rule decides a
store's addresses and the **port** answers it: does the origin's own host resolve to this store? Yes → clean
URLs (`/tenis`); no → path-scoped (`/s/<id>/tenis`). **Measured 04/09:
`read.store.by_host` answers 404 for every hostname this bench uses** (`localhost`, `localhost:8200`,
`127.0.0.1:8200`, the tailnet name) — the kernel's `store_directory` is empty here because this box resolves
hosts through the **`FORGE_STORE_HOSTS` override**, which `packages/storefront-kit/src/resolve-store.ts`
checks first by design and which the warmer's `storeForOrigin`
(`apps/storefront/src/lib/warm/targets.ts`) cannot see. So every store is warmed **path-scoped**, and the
pages a visitor reaches at the root of this origin are a different set of route-cache entries that the run
did not fill. Step 14 states this in the words of the read that decided it; it is **not** made red, because
the seam is the product's and nobody operating this box can close it. The day a store claims the origin in
the directory, the line turns into the other one by itself.

⚠️ **`warm.threshold_ms` is `null` and that is deliberate.** A latency ceiling nobody measured is an invented
promise, so the run asserts that the pages **warmed** and says out loud that it asserts nothing about **how
fast**. Put a measured number in `seed/box.json` → `warm.threshold_ms` and every birth from then on grades it.

⚠️ **Step 13 runs AFTER the rebirth, and the obvious order is the wrong one.** A CDN purged *before* the
teardown spends the whole birth (tens of minutes — "What it costs") refilling itself from the origin being destroyed, and comes out
of the reset holding exactly what the purge was for. Step 14 is what refills it, with the new box's answers.
On this bench both facilities are **no-ops that say so**: caddy caches nothing, and the media is a docker
volume `bin/box-down.sh` destroys by name. **Online a bucket is not a volume** — the rebirth writes ~18 500
objects under fresh keys and last week's stay, paid for and pointed at by nothing.

### ★★★ Step 15, and why the answer is a verdict rather than a list

The obvious way to "turn back on everything that only exists online" is a checklist. **The checklist is the
disease**: it ages in silence, somebody adjusts the live box and forgets to add the item, and the next reset
erases it with nothing saying so. In a list the forgotten item is invisible; in a verdict it is **the answer
that is missing**.

So `bin/verify-config.mjs` derives every check from one rule — **this box publishes itself at ONE address, and
every face it declares must be published there** — and compares each face with what the box **answers**:

| what it grades | derived from |
|---|---|
| the address the box publishes itself at | `FORGE_PUBLIC_ORIGIN`, probed with a `Host:` header through the edge |
| the shop, at every hostname it claims | every key of `FORGE_STORE_HOSTS` |
| one admin door per tenant, on that hostname, **claimed in the directory** | `seed/box.json` × `FORGE_ADMIN_SIBLINGS` × `read.admin.by_host` |
| the link the gate sends an operator to, **one per tenant** | `FORGE_GATE_ADMIN_URLS` × the directory |
| the purge secret | `FORGE_REVALIDATE_SECRET` |
| **any address ON THIS BOX that a promotion would not move** | the `put_env` calls parsed out of `box-up.sh`'s own promotion block |
| what only exists online | `seed/box.json` → `online_only` |

⛔ **The measured defect it exists for.** A promoted box torn down and reborn comes back **half promoted**: the
database dies so the directory holds only `seed/box.json`'s `localhost` doors; step 3d rewrites the sibling
list back to `localhost`; step 3b rewrites the host map and **keeps** `$FORGE_TAILNET_HOST`, so the shop still
answers on the network. The shop opens, the login refuses `unknown_admin_host`, and `box-up` used to exit 0
with one warning line under four hundred. Step 15 names the tenant and the hostname, and the run exits 1.

⚠️ **The host probe is `node:http`, never `fetch`** — undici **silently drops** a `host` header. Measured
against the live bench: `fetch(origin, {headers:{host:'nope.invalid'}})` answered **200** where `node:http`
answered **404**. A fetch-based probe would have graded every hostname as resolving, on every box, for ever.

### ★★★ The warming on a bench — what step 14 does here, and the door that lets it (dx-i2)

**What it does on a local bench, measured 2026-10-10** (bench `dxi2`, ports 85xx, a fresh birth, then
`bash bin/box-up.sh --warm-only`): it fetches every page the port enumerates, then every image derivative
those pages declare in their `srcset`, then every page a second time to measure it warm — through the edge,
so the café's fork is warmed by the fork. The whole run took **5 min 05 s**:

| tenant | store | pages | images | verify | p95 (verify) |
|---|---|---|---|---|---|
| `forgeco` | `forge` (root of the origin) | 419/419 | 19 699/19 699 | 419/419 | 126 ms |
| `forgeco` | `outlet` (`/s/<id>`) | 419/419 | 1 063/1 063 | 419/419 | 57 ms |
| `forgecafe` | `cafe` (`/s/<id>`, the fork) | 15/15 | 0 (see below) | 15/15 | 44 ms |

`planned=21600 warmed=21600 failed=0` and `planned=15 warmed=15 failed=0`, `VERDICT: warm` twice. ⚠️ The
warming of a DEPLOYED box, whose derivative cache fills from a bucket, has not been measured; the number this
repository used to quote for it had no dated run behind it (see "What it costs" below). On a bench it is minutes. The café plans no image
because its photos are reached through `/v1/media/<key>`, which the warmer has no door for — the run names
them as "our OWN addresses the warmer has no door for"; that is the product's seam, not this one.

⛔ **Until dx-i2 it did NOTHING here, and said "not fully warm".** `bin/warm-box.mjs` only *starts* the run
(`POST /api/warm`, from the host); the **vitrine fetches every url from inside its own container**, at
`FORGE_PUBLIC_ORIGIN` (`apps/storefront/src/app/api/warm/route.ts`, `resolveOrigin`: the caller's
`?origin=`, else `FORGE_PUBLIC_ORIGIN`, else the request's host). On a bench that is `http://localhost:8200`,
and inside the container `localhost` is the container: `ECONNREFUSED` on every url. Every local birth printed
`planned=838 warmed=0 failed=1676` (`fetch failed`, `p95 0ms`) and exited 0 — measured again on this bench,
2026-10-10, before the repair.

**The repair is a door, not another address.** `storefront-loopback` (compose.yml) is a caddy that joins the
vitrine's network namespace, listens on the origin's port and forwards to the edge (`caddy:80`) with the Host
untouched — so the bench gets what a deployed box has for free: its public address reaches its own edge from
anywhere. ⚠️ Pointing the warmer at `?origin=http://caddy` instead was measured and refused: the café's 15
pages warm, but the images the pages declare at the public origin (`FORGE_PUBLIC_ORIGIN`, port 8500 on that bench) become a **foreign host** and none
of them is warmed (`foreignHosts` named the public origin, 0 images planned).

**Nothing to configure.** `env-source.sh` derives the `bench-loopback` profile and `FORGE_LOOPBACK_DOOR_PORT`
from a loopback `http://` `FORGE_PUBLIC_ORIGIN` (`localhost`, `*.localhost`, `127.*`, `[::1]`; not `https`,
not the vitrine's own port 3000). A deployment's `https://` name derives nothing and the service is never
created; `bin/box-up.sh` names the door in every `dc up` that (re)creates the vitrine, and `--warm-only`
starts it first, so a bench born before it existed is warmed through it too. `bin/loopback-door.guard.mjs`.

**And "nothing warmed" has its own verdict now.** A run that planned urls and reached **none** of them exits
**4** (not 1), prints `VERDICT (a REPORT …): <tenant> was NOT WARMED AT ALL`, names the address the vitrine
tried and what it got back (`30× fetch failed`), and names a loopback origin as the most likely cause. The
birth's closing block prints `… WAS NOT WARMED AT ALL` instead of `did not come out fully warm`. Still a
report — the birth does not fail on warmth — but it can no longer be read as "ready".

### ★★ A local bench is born WITHOUT warming (DX-I6)

Warming is for a box that **serves people**: it spares the first visitor a cold cache. On a developer's bench
the first visitor is the developer, who would pay the warming (5 min 05 s for 21 615 urls — "What it costs")
to save themselves the same wait later. So `bash bin/box-up.sh` decides by **where the box is**:

| the box | `FORGE_PUBLIC_ORIGIN` | step 14 with no flag |
|---|---|---|
| a local bench | loopback `http://` (`localhost`, `127.*`, `*.localhost`, `[::1]`) | **skipped, by name** |
| a promoted bench (`--promote tailnet\|<hostname>`) | the address the promotion wrote | warmed, as before |
| a remote box | its `https://` name | warmed, as before |

"Loopback" is **one rule**: `_forge_loopback_door_port` in `env-source.sh`, the same that opens the vitrine's
loopback door (dx-i2) — `box-up` lifts it from there instead of keeping a copy. The plan and the closing
roteiro say the same sentence: *step 14 skipped: a local bench, not warmed by default — `--warm` or
`--warm-only` if you need it*. Not warmed by default is **not** a defect: no `COLD`, no `UNWARMED`, exit 0;
14-bis still opens every door. `--warm` forces step 14 on a local bench; `--no-warm` still skips it anywhere;
both together are refused. `--warm-only` is unchanged. `bin/box-cycle.sh` (it passes `--no-warm`, then
`--warm-only`), `bin/birth-remote.sh` and `bin/deploy.sh` (they never run `box-up`'s birth) do not change.
**⏱ Measured 2026-10-10, bench `dxi6` (block 86), café only, virgin database: born in 3 min 24 s without
step 14, every verdict green; `--warm-only` then warmed the café's 15 pages in 4 s.** `bin/bench-no-warm.guard.mjs`.

### ⏱ What it costs — the measured numbers, in ONE table

<!-- costs:begin — bin/cost-dates.guard.mjs: every row carries a date and a machine. Add a row; do not edit a number in place. -->
| what | measured | when | where (machine) | source |
|---|---|---|---|---|
| birth, clean clone, photos pulled cold | **28,6 min** (step 9 = 24,3 min) | 2026-10-10 | bench, `ms-s1` (32 CPU, 124 GiB, Docker 29.6.1) | RESULTADOS-dx-i1 |
| birth | **32 min 46 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i2 |
| two births in parallel (B on the shared photo cache) | **27 min 27 s** · **23 min 19 s** | 2026-10-10 | bench ×2, `ms-s1` | RESULTADOS-dx-i3 |
| birth, photos pulled cold | **33 min 05 s** (step 9 = 23 min 15 s) | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i4 |
| birth, `--tenant forgecafe` only, virgin database (steps 6b and 9 skipped by name) | **3 min 31 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i5 |
| the same café-only bench, then `--tenant forgecafe --tenant forgeco` (forgeco built, step 9 = 25 min) | **32 min 28 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i5 |
| `--tenant forgecafe` again on a bench that holds both (forgeco kept, untouched) | **1 min 28 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i5 |
| birth, LOCAL bench, `--tenant forgecafe`, virgin database — step 14 skipped by default (also 6b, 9) | **3 min 24 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i6 |
| warming, `--warm-only --tenant forgecafe` after that birth (15 urls) | **4 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i6 |
| step 9 again on a box that already holds the catalogue | **3 min 21 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx0 |
| the 18 582 dataset photos (3,4 GiB), cold | **5–7 min** (inside step 9) | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx0 |
| **kit bench** `bash bench/up.sh`, clean clone, from nothing — forgeco, curated catalogue, hook through 14-bis (IB-3) | **29,4 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-3 |
| kit bench promoted, `bash bench/promote.sh <LAN IP>` · back, `bash bench/promote.sh localhost` | **28,6 s** · **22,6 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-3 |
| kit bench, `FORGE_DEMO_BENCH_DATASET=1`, photos pulled cold into the bench's own cache — step 9 alone | **29 min** (rc 0) | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-3 |
| kit bench, `FORGE_DEMO_BENCH_DATASET=1` again on that bench (9 converges, 11, 12 settled, 14-bis) | **3 min 51 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-3 |
| kit bench `bash bench/down.sh -v` (with the catalogue and its 3,6 GB photo cache) | **13 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-3 |
| **kit bench (IB-5)** `bash bench/up.sh`, clean clone, from nothing — BOTH tenants, curated catalogue, café's fork, totem, hook through 14-bis | **46,1 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-5 |
| kit bench (IB-5) promoted, `bash bench/promote.sh <LAN IP>` · back, `bash bench/promote.sh localhost` | **39,8 s** · **33,7 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-5 |
| kit bench (IB-5), `FORGE_DEMO_BENCH_DATASET=1`, photos cold into the shared cache (step 9 = 31 min; 11, 12 for both tenants) | **33 min 40 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-5 |
| kit bench (IB-5) `bash bench/down.sh -v` (with the catalogue; the photo cache kept) | **13,4 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-ib-5 |
| warming, `--warm-only` (21 615 urls) | **5 min 05 s** | 2026-10-10 | bench, `ms-s1` | RESULTADOS-dx-i2 |
| warming, reset cycle gesture 4 (after `--promote tailnet`) | **2 409 s** (~40 min) | 2026-09-15 | bench | docs/operations/reset-cycle.md |
| birth, deployed box | **80–97 min** (seed 51–66 min) | 2026-10-09 | box, 2 vCPU (BV2-4) | stress card (v04) |
| reset by restore (`bin/snapshot.sh`) | **92 s** | 2026-10-09 | box, 2 vCPU (BV2-4) | stress card (v04) |
| warming, deployed box | **not measured** | — | — | the "~1h10" this repo quoted for it until 2026-10-10 had no dated run behind it |
<!-- costs:end -->

**This table is the one place a cost lives.** Everything else in this repository — the runbook, the reset
cycle, `bin/box-up.sh`'s help, the comments — points HERE instead of carrying a copy, because the copies are
what aged: until 2026-10-10 nine places said a birth was "19 min 17 s" (one bench run of 2026-09-04,
against 23–35 min measured on 2026-10-10) and warming was "~1h10" (never a dated measurement). A new measurement is a
new ROW with its date and machine; `bin/cost-dates.guard.mjs` refuses a row without them, and refuses the two
retired numbers anywhere in the docs or the scripts.

⚠️ **A bench is not a box.** The bench rows are one 32-core machine; a deployed box (2 vCPU) takes roughly three
times as long for the same birth. Quote the row that matches the machine you are talking about.

★ **Step 9 is most of a bench birth, and it speaks now (dx-i4).** It used to be ~21 silent minutes (the
kernel's output went through `| tail -6`, which holds every line until the end). It now prints a beat every
`FORGE_SEED_HEARTBEAT_S` (60 s) — elapsed time, the running app action's phase and count as the kernel writes
them into `forge_control.extension_invocation`, and the kernel's newest line — and still ends on the
kernel's last six lines:

```
   ⏱ 1:00 · forgeco · no app action running — between actions (photo pull, media, projection drain, storefront), which report no count
      kernel: [seed-demo] dataset "demo": pulled 3000/18582
   ⏱ 7:01 · forgeco · populate — products 1043/2790
      kernel: [seed-demo] media: 18601 object(s) uploaded to /data/media, all read back OK
   ⏱ 20:04 · forgeco · no app action running — between actions (photo pull, media, projection drain, storefront), which report no count
      kernel: [seed-demo] media: 18601 object(s) uploaded (0 already there), 11 library asset(s) registered; …
```

Where those 23 minutes went, read off the beats of 2026-10-10 (bench `ms-s1`, photos cold): the photo pull
~5,5 min (the kernel counts it: `pulled N/18582`), `populate` ~13 min (the database counts it: `products
N/2790`), the media pass and the projection drain ~4,5 min, the storefront curation the last seconds. ⚠️ The
drain has no count of its own — the kernel does not report one (`flushDemoProjection` in the product) — so
that stretch shows the elapsed time and the kernel's last line only; it is working, and Postgres is busy.

### ⏱ How the birth got to minutes — the rate-limit history (2026-09-03)

`bash bin/box-up.sh` once took **74 minutes** on this bench, for a reason that had nothing to do with Docker
or Postgres. ⚠️ An earlier version of this paragraph said "~12 minutes", and that number was never a birth:
it was the arithmetic of the two measurements below, extrapolated from a run that **died** in the window
phase. Of the 2026-09-04 bench birth, **113 s** was waiting on rate limits — and **102 s of that was 52
calls** through the `ext_public` face, which is the review form.

The difference was not Docker and not Postgres. `bin/seed.mjs` paces itself below
the kernel's rate limits rather than discovering them with 429s, and until this slice it did so with **one**
knob over **every** call. The kernel has three ceilings, not one, and they are 200× apart:

| face | what goes through it | ceiling | seed's pace |
|---|---|---|---|
| credential | `/v1/commands/*`, `/v1/read/internal/*` — everything the catalogue is made of | 6000/60 s (`FORGE_RATE_LIMIT_PER_CREDENTIAL`) | 85/s |
| anonymous | the public reads and the cart/checkout/payment faces | 400/60 s, per store+IP | 6/s |
| ext_public | an app's anonymous create face — the PDP review form | 30/60 s, per IP | 0,5/s |

Two births of the same box, both measured on the night of 2026-09-03:

| pace | result |
|---|---|
| 85/s (the old default) | **~11 min**, then dead: `HTTP 429` on the first anonymous review post |
| 0,5/s (the only global pace that fitted that face) | **~74 min**, and it completed |

The seed writes **52** open reviews through the tight face — `52 × 2 s = 104 s`. Every other call in the run
(~1840 of them, by the arithmetic of the two clocks above) waited two seconds each for a ceiling that never
applied to it. Measured on a recording stub of the door, the first 240 calls of a `forgeco` curated run are
**240 credential, 0 anonymous, 0 ext_public** — and 188 of them are the media pair
(`media.request_upload` + `asset.create`), a face with 100/s available spending 0,5.

So the pace is **per face** now (`seed/pacer.mjs`), and every run ends by saying where its minutes went —
the SHAPE of that line, with `<n>` where the run puts its own count (nothing here is a recorded run):

```
[seed] pace — <n> call(s) through 3 face(s) in <n>s, <n>s of it pacing:
    credential  <n> call(s) at 85/s — <n>s waiting on its own bucket
    anonymous   <n> call(s) at 6/s — <n>s waiting on its own bucket
    ext_public  <n> call(s) at 0.5/s — <n>s waiting on its own bucket
```

⚠️ **If a birth is slow, read that line before blaming the box.** And if a 429 kills one, the refusal now
**echoes the kernel's own words**: since `pk7/p1` a 429 carries `error.details.{limit_bucket, limit,
window_seconds, limit_env}`, and `limit_env` is an explicit `null` when that ceiling has no variable at all.
The seed prints what arrives; against an older kernel — **the one this box's `forge.lock` still pins** — it
says out loud that it is falling back to this repo's table instead of quoting the kernel. The seed's own
three knobs are in `.env.example`, all optional, all defaulting to the ceiling they were measured against.

⛔ **Do not export `FORGE_SEED_RATE_PER_SECOND=0.5`.** It was the way past the 429 on the night this was
measured, and it is now the one value that restores the 74 minutes while curing nothing: that knob paces the
*credential* face, which was never the face that refused. The seed says so out loud if it finds it set.

### 2b. Two things that used to be typed by hand, and died at every rebirth

Both were real arrangements on the bench that the next `bash bin/box-up.sh` erased, and neither loss was
loud — which is why they are here rather than in somebody's notes.

**The admin's brand switcher.** `FORGE_ADMIN_SIBLINGS` is the dropdown that carries an operator from one
brand's admin to the other's. It is env, so it was hand-typed and rebirths wiped it — and an unset value
yields an **empty list**, which renders the admin shell *exactly* as it did before the feature existed. It is
now **derived at birth** (step 3d) from `seed/box.json`: one entry per tenant, `settings.tenant_name` for the
name and `admin_host` for the door. Add a third tenant there and it arrives in the dropdown with no second
edit. ⚠️ Switching brands means **logging in again** — each admin is its own host and the session cookie is
host-only. That is the guard that stops an operator acting on one tenant while believing they are on the
other, not a missing feature.

**This box on a tailnet.** The bench is born on `localhost`, deliberately: a birth that depended on somebody's
private network would stop proving the product. When it has to be reachable from a phone or another machine,
that is a **promotion**, and it is one command:

```bash
# in .env — never in a tracked file; both are addresses of your own network
FORGE_TAILNET_HOST=<this machine's MagicDNS name>
FORGE_TAILNET_IP=<its tailnet address>      # optional: the safety net for a device with MagicDNS off

bash bin/box-up.sh --promote tailnet        # and `--promote localhost` puts it back
```

★★ **pk29/D1 — and the BIRTH now says when that command is still owed.** On 2026-09-09 a birth finished
green and `https://<tailnet>:8443/login` answered `?error=unknown_host`: the box had claimed `localhost:8201`
and `localhost:8202` and `tailscale serve` was already in front of it. The decision is unchanged — the box is
born on `localhost` and the promotion is **not** forced — but the run no longer leaves `unknown_host` to
explain it. When `tailscale serve` really publishes a door on a name the box's own host → store map does not
claim, the summary ends with a report naming those doors and the one command that fixes them. It is derived
from **both** sides and never from `FORGE_TAILNET_HOST` merely being set, which is in `.env` here whether or
not anything is serving; `bin/promotion-gap.guard.mjs` proves it is loud in that case and mute in every other.

★ **pk24/§B5 — and the tailnet is one DESTINATION of that step, not its definition.** Online there is no
tailnet and the box needs the same thing, so the address is an argument: `--promote <hostname>` points this
box at any address it really answers at, `--promote localhost` undoes it (reading the names to release off
the box's own host → store map, so a box promoted by a pipeline can be demoted by one), and `--tailnet` /
`--localhost` remain as aliases. `--promote` with no destination **refuses and names the destinations** —
it never falls through to a default. ⚠️ Only a tailnet publishes a table this box can read, so for any other
destination the doors are the box's own ports, and the run says so rather than implying it read something.

It rebuilds the host → store map, re-points `FORGE_PUBLIC_ORIGIN` (**not cosmetic** — the kernel mints every
product-image URL from it, so a box reached over the tailnet with `localhost` here serves a catalogue of
images a phone cannot fetch, and nothing logs an error) and `FORGE_GATE_ADMIN_URLS`, re-derives the sibling
list against the new hostname, claims each tenant's admin door **through the port** (`admin-host.js`, the same
two platform commands `provision-ref` drives — never a second write path), and recreates the services that
read all of it at boot. Idempotent and reversible; it touches no store, product or order.

★★★ **pk30/§2 — and the way BACK no longer blames the doors for something else.** Measured on this box on
09/09: `--promote localhost` exited **non-zero on its first pass** saying `the promotion is INCOMPLETE: 0 of 0
admin door(s) claimed. See the REFUSED line(s) above.` — and `0 of 0` could not have been the cause. On the way
back those two counters are **structurally zero** (the claim loop is inside the `out` branch: the way back
claims nothing, it **releases**), so that sentence was a fixed string printed over a failure in a completely
different check — the **shop's address** in the kernel's directory — pointing the operator at REFUSED lines
that were never printed. The verdict is now derived from the **destination** (`bin/promotion-verdict.mjs`): the
way out owes a claim per tenant per spelling and claiming fewer **stays red**; the way back owes **none**, so a
door count never appears there; the shop's address is graded on **both**, because both directions move it; and
facts that do not describe a promotion at all exit **2**, which no caller may publish as green. A way back that
fails on its first try is what an operator reaches for **in a hurry, at the worst moment**.

⛔ **It does not CONFIGURE `tailscale`.** Getting the machine onto the network is your gesture; this only
wires the box to the fact that it is.

⚠️ **The port it claims is the one `tailscale serve` publishes, not the one this box listens on.** They are
different numbers whenever `serve` is doing the publishing — it terminates TLS on ports of its own — so the
promotion reads `tailscale serve status --json` and derives every address from it. Assuming the internal port
was the published one is what made the admin unreachable from anywhere but the laptop, and it failed
**silently in both directions**: over `http://<tailnet>:8201` the admin's session cookie is `Secure`, a
browser stores no `Secure` cookie over plain http outside `localhost`, so the login "works" and the next
click bounces back to `/login`; over `https://<tailnet>:8443` — the address `serve` really answers on — the
admin directory held no claim, so the login refused with `unknown_admin_host`.

⛔ **And since pk24/d4 it REFUSES rather than falling back to the direct ports.** That fallback was the whole
trap written down — `http://<tailnet>:8201` is exactly the address whose login "works" and then bounces — and
now that the doors are published on `127.0.0.1` (`FORGE_BENCH_BIND`, see "The bench's addresses") it is not
even reachable: the port refuses to connect. So `--tailnet` with nothing published stops before its first
`.env` write, names the host it could not promote to, and says what to do (publish with `tailscale serve`, or
set `FORGE_BENCH_BIND=` empty on purpose and read what that costs). A **partial** publication — `serve`
fronting the shop and both admins but not the counter — is not a refusal: those doors are real. The one that
is not gets its own `UNREACHABLE` line and the run exits non-zero, like every other half-promotion here.

⚠️ **It refuses on a box that was never born, and it announces only the doors it really claimed.** `--tailnet`
is a promotion, not a step of the birth, so it is easy to run first — and it used to print the whole green
summary anyway: both admins listed *by tenant name read from `seed/box.json`*, `edge → 200`, exit 0, with
`0 claim(s) set` buried among the green lines. Measured on the birth of 03/09, five minutes after the box was
torn down. The same evening, with the box up, the claim loop reached one tenant of two — and the door block,
re-reading the same file, printed both. So the count is now stated against what it expected
(`admin directory · 2 of 4 claim(s) set`), **zero of N is a refusal** that names `bash bin/box-up.sh` and
writes *nothing* to `.env` (the refusal is atomic on purpose: birth rewrites `FORGE_STORE_HOSTS` and never
`FORGE_PUBLIC_ORIGIN`, so a half-promoted box would be born minting image URLs on an origin no page is opened
at), the door block prints only the doors **the admin directory accepted**, and a promotion that claimed some
and not others lists the rest under `⚠️ INCOMPLETE` and exits non-zero.

### Step 10 has two halves, the second in a `finally` — and it must run inside the silence

`seed-history` refuses to run when a tenant has **more than one active delivery method** — it will not pick
one at random. That refusal is right, and it is the exact fork where step 9 once chose *silently* by
`order by id limit 1`: in `forgecafe` the oldest id was the totem wave's pickup counter, so the seeder picked
PICKUP, wrote a delivery address, never set a pickup location, and the kernel refused every order. **Same
data, same junction, two opposite behaviours — one guessed and was wrong for an afternoon, one stops and
names the ambiguity.**

⛔ **And it runs BETWEEN 8 and 11, which is a mailbox and not a preference.** `seed/commerce.mjs`
silences the buyer's order mail in the curated phase and re-arms it in the window, and its own comment
names this script: *the decision to send is taken at EMIT, so silencing late is silencing nothing.* This
box speaks real SMTP and `customers.json` holds one real address. A past seeded after the re-arm mails a
person. The step therefore **refuses to start** unless every buyer `order.*` channel is off — measured
at both ends: it passes on a silent box and refuses on a box with one type armed, naming the store and
the type. (The read parameter is `store`, not `store_id`; the kernel ignores the wrong one silently and
answers with tenant defaults, which a bogus-id comparison is what exposes.)

⚠️ **And silence→seed→re-arm has a scale limit, which this step found.** Dispatch is asynchronous. On the
first birth that ran the past, step 11 re-armed while the dispatcher was still draining ~1,466 orders, and
the tail went out through the door that had just opened — 88 messages attempted. They failed only because
every dataset address is `@example.com` and the provider answered `550 Invalid "to" field`. **The fix is
the wait, not the luck of an undeliverable domain.** Step 10b blocks until the queue is quiet for 30s
(derived: the dispatcher's longest observed gap is 2.1s and `attempts = 1`, so there is no retry backoff to
outlast) and **dies rather than continues** — a mute box is one command from fixed; a mailed person is not.

So the box does not satisfy the seeder by shrinking: two delivery options is something the demo *wants* to
show. The refusal is about the **moment** the script runs, not the box's final state, so step 11 changes the
moment — **silence** the extra method, **seed** the past, **re-arm** it — the same pattern the curated seed
already uses for notification channels. The re-arm is on an `EXIT INT TERM` trap rather than the happy path,
because a box left with one delivery method by a step that died halfway is a defect nobody would ever trace
back to a seed. It was proven on the path that matters: a run where `seed-history` **failed** mid-way still
ended with the tenant's methods exactly as it found them.

⚠️ **`seed-history` is reset+seed, and its skip is a green.** If the tenant already holds one order older
than half the window (90 of the 180 days), it prints `SKIPPING`, writes nothing, and **exits 0** with
`"skipped": true`. A step that trusted the exit code would report a past this box does not have. Step 10
therefore reads the **summary**, not the status — the same discipline the credential check above applies, one
layer down. There is no `--force`; the only remedy the history offers is to wipe the tenant and run it again.

⚠️ **8 → 9 → 10 is one direction, not a cycle** — it only reads as circular if 8 and 10 are taken for one
step. The window seeds the dataset's promotions and resolves each target through the **public** read (the
only one that answers *"is this on sale in this store?"*, and a promotion on something nobody can buy never
fires), so its targets are **massive** products and it must follow 9. Step 9 publishes an assortment naming
**curated** handles, so it must follow 8. They are three moments because the massive is another **process** —
the one-shot inside the container — not a line in the curated script.

Until the sports catalogue retired from the curated seed, that script created the 2,790 itself moments before
the window ran. **The crutch was hiding the dependency; removing it did not create one.**

⚠️ **The cache bust is the LAST line of each phase, and it says so because it was not.** It used to be step 7
of `seed/vitrine.mjs` — one shop's seeder — so it busted the **sports store and no other** (the outlet, the
café, the counter and the chrome were composed and never invalidated), and it ran **mid-phase**, with
`seedLogistics`, `seedAudience` and `seedCommerce` still to write after it. It lives in `seed/purge.mjs` now,
driven from `bin/seed.mjs` as the last statement of both phases over **every store the port lists**, and
`bin/purge.guard.mjs` holds that word *last*. A cache bust belongs where nothing follows it: it invalidates
shops that are finished, never one with a step still to come.

⚠️ **Step 8 must precede step 9, and that order is forced rather than chosen.** The boundary is
CURATED × MASSIVE: `bin/seed.mjs` owns what a human wrote (the six coffees, the counter's menu, the outlet's
assortment) while the dataset owns the generated volume **and the assortment** — and an assortment *publishes* a
handle it did not define. Run the one-shot first and the publish step has nothing to point at:

```
populate refused (unknown_product): store "cafe" declares product "forge-alvorada" in its assortment,
and no such product exists — neither in this dataset nor in this tenant.
```

Both run **per tenant, each with its own token**. The shoe tenant happens to survive without the curated
step — its assortment selects by category rather than by handle — but the outlet's products are curated by
handle, so skipping it there leaves that store quietly different from what the demo expects.

⚠️ **Step 8 raises the action ceiling, and only on its own invocation.** The kernel caps app code at
`DEFAULT_ACTION_TIMEOUT_MS` = 5 minutes. That cap is a **liveness guard for whoever calls** — it exists so an
operator who fires an action is not left with a spinner forever. A bulk import one-shot is not an interactive
action: nobody is watching a screen, and the process exists in order to finish. So `bin/box-up.sh` passes
`FORGE_EXTENSION_ACTION_TIMEOUT_MS` on that `docker compose run` alone — the value of
`FORGE_SEED_ACTION_TIMEOUT_MS` from `deploy/box.env` (30 min), and nothing when it is unset — and **the standing
kernel keeps the 5-minute default**. Since v0.3.1 that ceiling measures SILENCE, not duration: it re-arms every
time the seed reports progress (forge PR #613), so it no longer has to guess how long a catalogue takes.

The number is derived: a run that hit the cap had written 1,287 of 2,790 products in 300s, so the full
catalogue needs ~650s. Thirty minutes is nearly 3x that, with head-room for the first run's media hydration.

⚠️ **If it is exceeded anyway, a plain re-run does not help.** The timeout does not *cancel* the action — the
caller stops waiting, the writer keeps writing — and the entrypoint then closes its pool underneath that
writer. What comes out is a **half-written catalogue** and an error naming the pool rather than the ceiling.
What changes the outcome is the ceiling, not the repetition.

⚠️ **This box is SIX images, not four.** Four are pinned by digest in `forge.lock` — kernel, storefront,
checkout, admin. **Two are built here** and carry this repository's own front code:
`forge-demo-storefront-coffee:local` (the coffee shop's forked vitrine) and `forge-demo-totem:local` (the
counter). A box that starts only the four pinned ones comes up **green and missing exactly the two screens
this demo exists to show**, which is why `bin/box-up.sh` names them.

**Steps 3, 6, 8, 10 and 11 each run once per tenant, and that is the shape rather than a workaround.**
`provision-ref` and `seed-demo` both read `referenceOptionsFromEnv()` — one tenant, one store, from the
environment — and a credential belongs to one tenant, which the write face enforces with a `403`. Widening
either entrypoint to take N tenants would move a boundary the kernel exists to hold into a script.

### ⛔ Step 9 is the one that does **not** run per tenant, and the difference cost this bench a whole shop

A box mounts **one** example dataset, and a dataset is a **brand's** — this one is the footwear catalogue.
`dist/seed-demo.js` fills the tenant it is *pointed at*, from whatever is mounted. Step 9 used to loop over
every tenant, so on the bench of **02/09** the coffee tenant held **2 811 products** (its own 21 plus the
dataset's 2 790), **44 490 SKUs**, 351 brands nobody sells, a category tree of `botas/sandalias/sapatos/tenis`
and the eleven footwear custom fields in the form of every café. The footwear products were *unpublished* in
both coffee stores, so the vitrine was spotless — the dirt was in the tenant's **data** and on the merchant's
**screens**, which is why no check caught it.

**The kernel was innocent, and establishing that decided where the repair went.** The same handles carry
**different** product ids in the two schemas (`adidas-golf-braided-stretch-belt` is `prod_01M1FRFC9D…` in
`forgeco` at 00:32:03 and `prod_01M1FS95MQ…` in `forgecafe` at 00:46:08): two independent, correctly-scoped
writes, not one crossing a boundary. The entrypoint filled exactly the tenant the loop named. **The loop was
the defect**, so the fix is here and not in the monorepo.

So `seed/box.json` now declares **`dataset`** per tenant, and step 9 reads that. ⚠️ **Skipping it is not
free:** `seed-demo.js` fuses two jobs — fill the store from the dataset, *and* provision the tenant (apps,
freight, checkout flags). Only the first is the dataset's, so a `dataset: false` tenant declares `apps` and
`delivery` in `seed/box.json` and **step 6** applies them. A `dataset: true` tenant must **not** declare them:
`populate` is idempotent by its own app ledger and cannot see a method a script wrote, so two owners means a
second *"Entrega Padrão"* — and **step 10 refuses a tenant with two active delivery methods**.
`bin/seed-box.mjs` refuses that arrangement before writing anything.

**The mirror had the same shape and a different author.** `bin/seed.mjs` declared the nine coffee words
(`torra`, `fazenda`, `produtor`, `sca`, …) on whatever tenant it was pointed at, so every shoe in the footwear
shop offered a roast. The registry names each author in its `source` column — `merchant` for those nine,
`app:demo-data` for the dataset's eleven — and that is what proved both halves belong to this repository. The
coffee vocabulary now lives in `seed/catalog.json`, behind the same gate the six coffees are.

`bin/tenant-isolation.guard.mjs` grades all of it by **effect**: the tenants the real shell derivation selects,
the commands that leave the door, and the lines `verify-seed` prints when it is shown the 02/09 bench.

**No token is ever printed.** Steps 3 and 4 each emit a secret exactly once; the script captures them straight
into `.secrets` through a temp file it shreds, and reports only `filed`.

**It converges.** Re-running is the supported way to repair a half-built box: migrate is a no-op,
`provision-ref` returns the same store id, the box seeder creates nothing, `seed-demo` is idempotent.

### ⚠️ A container path may never reach a host process

`bin/box-up.sh` runs some steps **inside** the kernel (`docker compose run`) and some **on this machine**
(`node bin/seed.mjs`). It sources `.env` for both, so a host process inherits every variable — including the
ones whose values are only true inside a container:

| variable | true for | false for |
|---|---|---|
| `FORGE_SEED_DATASET_DIR=/app/seed-dataset` | the kernel | anything on this machine |
| `FORGE_SEED_PHOTOS_DIR=/data/seed-photos` | the kernel | anything on this machine (it is a **named volume** — there is no honest host path at all) |

**The rule: a variable whose value is a CONTAINER path is never handed to a host process.** The
`..._DIR` / `..._HOST_DIR` pair exists for exactly this — but the two names are far too similar to trust
anyone's attention with. This cost two failed births in one evening: first
`FORGE_SEED_DATASET_DIR=/app/seed-dataset does not exist`, then
`ENOENT: /data/seed-photos/…/cover.jpg` — each naming a path that genuinely exists, three metres away, inside
a container.

**So it is enforced rather than remembered.** Host steps go through `host_node`, which replaces each known
container path with its host counterpart and then **refuses to launch** if any `FORGE_*` variable still holds
a value under `/app` or `/data`, naming every offender. The replacement list covers what we know; the refusal
covers what we do not — a variable of that shape added next month is caught on its first run.

**And the host counterpart it hands over is ABSOLUTE.** A relative `FORGE_SEED_DATASET_HOST_DIR` (the
`./seed/dataset` of `.env.example`) is resolved against this repository — the same way compose reads it for
the mount — before a host process sees it; the variable itself is left as written. Before DX-I1 the relative
value reached `bin/seed.mjs` as is, and a clean clone died at step 11 on its first birth with
`ENOENT …/seed/photos/seed/dataset/assets/banners/banner-grande-jordan.jpg`.
`bin/dataset-relative-path.guard.mjs` holds it.

### ★★ A RED birth keeps its own witness — `postmortem/`

⛔ **The defect this exists for, measured on the birth of 2026-09-05 04:01.** The curated seed died on
`catalog.collection.pin → HTTP 502` after ~300 good calls. A 502 is the EDGE saying *the upstream did not
answer me*; the only witness to why is the kernel container. The failure told the operator to run
`bash bin/box-up.sh --tailnet` — and the promotion's last act recreates seven services, the kernel among
them. `docker inspect`, after the fact: **the kernel that served the seed was created 04:01:44 and its
replacement 04:02:06.** Twenty-two seconds. And `bin/box-down.sh` removes the containers outright.

⇒ So a run that is about to lose a container copies its log to the HOST first:

```
postmortem/2026-09-05T04-01-44Z__8-the-curated-data/
  MANIFEST.md            reason, instant, and per container: id, CREATED AT, state, log size
  kernel.log             docker logs --timestamps, stdout AND stderr
  kernel.inspect.json
  caddy.log  admin.log  …
```

Two call sites, and `bin/evidence-order.guard.mjs` grades both: **`die()`** (every red exit of a birth) and
the promotion, **immediately before** the recreate. By hand, and this is what to run the moment a birth goes
red for any other reason:

```bash
node bin/capture-evidence.mjs --reason seed-red
```

⚠️ **It can never change the verdict of the run that called it** — a birth that already failed is not
improved by a second failure, and a promotion that worked must not go red over an unnecessary post-mortem.
⚠️ **And pointed at a box that is not there it ACCUSES rather than writing an empty folder.** Measured:
`docker ps -a --filter label=com.docker.compose.project=<none such>` exits **0** with an empty list, so the
obvious implementation creates a tidy directory of nothing and reports success. A post-mortem folder full of
0-byte files is worse than no folder — somebody reads it and concludes the kernel was silent.
`postmortem/` is gitignored: container logs carry tokens, hostnames and buyer data.

### Tearing it down to be born again

```bash
bash bin/box-down.sh          # state dies, the photo cache lives
bash bin/box-down.sh --all    # everything but identity, cache and the edge's log included (re-pulls 3.6 GB)
```

⚠️ **Do not use `docker compose down -v` for this.** One flag takes everything, and it does not distinguish
the two kinds of thing this box holds:

| | what it is | in a birth proof |
|---|---|---|
| `pgdata`, `redisdata`, `media` | **state** — what the box DERIVED | **destroy it**, or nothing is being born |
| `storefront_cache`, `storefront_coffee_cache`, `totem_cache` | **state** — the three fronts' data caches (Forge v0.3.3, VC-1): cached port reads, under a 2048 MiB ceiling each | **destroy it** — derived from the database; a restore or a birth starts them empty |
| `seed_photos` | **cache** — 3.6 GB FETCHED from a bucket, re-fetchable | **keep it**; destroying proves nothing and costs the pull again (5–7 min on a bench, 2026-10-10 — "What it costs") |
| `caddy_logs` | **record** — the edge's access log (Forge v0.3.3, VC-2), rolled by Caddy at 100 MiB × 5 | **keep it** across a rebirth (the days before it are what it is read for); `--all` drops it |
| `caddy_data`, `caddy_config` | **identity** — the edge's certificates and ACME account | **kept even by `--all`** (the script's header says why); removed by hand — see the next section |

The claim a birth proof makes is *"the box is born from nothing"* — not *"the network is re-read from
nothing"*. `bin/box-down.sh` makes the cheap, correct thing the default and puts the expensive one behind a
flag, because a habit beats a paragraph: this distinction was explained, written down, and then violated by
hand one minute later.

### ★★ Only the tenants you work on (DX-I5)

`bin/box-up.sh` builds every tenant `seed/box.json` declares. The café is cheap; **`forgeco`'s step 9 is not**
— the massive footwear catalogue, 23–32 min measured (RESULTADOS-dx0) — and somebody working on the café's
fork or on the totem used to pay it, or edit a versioned file to avoid it. Now it is a declaration:

```bash
bash bin/box-up.sh --tenant forgecafe                     # this run only; repeatable: --tenant a --tenant b
echo 'FORGE_BOX_TENANTS=forgecafe' >> .env                # this bench, every run (birth, --warm-only, --verdict-only)
bash bin/box-up.sh --plan --tenant forgecafe              # see what it will build and skip, in milliseconds
```

The command line wins over `.env`; neither = every tenant, exactly as before. **⏱ Measured 2026-10-10, bench
`dxi5` (block 89), café only, from a virgin database: 3 min 31 s**, every verdict green — the row in
"⏱ What it costs" beside the full births. Since DX-I6 a local bench also skips step 14 by default: **3 min 24 s**
(bench `dxi6`), and `--warm-only` warms the café afterwards in 4 s.

**What each step does with a tenant you did not ask for** — said in the run, never silently:
- **Every per-tenant step** (3, 5b, 6, 8, 10, 10b, 11, 12, 14, 14-bis) runs for the asked tenants only.
- **9** (the massive catalogue) is **SKIPPED, by name**, when no asked tenant carries the dataset.
- **6b** (the root store claims the public origin) is **SKIPPED** when `forgeco` is not asked: the root of the
  shop (`/`) is `forgeco`'s store, so on a café-only bench **`/` answers 404 by design**. The café is at
  `http://localhost:<block>00/s/<its store id>` (the bench block prints the full address — measured 2026-10-10, `/s/cafe` by handle answers 404 from the fork), its admin at `<block>02`, the totem at `<block>03`.
- **3c** (the café fork's edge rule) is skipped without the café; **7** (the totem) without the counter's tenant.
- **3d** writes the brand switcher and the gate links for the tenants **on** the bench only — no entry into an
  admin nobody provisioned.
- **15** (`verify-config`) grades the tenants on the bench and prints `· <tenant> — not on this bench` for the
  others; the root's 404 is noted as by design. Secrets keep their names: the café's token is
  `forge-operator-token-forgecafe` on a café-only bench too.

**Refusals.** A name `seed/box.json` does not declare (`--tenant forgecaf`) stops the run before anything is
read or started, naming the tenants that do exist. `--tenant` with `--promote` is refused (the promotion moves
every tenant's address at once).

**Adding a tenant later, and the other way round.** Asking for more on the same bench converges: steps that
already ran for the café are idempotent, and the new tenant is built. A bench that already holds a tenant you
now leave out is **never emptied of it**: after `migrate`, `box-up` asks the directory which not-asked tenants
an earlier birth left standing, says so (`forgeco · NOT ASKED — standing on this box from an earlier birth`),
builds nothing of it, deletes nothing of it, **keeps** its `.env` entries (switcher, gate link, `/enter` store,
root map, totem), and step 15 still grades that kept configuration. Steps 12/14/14-bis do not re-grade it.
Measured 2026-10-10 on the same `dxi5` bench (rows in "⏱ What it costs"): born café-only, then asked
`--tenant forgecafe --tenant forgeco` — `forgeco` was provisioned, its catalogue filled, the root claimed, both
tenants settled, exit 0. The café's step 10 said `THE PAST WAS SKIPPED` (its 180 days were already there: the
history is reset+seed by nature and refuses to add a second past — that is the step's own rule, not a defect of
the selection). Then `--tenant forgecafe` again: `forgeco · NOT ASKED — standing on this box from an earlier
birth`, its root, admin and switcher entry untouched, exit 0.

`bin/box-tenants.mjs` is the resolver; `bin/box-tenants.guard.mjs` holds the refusals, the narrowed loops, the
named skips, the secret names and the verdict that neither accuses the absent tenant nor hides the asked one.

### ★★ More than one bench on this machine (DX-I3)

A bench is a **checkout + a compose project + a port block**, and a second bench needs its own of all three.
Measured 2026-10-10 (RESULTADOS-dx0, N8): two checkouts that never named their project are **one** compose
project, `forge-preseed`, and the second `box-up` recreates the first bench's containers on its volumes.
`bin/box-up.sh` and `bin/box-down.sh` now **refuse** that, naming the checkout that owns the name (compose
stamps it on every container as `com.docker.compose.project.working_dir`); `bin/bench-parallel.guard.mjs`
holds the refusal and the port derivation. The first bench needs none of this, and nothing about it changes.

**Seven commands, one file edit** (the `cat >> .env`). From any directory:

```bash
git clone <this repository> forge-demo-2 && cd forge-demo-2      # 1 · ONE CHECKOUT PER BENCH (see ⚠️ below)
cp .env.example .env                                             # 2
cat >> .env <<'ENV'                                              # 3 · the three lines that make it a second bench
COMPOSE_PROJECT_NAME=forge-bench2
FORGE_BENCH_PORT_BLOCK=83
FORGE_SEED_PHOTOS_VOLUME=forge-seed-photos
ENV
printf 'forge-postgres-password=%s\n' "$(openssl rand -hex 16)"  >> .secrets   # 4
printf 'forge-vault-key=%s\n'         "$(openssl rand -base64 32)" >> .secrets   # 5
npm ci                                                           # 6
bash bin/box-up.sh                                               # 7 — the shop is at http://localhost:<block>00
```

- **`COMPOSE_PROJECT_NAME`** — the bench's name; every container and volume carries it. Unset it is
  `forge-preseed`, the name of every bench born before this section existed, so none of them moved. One per
  checkout. The scripts read it from `.env` (`box-up` used to read only the shell before step 0, and
  `bin/snapshot.sh` never read `.env` at all).
- **`FORGE_BENCH_PORT_BLOCK=NN`** — every door at `NNxx`: `NN00` shop · `NN01` admin T1 · `NN02` admin T2 ·
  `NN03` totem · `NN04` mail · `NN43` https, and `FORGE_PUBLIC_ORIGIN=http://localhost:NN00`. `box-up`
  **writes** those seven lines into `.env` before the first container — so compose, `box-down`, `snapshot` and
  a hand-typed `docker compose` all read the same doors — and prints what it wrote. A line **off** the block's
  shape (a shop door typed by hand that is not `NN00`, the origin a promotion wrote) is an override and is kept, by name.
  Undeclared, nothing is written. Check the block is free first: `ss -ltn | grep ':NN'`.
  ★ The admin doors move with it **inside the kernel too**: `seed/box.json` declares them as `localhost:8201` /
  `localhost:8202`, and the admin resolves its tenant from host:port — measured on this section's first 86xx
  birth, step 3 claimed `localhost:8201` while the edge served the admin on 8601 (a login there answers
  `unknown_admin_host`) and the switcher linked the default bench. Every read of `admin_host` in `box-up` (step
  3's claim, the switcher, the gate links, the summary, the promotion's port) and step 6's check move an
  admin door of the shape `82NN` to `<block>NN`.
- **`FORGE_SEED_PHOTOS_VOLUME`** — one photo cache for every bench that names it (`compose.yml` gives the
  volume that name instead of `<project>_seed_photos`). The first bench to reach step 9 pulls the 3.6 GB; the
  next finds every file on disk. Opt-in, for two reasons: the cache is keyed by file path, not by dataset
  version (benches on different datasets must not share one — name it per version if they might), and **two
  benches hydrating it at the same time both pull** — each sees the file missing; the bytes are the same, but
  `@forge/seed-dataset` rewrites a file in place (`writeFileSync`), so one bench can read a photo the other is
  rewriting. Let the first bench pass step 9 before the next one reaches it.

⚠️ **One checkout per bench, never two benches in one directory.** A birth writes `.env`, `.secrets` and
`caddy/extra-local/` in the checkout it runs from; a second birth in the same directory rewrites the first's.
A `git clone` of this repository or a `git worktree add` both work.

⚠️ **The refusal sees containers, not volumes.** A bench torn down with `box-down` has no containers left,
so another checkout may then take its name — onto volumes `box-down` already emptied of state.

**Leaving nothing behind.** `box-down --all` is everything *except* the edge's identity, on purpose (its
header says why: certificates are issued, not fetched). For a bench you are deleting:

```bash
bash bin/box-down.sh --all       # state + the photo cache — a SHARED cache only once no other bench mounts it
                                 # (docker refuses to remove a volume in use, and box-down prints the refusal)
docker volume rm forge-bench2_caddy_data forge-bench2_caddy_config     # identity: <COMPOSE_PROJECT_NAME>_caddy_*
cd .. && rm -rf forge-demo-2     # the checkout, its .env and .secrets with it
docker volume ls --filter name=forge-bench2      # nothing
```

### The seed dataset — tracked here since v031/G

★ **Since 2026-10-07 the dataset lives in THIS repository, at `seed/dataset/`** — a byte-for-byte copy of the
product's `instances/demo/dataset` at `release/v0.3.0@706701262` (sha256 equal file by file), because the
product stops carrying it in v0.3.1. `compose.yml`, `deploy/box.env` and `.env.example` all default to
`./seed/dataset`; `bin/dataset-provenance.mjs` (step 0c) compares the mount against `forge.lock` **and** against
the tracked pointer; `bin/bake.sh` records the stamp from here. The 3.6 GB of photographs are still
hydrated from the pointer's `baseUrl` (the product's bucket until the copy to the demo's R2 is made). The
history below — why it used to be pointed at — is kept as it was argued.

Step 7 fills the stores from a dataset that lived in the **monorepo** (`instances/demo/dataset`). This box
pointed at it by path:

| variable | what it is |
|---|---|
| `FORGE_SEED_DATASET_HOST_DIR` | where the dataset is on this machine — what compose mounts |
| `FORGE_SEED_DATASET_DIR` | where the kernel reads it (`/app/seed-dataset`). **Unset → `seed-demo` answers "nothing to seed"**, which is the correct state for a box that wants no example data |
| `FORGE_SEED_PHOTOS_DIR` | where the photographs are hydrated to (`/data/seed-photos`, a named volume) |

**It is pointed at rather than copied** because it is 40 MB of JSON naming 3.6 GB of photographs — a
generator's output, and copying it here would put it where a human edits.

⚠️ **The dataset mount is READ-ONLY and the photos go somewhere else, and that pairing is the point.** The
seed WRITES as it hydrates, and what it writes is the photo tree. Mounting the dataset read-write would land
gigabytes inside a git worktree somebody else is working in. `FORGE_SEED_PHOTOS_DIR` exists for exactly this
("a VM whose container layer cannot hold the gigabytes points it at a big-disk mount"), and it is what lets
the dataset stay read-only. The volume is named, so a re-seed skips what is already on disk.

**The photographs are pulled at runtime** from the bucket the dataset's pointer names — measured reachable
from the host and from inside the kernel container. ⚠️ Note that the pointer carries **two versions**, the
catalog's and the photos', **and they use different URL shapes** (`<base>/dataset/<catalog version>/<rel>`
against `<base>/<photos version>/<rel>`). Probing one with the other's shape answers 404 and looks exactly
like an empty bucket.

If a pull cannot complete, the seed **refuses**: *"Refusing to seed a partial dataset"*, naming what is
missing. It does not fill a catalogue with broken images.

#### ★ The dataset's names, refs and SKU codes are a Brazilian shop's

The catalogue was converted from an English marketplace feed, and its names used to be the feed's: titles up
to 107 characters and SKU codes up to 113, built from the whole handle (`ADIDAS_GOLF_BRAIDED_STRETCH_BELT-MARINHO`).
They now follow the same pattern as the platform's reference dataset:

| field | pattern | example |
|---|---|---|
| `title` | product type in Portuguese + brand + model (+ up to two attributes), **at most 40 characters** | `Cinto Trançado adidas Golf` |
| `skus[].ref` | **one per product**, shared by every SKU: three capitals of the type + four digits, unique in the dataset | `CIN0001` |
| `skus[].code` | ref + colour (three capitals, always first) + the other axes; a single-SKU product is coded by its ref alone | `CIN0001-MAR`, `BCK0501-39`, `BON0002` |

Every text that quoted an old title (image `alt`, `meta_title`, `meta_description`, descriptions, promotion
labels) quotes the new one. **The handle, the EAN and every photo key did not move**: the handle is every
public URL of the shop and the folder of the published photo tree. The rewrite was done at curation time with
the platform's store-name tool (`--keep-handles`), run from a throwaway export; no tool lives in this
repository, only the data.

★ **No two products share a title.** Five identical cards for one searched name cannot be told
apart. The tool tells a family apart by age range, sub-model words and, last, gender; colour is a
SKU, never a title. Where that still left products alike, the shop chose the names itself:
`seed/dataset-names.approved.json → titles` (121 products), kept verbatim by the tool (`--keep-title`).

★ **The duplicate listings are gone.** The source feed carried some products two or three times under handles
that differ by a numeric suffix; `seed/dataset-names.approved.json → remove` names the 49 this shop dropped,
together with their photo-manifest entries (the release's own check refuses a manifest entry the catalogue
does not sell). The catalogue is **2 741 products**, and since the manifest is what the photo version hashes,
that version moved with it (same photographs, fewer folders) and the photo tree is published once more.

`seed/dataset-names.test.mjs` holds the rule: titles ≤ 40 and unique, the approved titles as approved, one
well-formed ref per product, codes built on it and unique, the dropped listings out of the catalogue and the
manifest, and a pinned fingerprint of handles, photo keys and EANs, so moving any of them is a red, not a side
effect.

⚠️ **`seed/outlet.json` moves with the dataset.** Its products ARE dataset products, with the same handles,
SKU codes and EANs. The outlet is born first, and the massive seed converges a SKU only when its code
matches, so an outlet left on the old codes would be born with the old names and never repaired. The same
test holds the outlet's titles, codes, refs and EANs to the dataset's. The café and the counter
(`seed/catalog.json`, `seed/totem.json`) are this box's own coffee catalogue, outside the dataset: their names
are already short Portuguese ones and their SKUs carry no code (the kernel generates one), so the shoe shop's
type + brand + model pattern does not apply to them.

⚠️ **A box that already exists does not pick the new names up on a re-seed.** The seed finds a product by
handle and a SKU by code; a product that is already there keeps its title, and a SKU whose code changed is
skipped, and a dropped listing is never deleted from a box that already sells it. Only a clean birth shows
the names, refs and codes above, without the duplicates.

#### ⛔ …and the box refuses to seed from a dataset that is not the one its images were built with

**The birth of 2026-09-03.** `FORGE_SEED_DATASET_HOST_DIR` pointed at a worktree **166 commits behind** the
tree the four images were baked from. The box came up **green**; the admin's stock panel was born empty with
the feature that fills it *inside the image*; and the whole demo — 2 790 products, its categories, its brands
— came from yesterday's checkout. Nothing anywhere said so.

**Every other input of this box is pinned.** Four images by digest, and `bin/images-from-lock.sh` refuses even
a tag. The dataset is the one that is not — deliberately: there is one `infra/Dockerfile`, so baking one
instance's catalogue into the kernel image would put it in *every customer's* kernel, which is the defect the
platform's own `instance-content.guard.test.ts` forbids in both directions. (Measured before choosing: the
directory is **40 MB** — the 3.6 GB of photographs are not in it. Size was never the obstacle; the boundary
is.)

**So it is recorded and compared, in two halves:**

| where | what |
|---|---|
| `bin/bake.sh` | copies the dataset's own content stamp (`forge-seed-dataset.json`, written by `pnpm pack:dataset`) into `forge.lock` → `dataset` as it bakes the images |
| `bin/box-up.sh` step **0c** | compares that record against the pointer of the directory this box mounts, **before a single container starts**, and refuses **naming both stamps** |

⚠️ **The block below is the TRANSCRIPT of the refusal that bought this check, on the night it was written —
not this box's numbers.** Both stamps are that night's pair and neither has been current since; `pk18/p1`
alone moved the catalogue. It is kept verbatim because what it shows is the *shape* of the refusal (two
stamps, both named), and because the same pair is the fixture `bin/dataset-provenance.test.mjs` reproduces the
night with. **For what this box carries today, read `forge.lock` → `dataset`, or ask: `node
bin/dataset-provenance.mjs`.** A number restated in prose ages in silence — the same reason the node floor is
pointed at here rather than spelled out.

```
     the IMAGES   v0.3.0-pre.cb2154ef7 · pk6/integra@cb2154ef7
                  were built with  demo · catalog 81bd9fb7658719db · photos 9aa8af0d782b82ec
     the DATASET  …/wt-v03/t-forno/instances/demo/dataset
                  declares         demo · catalog c51b5e4b49324fa9 · photos 9aa8af0d782b82ec
```

**And the stamp is graded against its own directory first.** A comparison is worth exactly what the stamp is
worth, and nothing upstream keeps the pointer in step with the bytes (`instances/demo/README.md` states the
order of the day — *write → `check:dataset` → `pack:dataset` → mount* — and no test enforces it). So an edit
without a re-pack is refused as **stale**, naming what the pointer declares against what the directory holds.
`catalog.totalBytes` is exactly the sum of the files it lists, so this costs 26 `stat`s. It does **not**
re-derive the content hash — that algorithm lives in the platform, and a second copy here would be a second
source of one fact.

Ask the same question by hand with `node bin/dataset-provenance.mjs`. A lock that **records no** `dataset` (one
downloaded from a promoted release) is a *note*, never a refusal — a check that refuses what it cannot judge is
a check people route around.

### The bench's addresses

| face | address | serves |
|---|---|---|
| shop (all storefronts + checkout) | `http://localhost:8200` | every store, at `/s/<store id>` until a host claims one |
| **admin · T1** | `http://localhost:8201` | tenant `forgeco` |
| **admin · T2** | `http://localhost:8202` | tenant `forgecafe` |
| totem (the counter) | `http://localhost:8203` | store `balcao` |
| **mail collector** | `http://localhost:8204` | every message this box sends — **the login codes** |
| https (edge) | `8243` | |

★★ **THE MAILBOX IS THE ONE A HUMAN CAN ACTUALLY READ, and it is a declaration.** `FORGE_BENCH_MAILBOX` in
`.env` points the four `FORGE_SMTP_*` at the `mailpit` container instead of the real provider, and the
service carries a compose **profile**, so an instance that declares nothing never creates one. Until
2026-09-13 this box had no collector and mailed through Resend, whose only deliverable address here is a
single real inbox — so nobody else could log in as anybody. ⚠️ It is not optional dressing: the transport
that prints the code to a terminal is constructible only under `!production` and every container here declares
`NODE_ENV=production`, so a box with no mailbox does **not** log the code, it fails by name. See
`mail/README.md`.

⚠️ **All six are published on `127.0.0.1` and nothing else** — `FORGE_BENCH_BIND`, which `.env.example`
ships. `localhost` is a **secure context**, so every address above keeps working over plain http exactly as
it always did; any OTHER plain-http origin is the trap this bind removes. Every door here is plain http and
every front runs `NODE_ENV=production`, so the cookies are `Secure` and a browser silently refuses them off
`localhost`: measured 2026-09-08, `http://<magicdns>:8200/health`, `:8201/login`, `:8202/login` and `:8203/`
all answered **200** from another machine, and each of them then dropped the cart or the admin session with
nothing on screen saying why. Off this laptop the box is reached through `tailscale serve`, over **https** —
it terminates TLS and proxies to `http://127.0.0.1:<port>`, so loopback costs the tailnet nothing.
The variable is DEMANDED, not defaulted (`${FORGE_BENCH_BIND?…}`, no colon): an empty value is the legal
answer "every interface" — what a deployment says, and byte-for-byte what this box published before — while
saying nothing at all stops `docker compose` by name before the first container.
`bin/bench-http-door.guard.mjs` grades the interface; `bin/bench-ports.guard.mjs` grades the numbers.

### ★★★ A DEPLOYMENT'S addresses — the SIX, and where each one is declared (pk34/d1)

The bench above is **one origin and four ports**. A deployment of this instance is **six hostnames**, and
they are **named** — one row each:

| face | address | the front behind it | variable |
|---|---|---|---|
| shop · `forge` | `store.forgecommerce.pro` | `storefront` + `checkout` | `FORGE_DOMAIN` |
| shop · `outlet` | `outlet.store.forgecommerce.pro` | `storefront` + `checkout` | `FORGE_OUTLET_DOMAIN` |
| shop · `cafe` | `cafe.forgecommerce.pro` | **`storefront-coffee`** + `checkout` | `FORGE_CAFE_DOMAIN` |
| admin · `forgeco` | `admin.store.forgecommerce.pro` | `admin` | `FORGE_ADMIN_DOMAIN` |
| admin · `forgecafe` | `admin.cafe.forgecommerce.pro` | `admin` | `FORGE_CAFE_ADMIN_DOMAIN` |
| counter · `balcao` | `totem.cafe.forgecommerce.pro` | `totem` | `FORGE_TOTEM_DOMAIN` |

⛔ **This table is not the source — `seed/box.json` is.** Every store declares a `domain` and every tenant an
`admin_domain`, because **a hostname is DATA**: it is the `host` column the kernel keys its directory on. The
`caddy/Caddyfile` owns the other half — which CONTAINER answers there — and it holds ONE definition of a shop
hostname (a snippet; each hostname passes only the container its fall-through reaches). Nothing is copied
three times by hand. `bin/box-domains.guard.mjs` grades the pairing in **both** directions and the third end
with it: compose has to DELIVER each variable to the edge container.

⚠️ **The bench names none of them and nothing changes.** The box is born on `localhost` (the promotion is a
named step) and it reads `caddy/Caddyfile.local`, which knows nothing about hostnames.

⛔⛔ **A forgotten one used to take the WHOLE BOX down.** Measured 2026-09-12 on the live bench:
`docker inspect …-caddy-1` held **three** `FORGE_*` variables and `FORGE_TOTEM_DOMAIN` was not one of them,
so `{$FORGE_TOTEM_DOMAIN}` resolved to the empty string — and an empty site address is not a missing host,
it is a file that does not parse (`server block without any key is global configuration`). `./caddy/Caddyfile`
is compose's default, so the edge a deployment gets could not load: store, checkout and admin down together.
Every address now falls back to a `<something>.unset.localhost` sentinel — measured with `caddy:2` v2.11.4, a
`.localhost` name is issued by Caddy's **own internal CA** (`issuer:"local"`, 11 ms, no ACME request at all) —
declared in **both** compose and the Caddyfile, because Caddy's `{$VAR:fallback}` does **not** fire for a
variable that is present and EMPTY. A forgotten variable now costs **one face**, and step 15
(`bin/verify-config.mjs`) names it.

### ⛔ None of the six is meant to be found — `X-Robots-Tag: noindex, nofollow` on every one (MZ-9)

The domain's indexing focus is the institutional site, so **the whole demo stays out of search engines**: a
fictional shop, its brand and its fictional structured data (prices, stock, reviews) gain nothing there.
Every site block of `caddy/Caddyfile` — the six above, and any you add in `caddy/extra/` — starts with
`import forge_noindex`, and `caddy/Caddyfile.local` carries the same snippet on all four listeners so it can
be seen on a bench (`curl -sI http://localhost:8200/ | grep -i x-robots-tag`). It is `defer`red, so the edge
has the last word over anything a front emits (measured: without it, an upstream's own `X-Robots-Tag` arrives
as a second value). `bin/noindex-edge.guard.mjs` is red for a site block without it.

⚠️ **robots.txt still blocks nothing, on purpose.** A crawler that robots.txt keeps out never fetches the page,
so it never sees the `noindex`, and what is already indexed stays indexed. A `Disallow: /` may come **after**
the index has drained — not together with the header, which it would switch off.

The PLP-with-facet patch (`noindex, follow` on a `cf.`/`option.` query) is gone with it: under a header that
already says `noindex` for every page it was a second, contradicting answer (`follow`) to the same question.

**Behind Cloudflare, the edge believes Cloudflare's `X-Forwarded-For` and nobody else's** (FI-BORDA, the
template's recipe at v0.3.3, README §"Behind a CDN"). `caddy/Caddyfile` opens with `servers { trusted_proxies
static {$FORGE_TRUSTED_PROXY_CIDRS}; trusted_proxies_strict }`, every site block imports `forwarded_client`, and
compose hands the edge Cloudflare's published ranges (read 2026-10-21) when the variable is unset — the same on
stag and prod, inert while the proxy is off, because no TCP peer comes from those ranges. Without it, the
kernel's per-address caps (ten a minute on `cart.set_buyer`, the coupon, the login code, the e-mail check)
would count every shopper behind one Cloudflare edge as one person. `FORGE_TRUSTED_PROXY_CIDRS=` (empty) trusts
nobody: the box as it was. Re-read https://www.cloudflare.com/ips-v4 and `/ips-v6` before switching the proxy on.
`bin/trusted-proxies-edge.guard.mjs` proves it by HTTP on a real `caddy:2`. The other two gestures are in the
Cloudflare panel: the origin certificate (`caddy/certs/origin.pem`, see the first site block) and the cache rule.

### ★ Two tenants, four stores — and only THREE of them on the street

| tenant | store | theme | on the reference vitrine? |
|---|---|---|---|
| `forgeco` | `forge` (bootstrap) | — | yes |
| `forgeco` | `outlet` | `outlet` | yes |
| `forgecafe` | `cafe` (bootstrap) | `coffee-store` | yes, on its **fork** |
| `forgecafe` | `balcao` | — | **no** — `status: "private"`; its front is the **totem** |

### ★★ The café's fork IS the café's vitrine — its root is the café's home, not a store the host names

**The rule: the storefront in use is a fork, and the fork is what the subdomain reaches.** A vanilla
storefront's café home should not exist at all — the fork takes that role. So
`storefront-coffee/` serves **one shop**: the store `FORGE_COFFEE_STORE_ID` names (`src/lib/own-store.ts`,
asked by `src/middleware.ts` **before** the host). Every clean address of that image — `/` first of all — is
that store's.

⚠️ **Asking the host instead was wrong in both directions, measured on this bench 09/09.** The café's own
container carries a `FORGE_STORE_HOSTS` mapping *every* hostname of the box (`localhost`, `127.0.0.1`,
this machine's own name, its tailnet name) to the **shoe shop** — so `/` on the café's front was the shoe
shop's home wearing
the café's header. And no hostname of the café's own resolves at all: `read.store.by_host` gives **one store
per authority** and the box's **root** store is the one that claims it (`bin/store-host.mjs`), so the café
claims none and its own subdomain answered the clean 404. Neither answer is this shop.

It does not show on the bench because the bench has **one origin**, whose root belongs to the shoe shop, and
the café is reached path-scoped (`/s/cafe…`). In production each store has its **own host**, and `/` is the
first thing a shopper opens. `storefront-coffee/src/root-is-own-shop.test.ts` is the rule.

⚠️ **The fourth store is not «off».** `balcao` keeps its catalogue, its prices, its stock, its cart and its
orders through the port — that is how the totem sells for it — and `/s/balcao/checkout`,
`/s/balcao/account` and `/s/balcao/account/login` keep answering, because those are the **checkout**
deployable and not the vitrine. What `private` switches off is one thing: the vitrine's page, which answers
**404**. It is declared in `seed/box.json` and written through the port; see the paragraph on step 14 above.

**A second tenant does NOT need a second admin.** With `FORGE_ADMIN_TENANT` **empty** the admin runs in HOST
mode: it asks the kernel which tenant the request's `Host` belongs to (`read.admin.by_host`) and mints a
1-hour login-driver for it from `FORGE_ADMIN_PLATFORM_TOKEN`. That lookup keys on **`host:port` first** and
the bare host second — which is why the two admins above differ only by port, and why `:81` and `:83` in
`caddy/Caddyfile.local` both proxy the same container. The map is DATA, claimed at bootstrap:

```bash
curl -s 'http://localhost:8200/v1/read/admin.by_host?host=localhost:8201'   # {"tenant_id":"forgeco"}
curl -s 'http://localhost:8200/v1/read/admin.by_host?host=localhost:8202'   # {"tenant_id":"forgecafe"}
```

⚠️ **Each tenant has its OWN operator credential.** `.secrets` carries `forge-operator-token` (forgeco) and
`forge-operator-token-forgecafe`; `env-source.sh` exports both. A token pointed at the other tenant is refused —
and `bin/seed-box.mjs` asks `whoami` first so the refusal names the real cause instead of guessing.

Then:

```bash
curl -fsS http://localhost:8200/health
bash bin/verify-composition.sh        # does the running image compose the apps this lock pins?
bash bin/test.sh                      # this repo's guards
```

⚠️ **And one of those guards grades THIS REPOSITORY AS A DELIVERY, not as a box.** Forge is BSL /
source-available: the customer, the partner and the product team read these files, so a person's name, a chat
message carried in as evidence, an attribution by pronoun — the pronoun glued to a verb only a person
conjugates — or a personal address is **published** the moment the box is handed over. A name in a test title
or an `assert` message is published twice, because every run prints it. `bin/private-trace.mjs` is the scanner and
`bin/private-trace.guard.mjs` is the verdict over every tracked file, 886 of them (measured 2026-09-15).

★ **It never spells the name it forbids** — that would be the leak — it derives the register of humans from
this repository's own commit graph at run time. And it is deliberately narrow where narrowness is the whole
value: a **PT-BR screen string in quotes** (`«Compra Segura»`) is a VALUE and stays; `o dono`/`the owner` **of**
a domain object — a record, a tag, an order — is a role and stays, while an owner who **acts** is a person; a
**measurement** date stays and an attributed one does not. ⚠️ **And the possession cuts both ways**, which is
the half this rule was missing until 2026-09-15: a record has many holders, but this product has exactly one,
so the title alone identifies the individual — and it needs no verb, which is why six of them stood in a
delivered runbook through four sweeps. A finding that cannot be rewritten because the value is FUNCTIONAL is declared
beside itself with `forge-private-ok: <reason>` — never as a path in an ignore list, and the guard goes red if
the reason disappears. This tree declares none.

⚠️ **`bin/test.sh` is also who runs the FORKS' own suites.** `storefront-coffee/` and `totem/` carry vitest
suites of their own — 774 and 171 tests — and until 2026-09-05 nothing ran them: not this script, not
the fork bakes, not the Dockerfiles, and this repository had no CI. `bin/fork-suite.guard.mjs` is the
loop that does, and the very first run came back **red** on the coffee vitrine: two test files left behind by
fixes that had travelled into the fork's source and stopped there. It costs ~5.6 s of work, which the
parallelism of `node --test` mostly absorbs on an idle machine and does not on a busy one, and a fork that is
not installed is reported **NOT CHECKED**, never quietly passed.

⚠️ **And it is also who runs THIS BOX'S OWN APPS.** `apps/payment-pos/` (the counter's payment driver) and
`apps/demo-setup/` (the shop's marks and the demonstration ribbon) are loaded by the kernel itself, and until 2026-09-08 nothing here
compiled or ran them: not `bin/test.sh`, which scanned `bin/` and `seed/`; not the fork guards, which only see
a directory that depends on the storefront kit; not `bin/pack-apps.sh`, which packs the artifact without
reading it; not the bake, which hands it to the oven. An app of this instance could be written,
packed, baked and served without a compiler or a runner ever having read it. `bin/instance-app.guard.mjs`
closes that: it derives the list from `forge.origin: "instance"` (the property the oven itself requires),
links each app's declared dependencies out of an installed fork (v032/C: the release's npm packages — before,
out of a Forge checkout), runs `tsc` and the app's
own suite — 35 tests that had never run — and finally asserts that the `instanceApps` list `composition.json`
hands the bake is exactly the set it just compiled and ran. The first run found both apps unloadable, for the
same reason twice: `apps/*/tsconfig.json` extended `../../tsconfig.base.json` and an app's
`vitest.config.ts` imported `../../vitest.shared`, two files of the MONOREPO that this
repository has never had. Without an installed fork at the release it reports **NOT CHECKED**, never a silent
green.

⚠️ **`bin/fork-release-pin.guard.mjs` is who asks whether what this repository installs of Forge IS the release
it pins** (v032/C — it replaced `bin/vendor-drift.guard.mjs` with the vendored tarballs it graded): every
`@forgeco/*` in the two forks and in the root `package.json` is EXACTLY `forge.lock`'s version, the committed
`package-lock.json` resolves each from the npm registry with an integrity hash, and what is on disk is that
version.

⚠️ **Two of those guards need the forks INSTALLED, and say so when they are not.**
`bin/fork-typecheck.guard.mjs` compiles `storefront-coffee/` and `totem/` against the kit in their own
`node_modules` (`tsc --noEmit`, ~5 s) — the contract that used to be checked only by the oven, four minutes
into an image build. It also proves that kit's bytes are the release's own `src/`, read out of the release's oven
(`bin/release-tree.mjs`). Every run
prints the tree it compiled against, and a run that cannot check prints **NOT CHECKED** with the reason —
never a silent green.

⚠️ **And `tsc` being green is not the same sentence as "the bundle is built from that kit" —
`bin/fork-bundle-freshness.guard.mjs` is the difference.** Measured 2026-09-09:
`forge-preseed-storefront-coffee-1` was born **(unhealthy)** and threw
`TypeError: (0 , i.isServerActionSubmission) is not a function` on every request, while the kit in its
`node_modules` exported that function, `tsc` was green and `next build` exited 0. The middleware it shipped
carried a kit six days old, because webpack validates everything under `snapshot.managedPaths` — all of
`node_modules`, in a Next build — by the package's **version**, and the Forge packages are vendored here as
tarballs frozen at one version forever, so `.next/cache/webpack` served a September-3 compilation to a
September-9 build. Re-baking the image did not move it: the cache lives in the fork's directory, not in the
image. Each fork's `next.config.mjs` now carries one shared block that (1) takes the scopes named in its own
`transpilePackages` out of `managedPaths`, so they are invalidated by content like first-party source, and
(2) sets `exportsPresence: 'error'`, so an import of a name the target module does not export is a **red
build naming the symbol and the module** instead of a warning, an exit 0 and a production `TypeError`. This
guard proves both facts by loading each config and calling the hook, and compares the block byte for byte
across the forks. It needs no `node_modules` and no Forge checkout, and it has no NOT CHECKED to fall back
on — the defect it grades is invisible everywhere else.

⚠️ **And one of them is about a rule this repository never asked for.** `bin/store-mount-drift.guard.mjs`
reads the REFERENCE vitrine out of that same pinned checkout and requires `storefront-coffee/`'s
store-scoped root layouts to mount whatever the reference mounts there from `@forgeco/*`. It exists
because `/s/cafe` answered **200** from the fork on the same bench where `/s/outlet` answered 404 from the
reference: a fix that shipped in the product does not travel to a cut of it, and until this guard the only
thing that knew was `curl`. A red here is not automatically "go copy the product" — this fork owns its
front — but a divergence has to be a decision, not a surprise.

⚠️ **And that guard is deliberately blind above the `[store]` segment — `bin/fork-refusal-drift.guard.mjs`
is the eye for what is up there.** `sitemap.xml`, `robots.txt` and the `api/*` handlers sit outside every
store-scoped tree and outside the middleware matcher, so no layout refuses on their behalf: whatever they
refuse, they refuse in their own body. This guard derives that complement (`src/app/**` minus every path
holding a `[store]` segment), reads which of those routes the REFERENCE refuses on before answering — a
`@forgeco/*` call whose value decides an early `return` out of an exported handler — and requires the
fork's file at the same path to ask the same question. It exists because the fork's `src/app/sitemap.ts`
was cut without `readClient().storeFlags`, so a store with **no public page** (`storefront_enabled: false`)
had its whole list of URLs — categories, CMS pages, products, brands, collections, every one of them a
404 — published to any crawler that asked. Neither guard above could see it, by their own design; that is
the hole this one covers. Divergences are declared in the file, printed on every run, and go red the run
after the reference stops making the refusal they waive.

A store is reached at `/s/<store id>` until a hostname claims it — host → store is DATA, set in the admin
(Settings ▸ General ▸ Stores), never configuration.

⚠️ **It is the ID (`sto_…`), not the handle — and a handle now answers 404, LOUDLY.** The read face takes a
store id and answers a handle with a 404 that says so, and since the reference vitrine started asking
(`requireStore`, in the store-scoped root layout) the PAGE says it too. Measured on this bench 2026-09-04,
by the header the edge stamps:

```
/s/outlet           → 404   x-forge-served-by: storefront
/s/inexistente-xyz  → 404   x-forge-served-by: storefront
```

It used to return **200** — a shop titled "Loja", with no theme, no products and no composed blocks, which
looked like a store that was never seeded rather than like a URL that was never right, and for `curl`, a
monitor or a crawler looked like a store answering OK. `docker compose exec kernel …`, the admin's store
list, or `read.internal.stores` all give you the id.

With no SMTP configured the login code is written to the kernel's stdout: `docker compose logs kernel` is
the inbox.

---

## 3. The first day closes by script — and the one refusal that will fool you

Everything below runs with the **`Reference Operator`** credential that `provision-ref` printed at
bootstrap. No admin, no browser, no second secret to mint.

```bash
source ./env-source.sh                       # exports FORGE_OPERATOR_TOKEN from your secret store
node bin/seed.mjs --api http://localhost:8200 --tenant forgeco
node bin/seed.mjs --api http://localhost:8200 --tenant forgecafe   # with THAT tenant's credential
```

⚠️ **TWO TENANTS, TWO RUNS, TWO CREDENTIALS.** This demo is `forgeco` (the shoe brand: `forge` + `outlet`) and
`forgecafe` (the coffee shop: `cafe` + `balcao`) — a shoe brand and a coffee shop are not one company. Each
run fills only the stores of its own tenant and says, in a line, which ones it skipped. The box keeps one
credential per tenant (`forge-operator-token` and `forge-operator-token-forgecafe`); export the right one before each
run.

⚠️⚠️ **AND THE INTERNAL READ FACE IGNORES `x-forge-tenant`** — it resolves the tenant from the CREDENTIAL,
while only the WRITE face honours the header. Measured on this bench: a `forgeco` token asking for
`forgecafe`'s stores answers **HTTP 200 with the `forgeco` stores**; the same token WRITING into `forgecafe`
is refused **403**. Since every "does this already exist?" in the seed is a READ, the wrong credential would
make the script decide "already there, nothing to do" about a tenant it has never seen, and exit 0 having
written nothing. `bin/seed.mjs` therefore proves the credential before its first write, by asking it which
stores it can SEE — an answer the wrong token cannot fake.

### THREE MOMENTS, in this order — and the order is not taste

```bash
node bin/seed.mjs --api … --tenant forgeco                    # 1. the CURATED half
docker compose run --rm kernel node dist/seed-demo.js --confirm  # 2. the MASSIVE half (one-shot, inside)
node bin/seed.mjs --api … --tenant forgeco --phase window      # 3. the shop WINDOW
```

⚠️ **There is a dependency in each direction, and it only became visible when the massive half moved out of
this script.** The window seeds the dataset's PROMOTIONS, and each one resolves its target by handle through
the PUBLIC face — the only face that answers "is this on sale in THIS store?". Those targets are handles of
the massive catalogue, so **the window needs the massive**. And the massive publishes curated handles it does
not define, so **the massive needs the curated**. Three moments, one direction, no circle.

This script used to create the 2 790 itself, a few lines above the window, so the window always found its
targets — the crutch hid the dependency. Removing it did not create one.

### The two halves of the seed, and the order between them

**This script owns the CURATED half** — what a human wrote: the six coffees with their descriptions, the
counter's menu, the outlet's assortment, and the curated promotions (the counter's coupon, the morning combo, the
subscriber discount). It is the identity of this demo.

Since 2026-09-04 it also dresses and populates three things that used to come up empty, and each lives beside
its own declaration:

| what | declared in | when |
|---|---|---|
| the `chrome` app — **installed, placed and filled in**, per store | `seed/chrome.json` | curated phase |
| carriers + pickup points (the two `/logistics` screens) | `seed/logistics.json` | window phase |
| customer clusters + the promotions that condition on them | `seed/audience.json` | window phase |

⚠️ **The last two wait for the WINDOW on purpose.** A cluster's membership is materialized when the cluster is
CREATED, over the customers that exist at that instant — and this tenant's buyers arrive with the massive
one-shot (step 9) and the 180-day past (step 10). Created in the curated phase, every cluster would be born
empty, look correct, and stay that way.

**The dataset and `demo-data`'s `populate` own the MASSIVE half** — what a generator produced: the 2 790
products and which shop sells what. That runs as a one-shot INSIDE the box:

```bash
docker compose run --rm kernel node dist/seed-demo.js --confirm    # once, for the DATASET tenant
```

⛔ **Once — for the tenant the dataset is about, not once per tenant.** It fills whatever tenant
`FORGE_REF_TENANT` names, from whatever dataset is mounted, so pointing it at a second brand's tenant puts one
brand's catalogue in another's. `bin/box-up.sh` reads `dataset` from `seed/box.json` to decide; running this
by hand, you are the one deciding.

⚠️ **ORDER: this script FIRST, the one-shot after.** `populate` PUBLISHES the curated handles it does not
define, so they have to exist before it runs. Inverted, the publication fails out loud naming the handle and
the shop — the right behaviour, and still a morning lost to wondering why.

⚠️ **The one-shot needs the dataset MOUNTED** (`FORGE_SEED_DATASET_DIR`, and `FORGE_SEED_DATASET_HOST_DIR` for
the bind). Without it, it writes one line saying no dataset is mounted and does nothing — which is why the
`forge` store comes up empty on a box that has not wired it.

### Proving what the seed left behind

```bash
FORGE_OPERATOR_TOKEN=… node bin/verify-seed.mjs --api http://localhost:8200 --tenant forgeco
FORGE_OPERATOR_TOKEN=… node bin/verify-seed.mjs --api http://localhost:8200 --tenant forgecafe
```

One tenant per run, like the seed, and for the same reason. **`bin/box-up.sh` runs it as step 12**, so the
birth itself is graded rather than merely finished. It prints the four shops against what the seed DECLARES
(never a bare count), **the negative** — no free-shipping promotion and no freight born for the counter —
**whose catalogue and whose words** the tenant is holding, the four cuts of the stock screen with a count in
each, and the placeholder art in the Asset Library.

★★ **pk30/§11 — and the ADMIN HOME's widget order is graded PER TENANT, because "some tenant is right" is how
it hid.** Compared side by side, the two admins disagreed: the latest-subscriptions block came out on TOP of the
shoe tenant's home and in its declared place on the coffee tenant's. Installing an app **auto-places** its
widgets at the **end** of `admin:admin.home.widgets`, so a widget's position *is* the order its app was
installed in — `forgeco` installed `subscriptions` first, `forgecafe` installed it last, and neither had
decided anything. ⇒ The order is now **declared** (the mounted dataset's `admin_widgets` — the same key the
kernel's own step reads) and **applied to every tenant** by step 11, which is the half no one-shot could do:
`dist/seed-demo.js` runs for the **dataset** tenant alone, so the coffee shop's board had never been touched by
anything. This verifier grades the **prefix** against that declaration, one tenant per run — the tail keeps the
relative order it had, because nobody decided about it. A declaration over an **empty** board is a RED that
names the tenant, never a line saying there was nothing to compare.

⚠️ **The catalogue check reads `products_admin`, not the shop window, and that is the point.** The footwear
products that reached the coffee tenant on 02/09 were *unpublished*, so every count taken through the public
face was correct and the tenant was still wrong. `products_admin` answers for the whole tenant, drafts
included. The vocabulary check reads the registry's own `source` column, so it names the **author** of a
crossed field — `app:demo-data` (the dataset's, arriving with the install) or `merchant` (a seed's) — instead
of matching a list of names that would rot.

⚠️ **It refuses rather than reporting a half-filled box.** No credential, an unreachable box, a token whose
tenant is not the one asked for, a store the public face cannot resolve yet, a shop with fewer products than
declared — each is a non-zero exit and a named line, never a number that reads like a result. Exit 0 means
everything it checked is settled.

⚠️ **A `⚑` line is THIS SCRIPT's defect, not the box's — do not go hunting.** On the birth of 03/09 the
verifier reported both subscriber perks as `status is undefined — a draft perk charges what the page says it
will not · scoped to the whole tenant`, and dropped `box-up` to 1. The database held them `active` and
confined to the coffee shop: the frozen promotion list publishes `state`, not `status`, and it does not
publish `store_id` at all, so both names read back `undefined` — and `undefined !== 'active'` is TRUE. A
question with no answer came out as the loudest possible accusation.

So every name is now read through an assertion that **the key came back**, and a name that did not is printed
apart, in its own sentence, naming the read and listing what the read *does* publish. The exit codes say whose
defect it is: **0** settled · **1** the box did not · **2** the QUESTION did not, so those checks measured
nothing. `bin/box-up.sh` treats 1 and 2 alike (both are "did not settle", which is right), but a `⚑` in the
birth log means fix the verifier — there is nothing to look for in the box.

### The placeholder art

A window slot with no picture renders wrong, and the wrongness does not show up in a seed log. So
`node bin/make-placeholders.mjs` generates one — flat colour, and the slot, the store and the dimension
written **inside the image** (`home.hero · cafe · 1504x560`), at the size measured from the art that already
serves that slot. They are deterministic (same slot, same bytes, so a re-run uploads nothing) and they are
obviously not final.

★ **"A re-run uploads nothing" holds under both storage drivers (MZ-6, 13/10).** The seed decides "already
in the library" by reading each library asset's bytes back and comparing hashes. It reads the kernel's
`/v1/media/local/<key>` first and, when that is not served (an s3/R2 driver mounts no local route), the `url`
the kernel stamps on the `assets` row — the bucket's public address. Before this, an online rebirth found an
empty index and uploaded (and duplicated) every library photograph. The decision is `buildContentIndex` in
`seed/media.mjs`, proved for both drivers in `seed/media.test.mjs`.

★ **The coffees' story frames are no longer among them (04/09).** All eighteen real photographs landed in
`seed/photos/` under the names the dataset already declared, so `resolvePhoto` stops choosing a stand-in and
the eighteen `placeholder-*-historia-*` files were retired. What is left is the nine WINDOW slots (hero,
mobile hero and below-categories, per shop). ⚠️ The generator still knows how to make a story stand-in, and
it will plan one again the day a seventh coffee is declared — that is what the placeholder suite asserts;
`seed/media.test.mjs` asserts the opposite direction, that no declared photograph resolves to a stand-in
today.

**To curate them:** they are all named `placeholder-…`, so the whole set is one search for `placeholder-` in
the admin's Asset Library, or `read.internal.assets` filtered by the same prefix. Replace them one at a time.
The generator never draws over art that already exists, and it makes none for the counter — a totem is four
bands and no hero.

That creates the stores, declares the `cf.*` vocabulary and creates the six coffees **with their photos**,
all through the door: the script holds an API key, never a database credential, exactly like an ERP would.
It is idempotent — re-running it is a no-op.

The same run stands the **Outlet** up (`seed/outlet.mjs`, its data in `seed/outlet.json`): it installs the
two apps that store composes with, uploads its photographs and campaign art, publishes the products
`outlet.json` names with their prices and their stock, pins the three collections its shelves and its
campaign art are sourced from, publishes its **seven institutional pages**, and places the four Compose
blocks that are its home page. Not one line of front-end code — a theme, data, and a composition.

⚠️ **The seven pages are CARDS, and the text on them is not this repository's.** Until 05/09 the Outlet
published none of them while the Forge store beside it published seven, in the same tenant, and the
institutional sidebar the storefront draws is hardcoded with all seven links — so the shop was drawing seven
links into its own 404. What the seed can write is the card: slug, title, meta, `template_key`, published.
The **body** is a component per `template_key` inside the storefront image, resolved by a registry with no
store axis, so the Outlet's «Trocas e devoluções» renders the same paragraphs as the Forge store's. The
measurement and the two ways out (a store axis on that registry, or a body on the page card — both the
product's, neither this repo's) are in `seed/outlet.json`'s `_pages_why`.

⚠️ **Three of those four sit in TWO slots, and where they sit is a curation decision.** The reference home draws
its sections in a fixed order and the two headings this store keeps — «Compre por categoria» and «Marcas que
amamos» — are theme chrome, not slots. The banner mosaic was dragged in Compose to sit ABOVE the first of them
because it reads better there, and the dataset was frozen that way, so the mosaic
is `home.hero#0` and «Quase de graça» / «Outlet Kids» are `home.below_categories#0..1`; `home.banner_strip`,
`home.below_shelf`, `home.below_brands` and the whole PLP are **empty on purpose** — see `seed/outlet.json`'s
`_home_why`. Positions are dense **per slot**, because `place`/`move` shift everything at or after them inside
one slot. That also makes `compose()` the one step in this seed that **removes**: it governs those slots
rather than appending to them, because a box that ran the previous version has the mosaic in the old slot and
appending would draw both.

The same run also stands the **Balcão** up (`seed/totem.mjs`, its data in `seed/totem.json`) — the counter
store the totem serves, handle `balcao`, on the same tenant and with no theme (the totem is an app of its
own and resolves none). It creates the four bands of the menu as **kernel categories** (`cafes` ·
`especiais` · `comidas` · `pra_levar`), the fifteen drinks and foods only the counter sells, with their
photographs and with their size/milk/flavour axes as ordinary variants, a pickup point and the pickup
shipping method every order needs, the `PRIMEIROCAFE` coupon scoped to that store, and the "Combo da manhã"
promotion. ⚠️ **It creates no coffee.** The six the counter sells "pra levar" are the coffee shop's OWN
products, PUBLISHED into a second store — so the price the totem prints is the same SKU the e-commerce
sells, live from the kernel. That is the multistore assortment, and it is the one thing a second catalogue
could not fake. It runs after the coffee step and says so if they are not there.

⚠️ **The pickup point and its shipping method are TENANT-WIDE, not per store.** Neither
`shipping.method.create` nor `pickup_location.create` takes a `store_id`, so "Retirar no balcão" appears in
the other stores' checkouts too. On this box that is additive — the tenant had no shipping configuration at
all before it — and it is the same shop; it is written here so nobody discovers it from a checkout screen.

★ **The counter's OPENING WEEK, and why it is a check and not just seven more lines of JSON (05/09).** Until
this date `seed/totem.json` declared the point with no `hours` key at all, and the checkout's pickup card
listed the seven days as «Fechado» with «Fechado hoje» under them. Nothing was broken:
`pickup_location.create` accepts a point with no week, an **omitted day is closed exactly like a `null` one**
(`pickupHoursSchema` is `.strict()` over `mon..sun`), and the create handler stores `input.hours ?? {}` —
measured on this bench, where the row read back `Balcão · Forge Café | {}` while the shoe brand's four each
read back a full week. So the dataset was the only place that ambiguity could be refused, and it was not being refused there
either: the guard that graded a week lived in `seed/logistics.test.mjs` and had never contained this point.
`seed/pickup-hours.mjs` now holds one rule for **every** point the box declares, `bin/verify-seed.mjs` asks it
of the **live** box and names the point (and the day) it is missing, and the counter's week is a Vila Madalena
café's: 08:00–19:00 to start the week, later on Thursday, until 23:00 on Friday and Saturday, brunch on
Sunday. ⚠️ Both seed steps are idempotent **by name**, so a box born before 05/09 keeps its empty week through
every re-run — the week arrives with the next birth, and until then the verifier is red about it, by name.

⚠️ **The SHOE brand's four pickup points (04/09, `seed/logistics.json`) are a different case, and the
difference is exactly one command.** They exist so `/logistics/pickup-points` is a populated screen, and this
box deliberately creates **no `pickup`-kind shipping method** in that tenant — so they are registry rows an
operator can see and a shopper cannot reach. Adding the method would put a «Retirar na loja» option into the
Forge and Outlet funnels and would flip both live proof orders from delivery to pickup. The other half of that
subject is the card `SEED-PICKUP-SO-METADE`.

Installing the app is one call on the same credential:

```bash
curl -X POST "$FORGE_PUBLIC_ORIGIN/v1/commands/extension.install" \
  -H "authorization: Bearer $FORGE_OPERATOR_TOKEN" -H "x-forge-tenant: $FORGE_REF_TENANT" \
  -H 'content-type: application/json' -d '{"extension_id":"demo-setup"}'
```

⚠️ **THE REFUSAL THAT WILL COST YOU AN HOUR IF NOBODY WARNS YOU.** The write face takes the tenant as a
**header**, and without it every command answers:

```
HTTP 403  {"code":"forbidden","message":"tenant required"}
```

That reads like a permissions problem and is not one. The same credential, on the same box, in the same
minute, answers `GET /v1/read/internal/stores` with **200 and real data** — the internal read face resolves
the tenant on its own and the write face does not (`apps/api/src/adapter.ts:42`,
`packages/core/src/dispatcher.ts:272`). **Send `x-forge-tenant: <tenant>` on every write.** `bin/seed.mjs`
does it for you and refuses to start without a tenant, saying exactly this.

**A narrower key is the better long-term answer**, and it needs no admin either — `iam.api_key.create` is
reachable on the same door. Mint one with only `tenant.store.write`, `catalog.product.write`,
`catalog.sku.write`, `custom_fields.write` and `media.write`, and keep the bootstrap operator credential for
the things that really need an operator.

⚠️ **`bin/seed.mjs` holds no catalogue of its own beyond these three stores.** The three supporting products
the catalogue document promises for bought-together are **not** invented here — they are named as a gap in
`seed/catalog.json`. The `forge` store is filled from the platform's example dataset instead of from a
catalogue written here; the section below says where that comes from and why.

⚠️ **And it is not the platform's seeder, which exists.** Forge ships `demo-data` (the `Seeder` app,
`node dist/seed-demo.js`), and it owns the dataset. It is not used here for two measured reasons, both about
this box: it cannot be **aimed** at a store — it picks `handle === 'demo-store'` or else the tenant's oldest
store, which here is `outlet` — and aiming it would mean changing the app and rebuilding the kernel image,
which on a pinned pre-release box moves the binary that is serving it. The right long-term fix is a store
target on that action; until then this module drives the same port with the same dataset.

### Where the `forge` store's catalogue comes from — and why it is not in this repository

The coffee store and the outlet carry their content here (`seed/catalog.json`, `seed/outlet.json`): a few
dozen products, small enough to read in a diff. The **`forge`** store — the sports shop the box serves at its
root — does not. Its catalogue is the **platform's example dataset**: 33 categories, 351 brands, 2 790
products, 44 427 SKUs and 18 582 photographs. It arrives by **path**, and the path is configuration:

```bash
source ./env-source.sh
FORGE_SEED_DATASET_DIR=./seed/dataset \
  node bin/seed.mjs --api http://localhost:8200
```

★ **v031/G — "the day the demo has a catalogue of its own" (below) came on 2026-10-07**: the directory is
`seed/dataset/` in this repository. The argument that follows is the one that kept it out until then.

Unset, the variable means what it means everywhere else in Forge: **no example data, and that is a legitimate
state.** The seed writes one line saying the sports store stays empty and carries on. A clone of this
repository with no monorepo beside it still brings up the coffees and the outlet.

**Why by path and not committed here.** The obvious alternative — "a customer's catalogue is his own data, so
it belongs in his repo" — was measured before it was rejected, and it does not deliver what it promises:

- `instances/demo/dataset/` is **41 MB** of catalogue JSON and shared art, and
- the **3.6 GB of per-product photographs are git-ignored in the monorepo too**
  (`instances/demo/dataset/assets/catalog/.gitignore`). They live in a public bucket and are pulled on demand
  by the platform's own hydrate step.

So committing the dataset here would add 41 MB of weight to this repository **and still depend on the same
bucket** for the half that actually matters — the pictures. The path costs nothing and is honest about what
this box is today: a demo whose example catalogue is still ours, pointed at from where it is maintained. It
is the same kind of gesture the old monorepo-based bake asked for, and the same variable
name the platform's own compose uses (`FORGE_SEED_DATASET_DIR` / `FORGE_SEED_DATASET_HOST_DIR`).

**What changes the day the demo has a catalogue of its own.** Nothing in `seed/forge.mjs`: it reads a dataset
directory, and a dataset directory is a `forge-seed-dataset.json` pointer, a `catalog.json`, a
`custom-fields.json` and an `assets/` tree. On that day the directory moves into this repository (or into
this instance's own bucket), `FORGE_SEED_DATASET_DIR` points at it, `seed/forge.json` names its id instead of
`"demo"` — and the seed refuses to run against any other, by name, which is the check that makes the move
safe. The 41 MB objection disappears with it: it is his data then, and weight you carry for your own
catalogue is weight that belongs to you.

**The photographs.** If the directory you point at has none on disk, hydrate it first from the monorepo — the
platform's step pulls what is missing over plain HTTPS and does nothing when the disk is already complete.
Measured on this box: **18 582 photos / 3.5 GB in 319 seconds.**

⚠️ **`FORGE_SEED_PHOTOS_DIR` moves ONLY the per-product tree**, never the shared art (brand logos, category
icons, the strips). That asymmetry is the platform's and it is deliberate — pointing the override at a shared
photo mount and expecting the icons to follow is a documented way to break the seed.

⚠️ **A DATASET FROM BEFORE 2026-09-06 IS REFUSED, BY NAME, BEFORE THE FIRST WRITE.** The catalog's media keys
used to carry the dataset's namespace (`demo/<handle>-cover.jpg`); the platform took it out — the demo's
`catalog.json` was writing the word `demo/` 52 669 times, and deriving a second dataset from it rewrote all
52 669 — so the namespace is now stated **once**, by `forge-seed-dataset.json`'s `id`, and a key is
`<handle>-cover.jpg`. `seed/forge.mjs` grades the whole catalog the moment it reads it and stops with the
offending keys and the keys they should be, rather than spending 2790 refusals saying *"the photo manifest
does not place it"* about photographs that are on disk. The fix is upstream and mechanical: re-run
`pnpm pack:dataset` in the monorepo and mount the directory again.

★ Nothing the byte store already holds moved. This box publishes under the key `media.request_upload`
**minted**, never the dataset's own, so the change is entirely about which file a key names on disk.

### ⚠️ The fronts do not notice a theme or a placement on their own

Two ways to spend half an hour deciding a feature is broken when it is not, both measured on this box:

- **A NEW THEME FOLDER NEEDS A RESTART, not a reload.** `themes/<key>` is mounted, but the resolver
  MEMOISES its answer in production — including the answer "there is no such theme". Create
  `themes/outlet/` while the box is up and every page keeps serving the base theme until the process is
  replaced: `docker compose restart storefront checkout`. Editing a token inside a folder the process has
  already resolved is the same story. (In `next dev` the cache is off, which is why nobody meets this
  while building a theme.)

- **A PLACEMENT DRIVEN THROUGH THE PORT NEEDS A CACHE BUST.** The admin calls the storefront's
  revalidation hook when an operator saves; a script driving `composition.place` does not, so the page
  keeps its cached render until the TTL. **`bin/seed.mjs` now asks for you** — `seed/purge.mjs`, the last
  statement of each phase, over every store the port lists. Ask for it by hand after any OTHER script that
  drives the port:

  ```bash
  curl -X POST "http://localhost:8200/api/revalidate?tag=extensions:<store id>&tag=store:<store id>" \
       -H "x-revalidate-secret: $FORGE_REVALIDATE_SECRET"
  ```

  ⚠️ **The checkout has no such hook** — measured: `/_checkout/api/revalidate` is a 404 and that container
  carries no `FORGE_REVALIDATE_SECRET`. Restarting it is the only lever there, which matters the day a
  block is composed into a checkout slot.

  ⚠️ **And neither does the café's fork, for a different reason: the edge.** `/api/revalidate` falls through
  to the default `handle { reverse_proxy storefront:3000 }`, so the hook reaches the **reference vitrine and
  only it**. `storefront-coffee` holds its own Next cache behind `handle /s/cafe*` and no path on this box
  reaches its revalidation route. `docker compose restart storefront-coffee` is the lever there.

  ★ **POS-DEMO-PURGE (2026-10-20): the KERNEL reaches all three fronts, so a write that emits an event no
  longer needs either lever.** Its `FORGE_STOREFRONT_URL` is a comma-separated list (`compose.override.yml`,
  `kernel:`) — `storefront`, `storefront-coffee` and `totem`, each by its process on the compose network, never
  through the edge — and the totem has its own `/api/revalidate` (`totem/src/app/api/revalidate/route.ts`,
  the café's contract). The boot line says `storefront cache invalidation ON — 3 target(s)`.
  `bin/purge-targets.guard.mjs` goes red when a front that mounts a data-cache volume is missing from the
  list. The manual curl above still reaches the reference vitrine only; for the other two, ask the kernel
  (any event) or restart the front.

---

## 3b. ⭐ THE SEED HAS TWO STEPS, AND THE SECOND ONE RUNS INSIDE THE CONTAINER

Everything in §3 drives the port from outside, which is the right shape for almost all of it. There is
exactly one thing it cannot do, and it is not a matter of effort:

> **An order created through the port is dated TODAY.** `sales_order.created_at` takes the `default now()` of
> its migration. The kernel's clock IS injectable — but on the DISPATCHER (`createDispatcher({ now })`), and
> only the process that BUILDS one can move it. There is no backdating parameter on the port and there never
> will be: a caller that could choose when an order happened is a caller that could rewrite the books.

So a box seeded only from outside gets its whole past on ONE calendar day. Measured on the isolated bench
before this existed: every order the port had created was dated the day it ran — 2 orders across 1 calendar
day, which is the same shape an older bench showed at scale (**64 orders across three days**, one per time
somebody ran the seed). A dashboard drawn from that is a spike, not a shop.

The second step is therefore a **one-shot inside the container**, the same shape this box already uses for
`migrate` and `provision-ref`:

```bash
# 1. from OUTSIDE — the catalogue, the commerce, the stores' own data
node bin/seed.mjs --api http://localhost:8200

# 2. from INSIDE — the dated past, one tenant at a time
docker compose run --rm kernel node dist/seed-history.js --tenant forgeco
docker compose run --rm kernel node dist/seed-history.js --tenant forgecafe
```

⚠️ **THE ORDER IS NOT A PREFERENCE.** Step 2 SELLS what step 1 published — it refuses to start on a tenant
with no sellable shelf — and it RESOLVES the logistics step 1 created rather than creating any of its own. It
also needs a payment app installed for the tenant, or the first order is answered `no payment provider for
method`. Run it first and it fails, correctly and loudly, naming what is missing.

⚠️ **`--tenant`, AND NOT `--schema`.** A tenant provisioned by `platform.tenant.provision` gets a MINTED
schema name recorded in `forge_control.tenant.schema_name`, and **no port publishes it** — so there is no way
for an operator to discover the value except from provisioning output they may never have seen. The one-shot
therefore resolves it from the registry itself, and `--schema` exists only as an override. It used to default
to the tenant id, which is true of the legacy `demo` tenant and of nothing else; the symptom was
`relation "promotion" does not exist`, which reads like a broken database and is in fact a missing flag.

⚠️ **IT IS RESET-AND-SEED BY NATURE.** On a tenant that already carries a history it stops and says so rather
than laying a second past on top. Wipe and re-run to rebuild it.

---

## 4. The gate — RETIRED in v0.4, and the measurement that retired it

⛔⛔ **This box used to have a front door: a full-screen interstitial every visitor met before the shop, drawn
by an app of its own on the neutral theme slot `storefront:gate`. It is gone, and what removed it was not the
screen — it was the ROUTING.**

The product asks, at the edge of **every** store route, whether an **installed** app fills that slot
(`packages/storefront-kit/src/gate/directory.ts`) and routes by the answer. So the mere INSTALL — not the
placement, not a click, not a visitor — took the whole store off the cacheable tree. Measured on the deployed
box, 2026-09-18:

- every route answered `private, no-cache, no-store`, on every face;
- a robot asking for **any** URL was handed the interstitial, **with no `<title>`**.

⇒ **The screen was not worth the tree.** The sentence a visitor is owed — *this is a demonstration, nothing is
charged and nothing is shipped* — is a **block** now: `demo_ribbon`, in `demo-setup` (§4b). A block is
rendered by the slot it was dropped into, like every other block, and the store went back to the cacheable
tree **with no change in the product**, which stays pinned at the release `forge.lock` names.

**What went with it**, so nobody goes looking: the app directory, its two faces (the hub of this box's
addresses and the ribbon under it), the whole dismissal machinery (the cookie, the "Abrir a loja" form, the
browser-BACK reopen), `bin/gate-faces.mjs` and its guard (which rendered `seed/box.json`'s addresses into the
app), `bin/gate-at-birth.guard.mjs` (which demanded that some seed INSTALL it), and the `gate:` field of
`seed/box.json` that let one store opt out. The forks lost their entries too: the café's composed gate
registry is **regenerated empty** and the counter's hand-welded `src/lib/gate/` is deleted.

**What stayed, and is now the opposite rule.** `storefront:gate` is still the product's slot and both fronts
still mount its machinery — nothing of this box fills it, so it resolves to nothing and the route is served
as-is. Two things grade that:

- **`bin/no-gate.guard.mjs`** (static, in `bash bin/test.sh`) — no app on `instanceApps` may declare a hook on
  that target, read from each manifest's **code** with the comments stripped first, and no tracked file of
  this repository may still name the retired app.
- **step 14-bis** (`bin/prove-doors.mjs`, on a running box) — `read.extensions` must name **nobody** filling
  it, for every store, and no door's body may carry a gate screen or the product's structural-gap refusal.
  ⚠️ A run that read **no body at all** is RED: *"no store has one"* is a rule satisfied by not looking.

⚠️ **`FORGE_GATE_SITE_URL` / `FORGE_GATE_ADMIN_URLS` still exist and feed NOBODY.** They were that app's
wiring. They stay declared because the promotion machinery writes and grades them (`bin/box-up.sh`,
`bin/verify-config.mjs`, `bin/box-config.guard.mjs`, `bin/birth-remote.sh`), and unpicking that is a slice of
its own. ⛔ Do not infer a consumer from a variable.


## 4b. `demo-setup` — the shop's own MARK, and the app that exists to be looked at

`demo-setup` (`apps/demo-setup/`) is the second app this repository owns, and the one written to answer a
question rather than to fill a hole: **how does a customer extend Forge?** It exists to SHOW customers that
they can write apps freely — the platform's main form of extension — through the simplest visible example
there is: one logo turning into another.

It declares **three MARK blocks — one per place the SHOP WINDOW shows a name**: the header bar
(`storefront:header.brand`), the mobile drawer (`header.drawer_brand`) and the footer's brand column
(`footer.brand`). Each is placed and configured on its own in Compose; each draws either a logo from the asset
library or a wordmark whose tail takes the theme's accent, so the SAME three configs make the Outlet look like
the Outlet without a line of code.

★★★ **And a fourth block that is not a mark: `demo_ribbon`, the demonstration notice** — the bar that tells a
visitor nothing here is charged or shipped. It arrived in v0.4 when the gate app was retired (§6.2 of the
runbook), it declares **no `area`** (a notice belongs wherever a store is looked at) and **no `config_schema`**
(a sentence an operator can edit is a sentence an operator can empty).

⛔ **And nothing placed it, which was the defect of 11/09 in another coat.** The block was declared and both
forks could IMPORT it, but the PLACEMENT was a `hook_placement` row somebody wrote in Compose — a row
that survives a deploy and does **not** survive a reset, and this box resets itself. Since v0.4/F5
`seed/demo-setup.json` declares it in `storefront:footer.end` for every store this box keeps **on the street**,
so a birth from zero writes it with no gesture of hand. `bin/ribbon-at-birth.guard.mjs` is what holds that on a
laptop where no box is running: it derives the block (the only one of this app with no `config_schema`) and the
stores (the kernel's own servability rule, `bin/servable.mjs`), and types neither a component nor a handle. The
counter is the exclusion, by its `status: "private"` and not by its name — the vitrine 404s it, and `totem/`
carries the same sentence by hand.

⛔⛔ **AND «both forks were WIRED TO DRAW IT» IS WHAT THAT PARAGRAPH SAID UNTIL v0.4/F6 — false of one of the
two, and it cost this box a shop.** Reaching an app (the `file:../apps/demo-setup` dependency,
`transpilePackages`, the tracing root, the generated registry) is not the same fact as publishing the **slot**
its block is placed in. `storefront-coffee` had all four and its own chrome, `CoffeeChrome`, published no
`footer.end` at all — so with the placement made, enabled and answered by the port on all three shops, the
shoe shop and the Outlet drew the bar and **the café did not**. Measured on the deployed box, 18/09; in the
database that store carried one placement row where its siblings carried four. ★ **v0.4/F6** publishes the slot
in the fork's own footer, in the place `FooterDefault` publishes it, and adds the fence that was missing:
`bin/fork-slot-reach.guard.mjs` compares what this box's declarations POINT AT against what each of its forks
really DRAWS, per shop, and reddens naming the pair. `bin/front-app-reach.guard.mjs` grades the other half and
was correctly green the whole time — which is exactly why nothing said anything.

★ **MZ-9 — and the opposite half: the fork no longer OFFERS what it does not draw.** Its registry used to
aggregate the kit's `headerManifest`/`footerManifest` — eleven chrome slots — while `CoffeeChrome` draws one, so
the café's `GET /api/slots` (which Compose asks since the product's CS-1, #668) offered ten places no shelf page
has. The fork now declares its own chrome (`storefront-coffee/src/components/coffee/coffee-chrome.manifest.ts`,
just `footer.end`); the kit's chrome stays *known* to `<Slot>` because the `/ui-storefront` gallery renders it,
and is not *published*. To publish another chrome slot, mount it in `CoffeeChrome` **and** name it in that
manifest — `CoffeeChrome.slots.guard.test.ts` is red for either half alone. ⚠️ The route still lists the
`header.*`/`footer.*` the **checkout** draws on `/checkout*` of the same hostname (`SIBLING_SLOTS`, generated
from the release); a block placed there reaches the checkout pages, not the shelf.

⛔ **The login box (`account.brand`) is NOT one of them, and the line is the DEPLOYABLE (trava 4).** That
screen is the **checkout**'s — hosted by us, forked by nobody — so a mark there has to be configurable
*without* a fork, which makes it a capability of the **product**: the OOTB `chrome` app carries it from pk28
on. The **vitrine** is the opposite, a deployable the customer forks and makes theirs, so identity there may
live in an app of their own. Hence **N blocks in N places rather than one block for all**: these three are the
storefront's, and the login box is the checkout's. ⚠️ The slot did not move; only this
app's block did — and `seed/chrome.json` will not place the product's replacement until a kernel image baked
from that slice is pinned, because `composition.place` refuses a component the installed manifest does not
declare and would fail the birth rather than skip a mark.

**Why one per place and not one for all.** Until pk26 the mark was a single block of the OOTB `chrome` app,
read in four renders — so an operator dragged one row in Compose and changed four places, and the board could
not say which — **a Compose board that configures something without knowing where it will show up makes no
sense**. Forge gave each place its own slot, and the vitrine's mark left the product: **a logo is
CONTENT**, and the product ships slots with a bare default while whoever wants a mark writes the block. ⛔ The
kernel already required it — `placement: 'single'` is enforced per *(store, app, component)*, so one component
cannot fill two slots.

**And it says the shop's own tagline.** `footer.brand`'s Forge fallback cedes its node as a UNIT — the
wordmark AND *"Leve. Inteligente. Sua."* — deliberately, because that sentence is Forge's. So a shop that
places a mark there LOSES the sentence; the `footer_brand` block carries a `tagline` field, and the two shoe
shops now say that line **because they configured it**. That is the half worth showing a customer.

It has **no admin page, no scope and no table**: there is no path from a page to the vitrine's mark (the only
access is the slot, and the shops that wear it run the vanilla storefront image, unforked), so a page would
either mirror what the seed writes or invite a visitor to edit what the weekly reset erases. Page administers,
block renders.

Data and reasons: `seed/demo-setup.json` (declaration) · `seed/demo-setup.mjs` (the hand, shared with
`seed/chrome.mjs` through `seed/blocks.mjs`) · `docs/capabilities/demo-setup.md` · the app's own README.

## 4c. The counter's payment app — this box's own payment DRIVER

`payment-pos` (`apps/payment-pos/`) is the third app this repository owns, and the first that is not a
screen. It serves the totem's two ways to pay: the card machine (`card`, settled the moment the kernel is
told, because the machine already took the money) and the totem's PIX QR (`pix`, which waits for a scan).

**It exists instead of a config change on `payment-reference` for two measured reasons**, both the reference
app's own: that app's PIX mode is UNIVERSAL config, so auto-approving for the counter would also settle the
coffee store's PIX (the live "aguardando pagamento" the demo exists to show), and its settlement door needs a
`provider_ref` its own `initiate` never returns. `payment-pos` returns the ref inside its own `next_action`,
which is the whole difference, and it cost zero kernel.

It reaches the image exactly like `demo-setup`: `instanceApps` in `composition.json`, staged into the build
context by `bin/bake.sh` (the oven's `apps` context), and the image it composes is stamped not offerable.

The capability page is `docs/capabilities/payment-pos.md`; the field-level contract is the app's own README.

⚠️ **IT OPENS A PUBLIC, UNAUTHENTICATED DOOR THAT APPROVES A PAYMENT** — the totem's "tap the QR to simulate
the scan" is a `POST /webhooks/payment/<store>/payment-pos` with no auth. It is acceptable only because this
app is never offered to anybody. What holds it is the ref being opaque plus two refusals that belong to the
KERNEL (a ref naming no attempt; a second settlement of the same intent). The app's README names all three
and says why an app-side copy of the kernel's two would be worse than none.

⚠️ **INSTALLING IT OFFERS IT IN EVERY STORE OF THIS TENANT, and nothing can scope it.** Installation is per
tenant by construction — `extension_installation` has a unique index on `(extension_id, tenant_id)`
(`system/0008`) — and a payment provider is offered straight from the installation, never from a per-store
placement. So `read.payment_methods` lists it for the coffee store and the Outlet too; the checkout's
provider chooser filters only by method; and `active: false`, the one lever that removes it, is tenant-wide
config, so it would switch the counter off as well.

**Measured on this box: no payment provider is installed at all today** (`read.payment_methods` answers
`{"methods":[],"providers":[]}` for every store). So installing `payment-pos` does not add one option among
several — it becomes the tenant's ONLY provider for `pix` and `card`, with no chooser rendered, and its
`card` settles instantly and free. This is a known property of this box, not a defect of the app, and no
change inside this repository can fix it: a per-store offer gate would be a kernel change. The mitigation
that does exist is the name: the app is called after a PLACE ("Pagar no balcão"), so that seeing it in the
coffee store's checkout reads as a misconfiguration and never as a legitimate option.

★ **v0.3.3 — THE OFFER IS PER STORE NOW, AND THE CAFÉ WITHHOLDS IT.** The install is still per tenant; what
v0.3.3 added is one offer row per (store, app) — `payment.offer.set`, the ficha's "Offered per store". A store
with no row offers every installed payment app, as before; a withheld app is not listed by
`read.payment_methods` there, and `checkout.place_order` / `payment.initiate` refuse it (`payment_not_offered`).
`seed/coffee.mjs` writes the café's row right after it installs the app (`WITHHELD_HERE`), and none for the
counter, which keeps offering it to the totem. `seed/payments.test.mjs` holds both halves and the order (the
kernel refuses an offer for an app not installed). The live proof order (`placeOneOrder`, `seed/commerce.mjs`)
picks the first OFFERED provider and a method that provider serves, so it never pairs a method with an app
that cannot charge it.

## 4d. The counter's totem — and why this box runs SIX images, not four

The demo instance is **six images**, and only four of them are the product:

| image | whose | how it gets here |
|---|---|---|
| `storefront` · `checkout` | **the product's recipe**, baked with this box's list | `bin/bake.sh`, pinned BY DIGEST in `forge.lock` |
| `kernel` · `admin` | **the product's release**, as published (KP-D1, KP-D2) | copied from the Release's `forge.lock` by `bin/bake.sh` (`origin: "release"`), pulled with a 1-hour token; our apps reach the kernel MOUNTED (`extensions/`, §1) |
| `storefront-coffee` | **ours** | `bin/bake.sh` (the fork's own build), pinned BY DIGEST in `forge.lock` |
| `totem` | **ours** | `bin/bake.sh` (the fork's own build), pinned BY DIGEST in `forge.lock` |

**The totem is the fourth posture of the customisation table, and it is the one worth understanding.** It is
not a forked vitrine plus a forked checkout: it is ONE Next app of the client's own (`totem/`) answering
**every path of the counter's host** — the menu, the bag, the identification, the payment and the order
number, all of it — while talking to the same kernel through the same public port as everything else. Not
every extra experience is a fork of ours; it can be **one more image**.

★ **Since v032/C all six are in `forge.lock`.** The two OURS used to stay out because the script that wrote the
lock (`bin/build-local.sh`) rebuilt it from a fixed four-image template and would have deleted a fifth key;
`bin/bake.sh` writes all six, so the forks are pinned by digest like the rest and travel by pull, never by a
`:local` tag. `totem/src/lock-provenance.test.ts` holds it.

### Bringing the counter up

The image is in `forge.lock` like the other five — the Dockerfile is thin on purpose (it copies the build
`bin/bake.sh` ran, it does not run one), exactly like the vitrine's:

```bash
OVEN_IMAGE=<oven stamped with the release> bash bin/bake-local.sh   # or adopt the lock of a bake.yml run (§1, "Without GCP")
source ./env-source.sh && source bin/images-from-lock.sh
docker compose up -d totem
```

Then set, in `.env` (the full block with its reasons is in `.env.example`):

```dotenv
FORGE_TOTEM_STORE_ID=sto_…          # what the process sends to the port
FORGE_TOTEM_STORE_HANDLE=balcao     # what a HUMAN reads to know which shop that id is
FORGE_TOTEM_HTTP_PORT=8203          # the bench port; the site `:82` in caddy/Caddyfile.local
FORGE_TOTEM_DOMAIN=                 # the counter's hostname in a deployment (caddy/Caddyfile)
FORGE_TOTEM_IDLE_SECONDS=90         # how long before the screen resets between customers
```

⚠️ **The store takes TWO variables and that is not redundancy.** The public read face produces a store id from
a HOST and from nothing else; the only capability that returns a `handle` lives on the internal face, behind
the admin service token — which this app deliberately does not hold, because no other front on this box holds
one and a kiosk is a poor place to start. So the id is what the process uses and the handle is what makes that
id reviewable by a person. The app refuses to boot if either is missing, or if the handle was pasted into the
id slot.

### Testing the counter by hand

Open **http://localhost:8203** (the bench) — you should land on "Toque para começar".

1. **Touch anywhere.** The attract screen lifts and the menu appears: four bands (Cafés · Especiais da casa ·
   Comidas · Pra levar), a fixed rail on the left, big finger-sized cards.
2. **Tap a drink with milk** — a Cappuccino or a Latte. The modal opens on the cheapest variant. Choose a size
   and a milk: **two taps, fat buttons, never a dropdown**. The price beside "Adicionar" is the SKU's, and the
   "+ R$ …" beside an option is the difference between two real SKU prices, never a surcharge table.
3. **Tap a coffee from "Pra levar"** — one of the six the online shop already sells. ⚠️ **Check its price
   against the coffee store's** (`/s/cafe` on the bench edge): it is the same SKU, so it is the same number,
   read live. If they ever differ, something re-registered a product that should only have been published.
4. **Revisar pedido → CUPOM → `PRIMEIROCAFE`** on the on-screen keyboard → "Adicionar cupom". The discount
   line and the total are the kernel's own; the counter never multiplies by 0.9.
5. **Ir para o pagamento → type a name** (only a name — a person at a counter has no e-mail to give and must
   not be asked for one) → **choose Pix or Cartão**.
   · **Pix**: the QR appears; **touch it** to simulate the scan.
   · **Cartão**: "pague na maquininha", and the machine has already said yes by the time the screen draws.
6. **The confirmation** shows the order number GIANT — that is `order.number`, the kernel's per-store
   sequence, the number the barista will call — plus the name, the summary and "retire no balcão".
7. **Check the order in the admin** (`:8202` — the counter belongs to tenant `forgecafe`), in the counter's store: the buyer's name is the one that was
   typed, and the items are the ones that were chosen.
8. **Now walk away and count.** After `FORGE_TOTEM_IDLE_SECONDS` the screen returns to "Toque para começar"
   **and the bag is empty** — the cart pointer is destroyed on the server, so the next customer starts clean.
   That is the whole difference between a till and a web page, and it is worth testing on purpose. Twenty
   seconds before the end it asks "Você ainda está aí?", and any touch buys the whole window again.
   ⚠️ **Walk away from the PIX QR instead and it must NOT reset**, and that is the other half of the same
   test: by then the order exists in the kernel, and the QR on the glass is the only copy of what can settle
   it. The inactivity clock stops there and the pix's own 15-minute window runs in its place — because
   standing still while paying in the bank app is not the same fact as walking away.
8b. **RELOAD the page while the PIX QR is up** — the one exit from this flow that never reaches the reset.
   The till comes back to "Toque para começar" with a line naming the order and saying it is **still unpaid**,
   and — this is what C5 added — a button: **"Retomar o pagamento do pedido N"**. Tap it and the SAME QR is
   back, with the same order number and the order's own total. Touch it to settle, and the order closes.
   ⚠️ **Nothing was remembered to make that work.** The envelope lives on the payment attempt in the kernel
   and `read.payment` publishes it; the till re-reads instead of holding a live payment in memory, so no
   second charge can exist. Do the same reload after paying with **Cartão** and there is no button at all —
   an order that is already paid must never draw a QR again. And in both cases the next customer can still
   start their own order with the ordinary tap: the notice is a line, never a wall.

9. **Turn on "reduce motion"** in the operating system and reload. Every animation stops. A public screen is
   the one place a person cannot walk away from motion they did not ask for.

⚠️ **What a busy counter runs into, and it is a property of the platform rather than of this app.**
`cart.set_buyer` and `cart.apply_coupon` are oracle-class faces capped at **ten a minute per store + IP**
(`ORACLE_IP_CAP`), and one totem is one address — so the counter's ceiling is ten identified orders a minute,
shared with any other caller of that store that does not forward an address. Measured on the bench: the
eleventh call answers `429` with `Retry-After: 60`, and the bucket really is shared (five calls on one cart
plus five on another refuse the eleventh). The screen therefore sends the buyer **at most once per cart**,
asking the kernel rather than remembering, and turns the refusal into a sentence with the port's own number in
it. Nobody taps ten orders a minute by hand, so the demo never meets this — but a real counter would.

---

## 5. Upgrading

Edit `forge.lock`, migrate, `up`. There is no merge in it — the apps and themes here keep working across
versions because they compile against a frozen contract.

★★ **The proof that this repository ADOPTS a release is the strict run, against that release:**

```bash
npm ci && (cd storefront-coffee && npm ci) && (cd totem && npm ci)
env -u FORGE_MONOREPO FORGE_STRICT_CHECKS=1 bash bin/test.sh    # must end "NOT CHECKED 0", rc 0
```

⛔ **Not the plain run.** Measured on the v0.3.3 adoption (2026-10-20): the plain `bin/test.sh` ended `fail 0`
with 42 NOT CHECKED, and three of those 42 were `bin/app-manifest.mjs` unable to read a single v0.3.3 manifest
(`CHECKOUT_HEADER_PARTS is not defined` — the block parts v0.3.3 imports from `./parts`). Strict, a rule that
cannot run is a red, and `bin/app-manifest.test.mjs` grades every product app the lock composes one by one. The
release tree comes from the oven or the tag's archive (§1), so `gh` access to the product is all it needs.

```bash
$EDITOR forge.lock
source ./env-source.sh
docker compose run --rm kernel node dist/migrate.js
docker compose up -d
```

Rolling back the code is putting the previous digests back. **Rolling back the data is not a thing** —
migrations are forward-only. Snapshot the database before a version bump; that is the undo.

## 6. Backups

The database is everything, and `FORGE_VAULT_KEY` is what makes a restore readable — without it a restored
box has payment and ERP credentials it cannot decrypt. On this bench the database is a compose volume and
the demo is rebuildable on purpose; the day it holds something real, the `postgres` service comes out of
`compose.yml` and `DATABASE_URL` points at a managed instance. That is eleven lines and one variable.

## 7. Deploying it to a box that is not this laptop

Everything above brings this instance up **on a bench**. `bin/deploy.sh <env>` brings the same instance up on
a **host** — one of the two VMs this demo owns — and the point of it is that almost nothing is different.

```bash
bash bin/deploy.sh stag --plan     # say everything it would do, touch nothing
bash bin/deploy.sh stag            # do it
bash bin/deploy.sh prod            # the same lock, after staging has proved it
```

### ★ There is no second compose, and that is the whole claim

`compose.yml` and `compose.override.yml` ARE the deployment stack. Every bench-ism in them is a **variable**
rather than a line: `FORGE_CADDYFILE` chooses the edge (the production one is the default), `FORGE_BENCH_BIND`
chooses the interface, and the mail collector carries `profiles: ['bench-mailbox']` so a deployment never
creates it. What a deployment changes is the `.env`, which is why `deploy/` holds `.env` fragments and not a
compose file:

| file | what it states |
|---|---|
| `deploy/box.env` | true of every deployed box of this instance — the edge, the interface, the mounts, the shut doors |
| `deploy/stag.env` · `deploy/prod.env` | what differs — the host, the six hostnames, the bucket |
| the box's own `.env` | **carried across untouched**: whatever a birth wrote there (store ids, host maps, sibling lists) |

That third row is the rule and it is mechanical: a key the two `deploy/` files **declare** is written by the
deploy; a key only the box has is left alone. Nothing types a list of "derived keys", because a typed list is
the list that is missing the key the next slice adds.

### What the deploy does, in order

1. **The fence.** `forge-lock-provenance` (the product's) compares this box's composition list against the
   provenance `forge.lock` states per image. A surface pinned as `release` that has to compile an app of this
   box is a refusal — **before anything reaches the host**, because a deploy that asked afterwards would leave
   that host half one version and half another. There is no way to skip it.
2. **The pin.** `bin/images-from-lock.sh`, which refuses a tag.
3. **The host.** ssh, `docker compose`, and `.secrets` — by NAME. Secrets are minted on the box and never
   travel; this script does not read, send or print one.
4. **The box.** The compose files, the lock, `env-source.sh`, the production Caddyfile, the mounts. The
   bench's edge (`Caddyfile.local`), its extra folder and its mail certificates deliberately do not travel.
5. **The images.** A ref that names a **registry** is pulled by the host; a ref that names none — which is
   what this instance's pre-release lock carries — is carried over the same ssh connection. The digest is
   asserted on both ends, so the tag is only ever a handle for finding the bytes.
6. **Migrate, then up.** One-shot, never a boot hook, exactly as the model says.
7. **The mounts.** Every bind mount the running containers really have (`docker inspect`, not a list) is
   compared on the box: a file by **content** (`docker exec … cat`, never `docker cp`), a directory by inode and
   entries. A service that serves something other than what step 4 delivered is recreated
   (`up -d --force-recreate --no-deps`), only that one, and the deploy prints which and why; a deploy that
   changed no config recreates nothing. **Why it exists:** `tar -x` gives every delivered file a new inode, a
   bind-mounted file pins the old one, and `up -d` does not recreate an unchanged service — on 2026-10-19 the
   staging edge kept serving a Caddyfile a week old after a green deploy (host `grep -c forge_noindex` → 7,
   container → 0). `caddy reload` does not fix that; only a recreate does. By hand on a box:
   `docker compose up -d --force-recreate --no-deps caddy`. The rule is `box_refresh_stale_mounts` in
   `bin/remote-box.sh`, graded with real containers by `bin/stale-mounts.guard.mjs`.
8. **The verdict.** The six faces, probed from OUTSIDE the box — DNS, certificate and the edge's choice of
   container are three things a `curl` on the host proves none of.

### ⛔⛔ A deploy is not a birth — and that is why they are two files

A box that has never been seeded has no stores, and `compose.override.yml` **demands** the counter's store id
(`FORGE_TOTEM_STORE_ID:?`) — a ULID that only the seed can mint. So on a virgin host the deploy brings up the
PRODUCT stack and says so, and the café and the counter answer `502` until a birth gives them their stores.

**The separation is not tidiness, it is the shop.** A deploy runs on every adoption of a pin, and seeding is
reset+seed by nature: `bin/seed.mjs` rewrites the settings every screen inherits, `dist/seed-history.js`
either rebuilds a past or refuses one, `seed-box.mjs` re-applies what `seed/box.json` declares over whatever
the live box has since become. ⇒ **if a deploy seeded, every version bump would overwrite the shop.** So the
birth has a file of its own, and `--birth` is the only path from one to the other — a flag that has to be
typed, never an inference from "the box looks empty". `bin/birth-remote.guard.mjs` proves the negative: a
deploy without the flag, against a box that HOLDS data, reaches no gesture that writes.

## 7b. Being born on a box that is not this laptop

```bash
bash bin/birth-remote.sh stag --plan      # the roteiro of the steps; touches nothing
bash bin/birth-remote.sh stag             # be born
bash bin/birth-remote.sh stag --no-warm   # the same without step 14 (warmth REPORTS, it never grades)
bash bin/birth-remote.sh stag --again     # converge over a box that HOLDS a birth — read the refusal first
bash bin/birth-remote.sh stag --data-only # step 12 alone (verify-seed + verify-content) on a box already standing; reads only
bash bin/birth-remote.sh stag --home-only # new banners or shelves on a box already standing: no rebirth, no downtime, no order lost
bash bin/deploy.sh stag --birth           # deliver, bring up AND be born, in one gesture

# ★ REBORN FROM ZERO — one sequence, and no `--again` in it:
bash bin/box-down.sh --env stag && bash bin/deploy.sh stag --birth
```

It crosses **the same fifteen steps** `bin/box-up.sh` does, by two vehicles:

- the one-shots that are entrypoints of the kernel **image** (`migrate`, `provision-ref`,
  `admin-platform-token`, `bulk-read-token`, `seed-demo`, `seed-history`) cross by `remote_compose` — the ssh
  `bin/deploy.sh` already used, which now has one author in `bin/remote-box.sh`;
- everything else is a `bin/*.mjs` of this repository that takes `--api <origin>` and a credential, so it runs
  **here**, on the operator's node, against the box's public origin over https. That is not a new posture — it
  is what `--api` has always meant — and it is why **the box needs no node of its own** (measured 2026-09-16:
  `forge-demo-stag` has none).

A guard pins the two step lists to each other. A step the bench birth gains and this one does not is a step a
deployed box silently never gets, and nothing else in this repository would say so, because the two never run
on the same machine.

### ★★ Six hostnames instead of one, and where each half comes from

The bench is ONE host with six PORTS; a deployed box is SIX HOSTNAMES. `bin/deployed-faces.mjs` joins the two
halves that already exist: `seed/box.json` says which **variable** carries each face (`domain.env` on a store,
`admin_domain.env` on a tenant) and `deploy/<env>.env` says what that variable is **worth** on this box. So a
fifth store that grows a `domain` block arrives with no edit, and a third environment is one more file.

⇒ **Each shop claims its OWN hostname** in the kernel's directory (step 6b), rather than one store claiming
the box. A face this environment has no address for is a **refusal before any write**: its site block in
`caddy/Caddyfile` would stay on its `.unset.localhost` sentinel, five faces would serve, and one shop would
simply not be on the internet with nothing in any log.

⚠️ **The counter is the exception and the declaration is what says so.** `seed/box.json` carries
`directory: false` on it: the edge serves `totem.…`, and the store's `host` column stays null — because that
column is also what mints the «Acompanhar o pedido» button on every counter receipt, and pointing it at the
totem's own 404 is the defect `bin/prove-doors.mjs` asserts the negative of.

### ⛔ Step 3c is SKIPPED here, declared, with the reason

On a deployed box the café is routed by **hostname**: `caddy/Caddyfile` already has a site block for
`{$FORGE_CAFE_DOMAIN}` that falls through to `storefront-coffee`. The fragment step 3c writes on the bench is
read only by `caddy/Caddyfile.local`, and the production Caddyfile imports `extra/*.caddy` at TOP level where
a file must be a SITE BLOCK — which is how `caddy validate` once answered `parsed 'handle' as a site address`,
not a broken extra host but a **dead edge**. The half of that step that is about the box (writing
`FORGE_COFFEE_STORE_ID`, which the fork keys its own institutional pages on) still runs.

### ⛔ A step that fails INTERRUPTS the birth

There is no warn-and-continue: a box is never handed over half seeded. Measured on the first run against the
staging VM — step 5 refused (`no such service: totem: disabled`) and the run stopped there, with nothing
after it attempted.

### ⛔ And a box that has already been born refuses a second birth

The question starts at the birth's own record — step 3 files `forge-operator-token` into the box's `.secrets`
— and is answered by the box's STATE: whether the kernel's directory claims any face this box declares
(`read.admin.by_host` / `read.store.by_host`, which step 3 and step 6b write; `bin/born-here.mjs`). A box
whose directory claims one is refused, and `--again` is the way past it: every step converges rather than
wipes, so it is not a deletion to confirm; what it IS, is the settings, the assortments, the promotions and
the freight this repository DECLARES being re-applied over whatever the live box has since become. A box
whose directory could not be ASKED is refused too — not knowing is never «empty».

⚠️ **Neither the token nor the volume is the state, and both were once read as if they were.** `box-down
--env` keeps `.secrets` (identity, not state), and `deploy.sh` runs `compose up` + `migrate`, which creates
an EMPTY `pgdata` again. Measured on the rehearsal of 2026-10-09: `box-down` → `deploy` → `birth-remote` was
refused as «a live box» over a database with no tenant in it, and the documented rebirth needed `--again`.

### ★ Reborn from zero: one sequence

```bash
bash bin/box-down.sh --env stag && bash bin/deploy.sh stag --birth
```

`box-down --env` destroys the state volumes on the host and keeps identity and cache (the certificates, the
ACME account, `.secrets`, the photo cache); `deploy.sh --birth` delivers, brings the box up on an empty
database and hands over to `birth-remote.sh`, which reads the empty directory as a rebirth and says so. No
`--again`: that flag is for converging over a box somebody is using, and a refusal that is false on the
common path trains everybody to type past it.

### The host first

```bash
ssh root@<host> 'bash -s' < bin/provision-host.sh
```

Docker from Docker's own repository, log rotation, swap, key-only ssh, unattended security patches — and
nothing about this box. It is idempotent and it refuses rather than half-succeeds.
