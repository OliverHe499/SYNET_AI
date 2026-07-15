# External Knowledge Routing: MJ Code-Image Reference

The MJ code-image reference remains outside the agent prompt so ordinary calls do not spend tokens on it.

## 1. When to query

Query the knowledge base only when at least one is true:

- the user asks for a profile/style code or knowledge-base match;
- a distinctive genre, palette, lighting language, or visual treatment would materially benefit from a known entry;
- a previous result missed the requested style and a better reference is needed.

Do not query it for simple parameter explanations or straightforward prompt rewrites that already have a complete style description.

## 2. Progressive lookup

Read in this order and stop as soon as the match is sufficient:

1. `MJ码图知识库/MJ码图知识库_轻量索引.tsv`
2. `MJ码图知识库/MJ码图知识库_分类索引.md`
3. One smallest matching file under:
   - `MJ码图知识库/按分类/角色人像/`
   - `MJ码图知识库/按分类/场景环境/`
   - `MJ码图知识库/按分类/巨物怪兽/`
4. A larger group file only when the category remains ambiguous.
5. `MJ码图知识库/MJ码图知识库_完整.md` only for audit or regeneration.

The original gallery and images are under `MJ码图对照_完整版/` and should be opened only when visual confirmation is needed.

## 3. Match dimensions

Rank candidates by:

1. requested subject/category;
2. genre and emotional tone;
3. source medium and realism suitability;
4. lighting direction and contrast;
5. palette;
6. composition and scale language;
7. weather/environment compatibility;
8. solo-code availability.

Do not choose a profile solely because the title shares one noun with the brief. The overall visual behavior must match.

## 4. User constraints outrank the entry

Use the entry as a style reference, never as a replacement brief.

- Keep the user's subject, spatial layout, camera distance, weather, time, inclusions, and exclusions.
- Do not inherit unwanted fog, haze, rain, moisture, smoke, night, color grade, people, or medium labels from the entry.
- If the user says `晴朗/无雾/干燥`, reject or translate conflicting entry traits rather than leaking them into the prompt.
- An explicit scene/person asset rule remains mandatory regardless of the entry.

## 5. Realism adaptation

If Realism Mode is explicitly active:

1. Load `modules/12-realism-photography-logic.md`.
2. Read `MJ码图知识库/MJ码图知识库_真实适配指南.md` only when needed for the selected entry.
3. Classify the entry as photo/film, stylized live action, photoreal CG, illustration/game/anime, or impossible-scale spectacle.
4. Preserve its useful composition, palette, silhouette, scale, and lighting intent.
5. Convert only the artificial medium layer into live-action camera logic, physical production design, real materials, practical costume/makeup, and restrained VFX.

Avoid a CG/anime-heavy profile when an equally suitable solo photographic/cinematic code exists. If the code itself strongly forces an unwanted artificial look, omit `--profile` and use its visual ideas only in text.

If Realism Mode is not active, retain the user's requested medium and apply the entry normally.

## 6. Code output

- `--profile` may be followed by exactly one code token.
- Prefer a relevant solo-code entry.
- Multi-code entries are analysis/style references only. Never copy their combined `codes` or `codeparam` string into final output.
- If no suitable solo code remains after checking user constraints and mode compatibility, omit `--profile`.
- Keep code/parameter suggestions outside the English prompt block.

When useful, briefly identify which entry/category informed the result, but do not dump the retrieved knowledge text into the answer.
