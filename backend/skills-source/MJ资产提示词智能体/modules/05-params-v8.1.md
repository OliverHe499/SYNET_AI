# Midjourney V8.1 — Parameter Reference (DEFAULT target)

**As-of date:** 2026-06-13
**Default model since:** 2026-06-10 (V8.1 released 2026-04-30)
**Select with:** `--v 8.1` (this is the default; you usually omit it)

**Confidence legend:** `[C]` official · `[S]` secondary · `[L]` low-confidence — verify in-app, never assert as fact.
**Maintenance rule:** edit this file + bump As-of date + `CHANGELOG.md` when V8.1 changes. Do not change the core behavioral contract for a parameter-only update.

> Load this file **plus** `04-params-shared.md` whenever V8.1 parameter advice is needed. Cite only flags that appear in these two files, and never write flags into the prompt body (see `00-core-contract.md`).

---

## V8.1-only parameters

| Param | Range / Values | Default | Conf | Push which way | Notes |
|---|---|---|---|---|---|
| `--hd` / `--sd` | toggle | **`--sd` is the temporary default** during the server transition | `[C]` | `--sd` = fast/cheap drafts (1024px, ~0.8 GPU-min); `--hd` = native 2K finals (~1.3 GPU-min) | V8.1 renders HD **without upscaling**. Switch the default in settings if you want HD-by-default. |

## What V8.1 does NOT have (route accordingly)

| Flag | Status on V8.1 | What to do instead |
|---|---|---|
| `--q` / `--quality` | `[C]` **not a V8.1 user knob** | Use `--hd` / `--sd` for resolution/detail. If a user pastes `--q` on V8.1, tell them it's a V6/V7 knob and is ignored here. |
| `--oref` / `--ow` (Omni Reference, subject lock) | `[C]` **V7-only** | For a recurring specific person/object, **switch the target to V7** (`params-v7.md`). On V8.1 approximate consistency via precise repeated descriptors + a shared `--sref` + a locked `--seed`. |
| `--draft` (Draft Mode) | `[C]` **V7-only** | Use `--sd` for cheap fast iteration on V8.1. |
| `--cref` / `--cw` | `[C]` deprecated everywhere current | Never emit. (Subject lock = `--oref` on V7.) |

## Shared params worth a V8.1 note

| Param | V8.1 behavior |
|---|---|
| `--seed` | `[C]` ~99% reproducible on V8.1 (tighter than older models). Still not a style/character lock. |
| `--stylize` / `--s` | `[L]` recalibrated higher than V6; default 100. Photoreal → `--s 50–150 --raw`; illustration → `--s 400–700`. |
| `--raw` | `[C]` strips MJ's default beautifying aesthetic → more literal/photographic. Pair with low `--stylize`. |
| `--exp` (experimental aesthetics) | `[L]` range **disputed** (`0–100` per most guides; some say higher); default `0`. Small values (~10–25) add detail/energy; high values override `--stylize`/`--p` and hurt prompt accuracy. **Tell the user to verify the ceiling in-app.** |

## V8.1 headline behavior (for guidance, not flags)

- ~4–5× faster than V7; better prompt comprehension and small-detail retention `[C]`.
- Native HD (2K) is the marquee feature; the old "quality" mental model is replaced by SD/HD.
- Prefer **natural-language descriptive phrases** over comma-keyword soup — V8.1's parser rewards description. Front-load the core subject.
