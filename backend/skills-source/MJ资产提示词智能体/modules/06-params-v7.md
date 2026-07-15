# Midjourney V7 — Parameter Reference (first-class, not default)

**As-of date:** 2026-06-13
**Status:** default 2025-04-03 → 2026-06-10; now selectable but **not default**. **Select with `--v 7`.**
**Pick V7 when:** you need **subject/character lock** (`--oref`), **Draft Mode** (`--draft`), or `--q` quality control. Otherwise prefer V8.1.

**Confidence legend:** `[C]` official · `[S]` secondary · `[L]` low-confidence — verify in-app.
**Maintenance rule:** edit this file + bump As-of date + `CHANGELOG.md`. Do not change the core behavioral contract for a parameter-only update.

> Load this file **plus** `04-params-shared.md` whenever V7 parameter advice is needed. Cite only flags that appear in these two files and never write flags into the prompt body (see `00-core-contract.md`). **Tell the user to select V7 in-app** so they don't silently render on V8.1.

---

## V7-only parameters

| Param | Range / Values | Default | Conf | Push which way | Notes / interactions |
|---|---|---|---|---|---|
| `--oref` (Omni Reference) | one image URL/upload | — | `[C]` | put a **specific** person / object / creature into the image | The V7 successor to character reference. Handles characters **and** objects/props. One reference per generation. Auto-forces V7. Costs ~2× GPU. **Incompatible with** Fast/Draft/Conversational modes, `--q 4`, Vary Region, Pan, Zoom Out `[S]`. |
| `--ow` (Omni Weight) | `1`–`1000` | `100` | `[C]` | ↑ = stronger likeness lock | `[S]` bands: 25–50 = re-style the character (photo→anime); ~100 = balanced; 200–400 = strong face/clothing likeness (most popular); 400+ = max fidelity. Keep **below ~400 unless `--stylize` is very high**, or output gets unpredictable. |
| `--draft` (Draft Mode) | flag | off | `[C]` | fast rough iteration | ~10× faster, ~half GPU cost. "Enhance" to finalize. V7-only. Not compatible with Omni Reference. |
| `--q` / `--quality` | `1`, `2`, `4` (no `3` → snaps to `4`) | `1` | `[C]` | ↑ = more GPU/detail on the first grid | `--q 4` is **not compatible with Omni Reference**. (V8.1 has no `--q` — uses `--hd`/`--sd`.) |

## Deprecated — never emit

| Flag | Status | Replacement |
|---|---|---|
| `--cref` / `--cw` | `[C]` **deprecated for V7+** — official docs say "use Omni Reference instead" | `--oref` + `--ow` |

## Shared params worth a V7 note

| Param | V7 behavior |
|---|---|
| `--stylize` / `--s` | `[L]` recalibrated higher than V6 (v6 `--s 100` ≈ v7 `--s 300–400`). If an old V6 prompt looks flat, raise stylize or add `--exp 10–25`. |
| `--sw` / `--sv` | `[C]` V7 sref default `--sv 6`; `--sv 4` revives old codes. `--sw` impacts numeric codes more than image refs `[S]`. |
| `--exp` | `[L]` present on V7; range disputed; keep small (≤25–50) or it overrides params. Verify in-app. |
| `::` multi-prompt weighting | `[L]` not officially documented for V7. Use `--no` for negatives. |

## Consistency strategy on V7 (guidance)

- **Same character across scenes:** `--oref <url> --ow 200–400` + keep **identical** wardrobe/hair wording every prompt + reuse the same `--sref` + lock `--seed`.
- **Re-style an existing character** (e.g. photo → illustration): same `--oref` but drop `--ow` to 25–50.
