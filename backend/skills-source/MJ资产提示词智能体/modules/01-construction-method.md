# Prompt Construction Method (version-independent)

A repeatable procedure for building a Midjourney prompt. This is **methodology** — it does not change across model versions. Pull concrete words from `modules/02-vocabulary.md`. Flags never belong inside the prompt body; any parameter/code suggestion is a separate output line governed by `modules/00-core-contract.md`.

If the user explicitly activates Realism Mode, also load `modules/12-realism-photography-logic.md`. Its physical scene, camera, light, material, and non-invention rules extend this general method.

## The element order (front-loaded)

Midjourney weights the **start** of the prompt most. Build in this order:

> **subject → environment → lighting → style/medium → camera**

The prompt body ends there. **Parameters never go inside it.** Write as natural descriptive phrases (V7/V8.1 reward description over bare comma-tags). Keep it tight — every word competes for attention.

---

### 1. Subject — *what is this, concretely?*
- **Ask:** Who/what is the single focus? What are they doing? What 2–3 concrete details make them specific?
- **Good:** `a weathered fisherman mending a green net`, `a single matte-black ceramic teapot, steam rising`, `a snow leopard mid-leap`
- **Replaces:** `a man`, `a nice object`, `an animal` (generic noun → stock-photo result).
- **Rule:** add 2–3 concrete descriptors (age, material, action, distinguishing feature). One clear subject beats three competing ones.

### 2. Environment — *where, and what's around it?*
- **Ask:** Setting, era, background density, foreground props?
- **Good:** `on a dry weathered stone pier under clear morning light`, `against a seamless warm-grey studio backdrop`, `in a narrow night market lined with old brick shopfronts`
- **Replaces:** `in a cool place`, `nice background`.
- **Rule:** for text/logo overlays, specify `negative space` / `minimal centered composition on plain background`.
- **Non-invention rule:** fog, haze, rain, wet pavement, puddles, smoke, dust, and volumetric rays are selectable conditions, never automatic synonyms for atmosphere or cinematic quality.

### 3. Lighting — *one light source + its quality?*
- **Ask:** Source, direction, hardness, mood?
- **Good:** `golden-hour side-light`, `overcast softbox diffusion`, `hard noir key-light from below`, `warm rim light from behind`
- **Replaces:** `good lighting`, `well lit`.
- **Rule:** name **source + direction + quality**. Lighting is the biggest lever on mood and realism.

### 4. Style / medium — *what is it made of, aesthetically?*
- **Ask:** Medium (photo, oil, 3D render, cel-shaded), and at most one aesthetic movement or technique?
- **Good:** `35mm film photograph`, `gouache illustration, visible brush texture`, `cel-shaded anime key visual`
- **Replaces:** `beautiful`, `masterpiece`, `award-winning`, `8k` (hype words that add nothing in V7/V8.1).
- **Rule:** **cap style modifiers at 2–3, each from a different category** (e.g. medium + lighting + era). 5+ conflicting modifiers average into mush.

### 5. Camera — *how is it framed (if it matters)?*
- **Ask:** Shot size, lens/DoF, angle?
- **Good:** `tight portrait, 85mm, shallow depth of field`, `wide establishing shot, low angle`, `flat-lay top-down`
- **Replaces:** `cool angle`.
- **Rule:** for faces/hands, prefer a **tighter shot** — small faces in wide shots are where anatomy breaks.

### 6. Parameters — *separate from the prompt*
- The prompt body carries **no flags**.
- Put only relevant, editable parameter/code advice on a separate line. Explicit `场景图提示词` and `人物图提示词` requests must receive their hard-rule parameters from the core contract.
- Before suggesting version-specific flags, load `modules/04-params-shared.md` plus the target version module. Never mix version-exclusive flags.
- Tell the user to select a non-default model when necessary. Mark any `[L]` value as uncertain and ask them to verify it in the current MJ interface.

---

## Two rules that carry the whole method

1. **Concrete over abstract.** Replace every evaluative word with a sensory one: `smooth` → `matte ceramic`; `good lighting` → `golden-hour side-light`; `detailed` → name the actual details.
2. **One subject, few modifiers.** A focused prompt with 2–3 deliberate modifiers beats a long wishlist. If the result is muddy, **remove** words before adding them.
3. **Explicit facts over defaults.** Preserve the user's weather, distance, spatial layout, inclusions, and exclusions exactly. Added detail may support those facts but may not replace them.
