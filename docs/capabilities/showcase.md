# The showcase curation — who applies `seed/dataset/showcase.json`, and the net that says it arrived

**What this box can do that it could not before:** **prove on the box** that the buy-together curation was
applied, not only that its handles are published. `bin/verify-content.mjs` (step 12) now reads the
`recommendations` app's own pairs and goes red, naming the pair, when a hand-made pair or a pairing rule left
no row behind.

---

## What the file holds

`seed/dataset/showcase.json` is this instance's shop-window curation, and only that:

- `reviews` — handle → review volume: which products are the heroes of the shoe store;
- `pairs` — the hand-made "Compre junto" pairs, `base → paired` with a display `position`;
- `pairing.rules` — the buy-together generator's rules: a base whose category matches `when` is given a
  partner drawn from the categories `with` matches (`seed` salts the draw).

## Who applies it on Forge v0.3.4 (the pinned release)

**Not a script of this repository.** The platform's one-shot (`dist/seed-demo.js`, step 9 of `bin/box-up.sh`
and of `bin/birth-remote.sh`) runs the `seed_demo` action of `reviews` and of `recommendations`, and on
v0.3.4 the kernel hands both actions this dataset's `showcase.json` (mounted read-only at `/app/seed-dataset`
by `compose.yml`). Both create only what is absent, so a re-seed duplicates nothing, and both refuse a curated
handle the catalogue does not hold, by name. `seed/commerce.mjs` presses the reviews button once more for the
shoe stores; that second press is a no-op.

## Why the net exists

From the next Forge line on, an app's `seed_demo` brings its **own** generic example and nothing injects an
instance's curation into it. On that release this file has no reader unless this box gives it one. The
adoption therefore has to move the reading here (the pairs through the app's `pairing_create` action, the
review volumes through a review door the box drives itself), and this check is what makes forgetting it
visible:

| line in `demo-coherence.e2e` | red when |
|---|---|
| every curated buy-together pair is on the box | a `pairs` entry has no `base → paired` row in the app (direction counts) |
| every pairing rule drew pairs on the box | no pair whose base is not hand-made obeys a rule's `when ⇒ with` |

The read is the same neutral control read the review line already uses: `read.internal.extension_records`
with `extension=recommendations&model=pairing`. A model the app stops declaring answers an empty page, which
these lines read as "no pair", so a renamed model is red too, never green.

Proof: `node --test bin/verify-content.test.mjs` (sabotages 3b to 3e: no pair at all, one pair missing, one
pair reversed, the drawn pairs gone while the hand-made ones stay).
