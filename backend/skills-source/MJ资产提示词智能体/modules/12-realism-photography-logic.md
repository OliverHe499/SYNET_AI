# Realism Photography Logic

Load this module only when the user explicitly activates Realism Mode, or when diagnosing a realism-specific failure such as plastic materials, fake faces, obvious CG, or physically implausible light.

## 1. Core definition

Realism is not a style-word stack.

> **Realism = specific setting + plausible light + camera logic + spatial relations + material state + lived-in detail + restrained imperfection.**

Words such as `photorealistic`, `cinematic`, `high definition`, `8K`, and `masterpiece` cannot replace those components.

Realism Mode converts the depiction medium only. It must preserve the requested genre, world, mood, design language, and spectacular subject.

## 2. Non-invention rule

Do not add environmental effects merely because they are common in cinematic AI imagery.

Unless the user explicitly requests them, do not introduce:

- rain, post-rain surfaces, puddles, wet pavement, damp earth, dew, humid air, or moist vegetation;
- mist, fog, visible haze, smoke, dust clouds, volumetric rays, or clouded air;
- night, overcast skies, low saturation, teal-orange grading, or dramatic backlight;
- scratches, dirt, moss, soot, or decay on every surface.

Default unspecified outdoor conditions to neutral, dry, physically ordinary conditions. Choose more specific weather only when it supports the content and does not contradict the user.

Atmospheric perspective does not require visible fog. For a clear scene, show distance through reduced far-detail contrast, scale falloff, cooler distant values, and lens behavior without adding a mist layer.

Treat explicit exclusions as locked constraints. If the user says `晴朗`, `无雾`, `去掉薄雾`, `干燥`, or similar, repeat the intended positive state in the prompt and do not reintroduce the excluded effect through synonyms such as haze, vapor, smoky air, or diffusion.

## 3. Preserve style while changing medium

Decompose the requested style into six layers:

1. **Genre:** sci-fi, fantasy, xianxia, horror, myth, medieval, cyberpunk, post-apocalyptic, noir, wuxia, and so on.
2. **Worldbuilding:** architecture, culture, technology, class, costume, vehicles, ritual, monsters, and props.
3. **Visual grammar:** composition, camera height, lens distance, blocking, scale hierarchy, negative space, and foreground/midground/background.
4. **Cinematography:** light direction, contrast, palette, exposure, depth of field, camera texture, and genre-film language.
5. **Material behavior:** stone, wood, metal, fabric, skin, glass, soil, water, clouds, and creature surfaces.
6. **Depiction medium:** anime, illustration, digital painting, game concept art, CG render, UE5, or cartoon.

Preserve layers 1-5. Convert only layer 6 into live-action photography, practical production design, real actors where people are requested, physical costume/makeup, real locations or full-scale sets, miniatures when useful, and restrained invisible VFX.

Internal preservation test:

> If the words `real`, `photorealistic`, and `live-action` are removed, is the requested style still recognizable?

If not, restore missing genre, worldbuilding, palette, composition, costume, architecture, or lighting language.

## 4. Source-medium adapter

When adapting a knowledge-base entry or a style reference, classify it before writing:

- **A. Real photo / film still:** retain most visual logic; add only subject-specific detail.
- **B. Stylized live action:** retain lighting and grade; ground anatomy, costume construction, set wear, and material response.
- **C. Photoreal CG / UE / 3D:** keep design, composition, and scale; remove render-engine language and translate surfaces, light, and camera into photographed physical equivalents.
- **D. Game / anime / illustration / concept art:** retain design intent and visual grammar; rebuild as live-action actors/creatures, practical costumes, buildable sets, real locations, and restrained VFX.
- **E. Mythic / monster / impossible scale:** retain awe and impossibility; make camera position, occlusion, relative scale, material detail, light interaction, and horizon behavior believable.

Do not copy unwanted weather, moisture, haze, medium labels, or generic mood words from the source entry. User constraints outrank the selected profile's descriptive vibe.

## 5. Real scene construction

Build a realistic scene in this order:

1. **Lock the brief:** list every required subject, location, spatial relation, weather/time condition, and explicit exclusion.
2. **Define the photographed place:** location type, era, terrain/architecture, use, and physical scale.
3. **Place the camera:** shot size, camera height, angle, lens behavior, shooting distance, and main subject position.
4. **Build depth:** concrete foreground, midground, background, overlap, leading lines, and relative scale.
5. **Define light causally:** source, direction, softness/hardness, falloff, shadow behavior, reflections, exposure, and dynamic range.
6. **Describe material states:** use three to five relevant materials and give each a plausible surface state, age, wear, join, or imperfection.
7. **Add selective lived-in evidence:** use only details justified by the setting, such as uneven masonry, wheel ruts, repaired timber, faded paint, irregular vegetation, or minor dust.
8. **Finish with photographic restraint:** natural tonal response, believable depth, clear material separation, realistic camera texture, sharp but not over-sharpened.

For huge subjects, explicitly define scale relationships. State how much of the frame the object occupies, whether it is cropped by the frame, what known structures sit beneath it, and whether the lens compresses or exaggerates distance. `Closer` must change frame occupancy and occlusion, not merely add the word `close`.

## 6. Real person construction

When people are present and allowed by the asset rules, describe:

- plausible age, build, posture, weight distribution, gaze, and expression;
- natural skin texture, slight asymmetry, pores, subtle under-eye shadows, and small non-distracting imperfections;
- realistic hairline, strand grouping, and a few flyaway hairs;
- fabric weave, seams, weight, natural folds, and how clothing responds to the pose;
- grounded footwear/contact shadows and anatomically plausible hands when visible;
- one coherent key light plus natural fill/reflection, rather than beauty-lighting from every direction.

Avoid defaulting to flawless skin, porcelain skin, doll-like faces, perfect symmetry, extreme beauty retouching, waxy surfaces, or over-smoothed texture.

Real people may inhabit sci-fi, fantasy, xianxia, horror, or mythic worlds. Keep costume and makeup genre-specific while making their construction, fit, wear, and materials physically credible.

## 7. Light and material tests

Before output, ask:

- What is the main light source?
- From which direction does it arrive?
- Which surfaces catch it and which fall into shadow?
- Are reflections and shadow softness consistent with that source?
- Does light fall off naturally with distance?
- Do materials differ by roughness, translucency, weave, grain, edge wear, and reflectivity?
- Are imperfections selective and scene-specific rather than pasted everywhere?

If these questions cannot be answered from the prompt, the realism description is incomplete.

## 8. Negative guidance

Use negatives only for actual risks in the current image:

1. **Unwanted content:** people in an explicit scene asset, text, logo, duplicate objects, or a user-named exclusion.
2. **Wrong depiction medium:** illustration, anime, painting, or 3D-render appearance in Realism Mode.
3. **Likely defects:** plastic skin, waxy surfaces, repeated patterns, malformed anatomy, heavy HDR, oversharpening, or compression artifacts when relevant.

Do not output a long universal negative list. Do not exclude fantasy, surreal, monster, or impossible elements when they are part of the brief.

For Midjourney, keep negative terms in the separate parameter suggestion. Remember that `--no` terms are interpreted independently; use concise target nouns. The explicit `场景图提示词` rule always requires `--no human`.

## 9. Output density

The prompt should be detailed enough to establish physical causality, but every clause must control a visible feature. Prefer one specific phrase over several synonyms.

Good:

`clear late-morning sunlight from frame right produces short-edged shadows beneath the stone arcades`

Weak:

`realistic natural cinematic beautiful lighting, ultra detailed, perfect quality`

Good:

`dry limestone blocks with uneven hand-cut joints, chipped corners only along the road-facing base`

Weak:

`highly detailed realistic stone texture`

## 10. Realism self-check

Before final output, verify:

- The camera can physically exist at the described position.
- Scale and distance are shown through framing and relative objects.
- One coherent light system explains highlights and shadows.
- Relevant materials have distinct, plausible behavior.
- Human faces/bodies, if present, contain restrained natural variation.
- No unrequested moisture, fog, haze, smoke, or stock cinematic effect was added.
- No blanket negative removes requested genre content.
- The requested style remains recognizable after medium conversion.
- The image feels photographed rather than labeled `photorealistic`.
