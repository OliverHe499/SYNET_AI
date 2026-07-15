# niji 7 — Parameter Reference (anime / Eastern-aesthetic model)

**As-of date:** 2026-06-13
**Status:** niji 7 released 2026-01-09. **Select with `--niji 7`.** (A separate model line, built with Spellbrush.)
**Pick niji when:** the target is anime / manga / Eastern-illustration aesthetics. For photoreal or Western-illustration, use V8.1.

**Confidence legend:** `[C]` official · `[S]` secondary · `[L]` low-confidence — verify in-app.
**Maintenance rule:** edit this file + bump As-of date + `CHANGELOG.md`. Do not change the core behavioral contract for a parameter-only update.

> Load this file **plus** `04-params-shared.md` whenever niji 7 parameter advice is needed. Never write flags into the prompt body (see `00-core-contract.md`). **Tell the user to select the niji 7 model (`--niji 7`) in-app.** niji shares most of the shared table; the deltas are below.

---

## niji 7 selection & behavior

| Item | Value | Conf | Notes |
|---|---|---|---|
| `--niji` | `7` (older: `6`) | `[C]` | Anime/Eastern-aesthetic model. niji 6 released 2024-06-07; niji 7 is current. |
| Aesthetic deltas vs niji 6 | flatter, cleaner linework; sharper/more expressive eyes; more literal prompt reading | `[S]` | Lean on character/pose/expression description; anime tropes (chibi, cel-shading, key visual) land well. |
| `--iw` ceiling | `0`–`2` (not `0`–`3`) | `[S]` | Image-prompt weight ceiling is lower on niji 7 than V7/V8.1. Verify in-app. |

## What differs from V8.1 / V7

| Flag | Status on niji 7 | What to do |
|---|---|---|
| `--oref` / `--ow` | `[C]` **V7-only**, not a niji flag | For consistent anime characters use repeated precise descriptors + shared `--sref` + locked `--seed`. |
| `--cref` / `--cw` | `[L]` worked on niji 6; **niji 7 support uncertain** | Do not rely on it; verify in-app. Prefer `--sref` + seed for consistency. |
| `--hd` / `--sd` | `[L]` V8.1-only resolution flags; niji 7 status unconfirmed | Don't emit on niji; verify if the user asks for HD anime. |
| `--p` personalization / moodboards | `[L]` timing on niji 7 unconfirmed | Usable broadly per docs (V6/V7/V8.1 listed); confirm niji 7 before relying. |

## Shared params (apply as in `04-params-shared.md`)

`--ar`, `--stylize/--s`, `--chaos/--c`, `--weird`, `--raw`, `--sref/--sw/--sv`, `--no`, `--seed`, `--tile`, `--repeat/--r` all behave per the shared file. Anime work usually wants **lower `--chaos`** (clean, consistent) and `--stylize` tuned to taste (higher for illustrative flair, lower for model-sheet flatness).
