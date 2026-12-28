# CHRONOSHARD — One-Page GDD

## High Concept
**CHRONOSHARD** is a **Tactical Time-Dilation Action-Deckbuilder Roguelike** hosted as a full-stack Cloudflare Worker.
- **Kinetic Time Dilation (SUPERHOT × Hades):** Time crawls at **5% speed** while you stand still and aim your next card, then snaps to **100% speed** when you move, dash, or cast. Near-misses graze attacks for Flux energy and combo mult!
- **Card Combat, Elemental Reactions & Prism Relic Cascade (Slay the Spire 1/2 × Balatro):** Cast from a 4-card hand funded by Flux energy (or press **`R`** to Cycle Hand for 15 Flux; 20 at A7+). Combine **Stasis**, **Fracture**, and **Scorch** to trigger **Shatter**, **Meltdown**, and **Thermal Shock** elemental reactions—and fully block hits with **Aegis Shield** for **Bastion Reprisal** counter-shockwaves! Every attack fires through your **Prism Relic Rack**, evaluating relics strictly **left-to-right** (`+Base`, `+Mult`, `×Mult`, elemental synergies) with live damage previews, ground aim shapes, and cascading popups.
- **Tactical Arenas, Bestiary & Bespoke Bosses:** Fight across **6 varied arena templates** (`bastion_cross`, `twin_corridors`, `crystal_ring`, `archon_sanctum`, `colossus_foundry`, `singularity_core`) with destructible **crystal cover** and **Heat Vents**. Outmaneuver **15 distinct enemies** (12 regular/elite archetypes including **Bulwark**, **Splitter**, **Conduit**, and **Shardling**, plus **3 bespoke multi-phase Act bosses**) powered by **priority-truncated obstacle steering**.
- **Guided Tutorial & Prism Codex:** Learn every mechanic hands-on inside the **7-Stage Chrono Crucible** (`+50 Chronodust` on first clear) and browse the **4-tab Prism Codex** (`C`) anytime for Mechanics (including **Ascension 1–10 Mutators**), Cards, Relics, and Bestiary counters.
- **Tiered Loot & Multi-Hour Meta-Progression (Diablo 2/3 × Brotato):** Elites and Bosses drop Common / Rare / Mythic relics with rolled affixes. Conquer a branching **3-Act DAG Map** with guaranteed pre-boss pacing (no forced pre-boss Elite, no back-to-back Elites) across 3 multi-phase bosses, spend **Chronodust** in the **Sanctum Hub** to unlock Aspects (**Chronomancer**, **Pyroclast**, **Aegis Warden**), **alternate Aspect loadouts**, permanent upgrades, and **Ascension 1–10 named rule mutators**, or compete on the **Daily Seeded Leaderboard** backed by Cloudflare D1.

## Crawl → Walk → Run Milestones
1. **Crawl (Vertical Slice):** Headless deterministic arena sim, kinetic time dilation, 4-card hand + Flux, 3 enemy types + 1 boss, Prism cascade evaluator, PixiJS v8 arena + Web Audio synth, playable start→combat→reward→retry. *(Complete)*
2. **Walk (Full Core Loop):** **36 cards** with `+` upgrades, **30 Prism relics** with Diablo affixes, **15-enemy bestiary (12 regular/elite archetypes + 3 bespoke multi-phase Act bosses)**, **12 mystery events**, Elemental Reactions & Hand Cycling (`R`), branching 3-Act map, Sanctum Hub, local versioned saves + export/import codes. *(Complete)*
3. **Run (Full-Stack Polish, Stage 1 & Stage 2):** Cloudflare D1-backed Daily Seeded Runs & Global/Daily Leaderboards, **optional Puter.com Cloud Save** (lazy-loaded client SDK, guest-first local play, revision tracking, and **Cloud vs Local Conflict Modal** with Merge Best Progress / Keep Local / Use Cloud), **crash-safe `.bak` local persistence & mid-run Suspend/Resume (`Continue Run`)**, **rebindable controls & Gamepad API support** with radial analog deadzones and dynamic HUD glyphs, **modal focus trapping** & safe-area HUD insets, **optional FPS / p95 ms Performance HUD**, **7-Stage Guided Tutorial**, **4-Tab Prism Codex**, **Settings & Accessibility**, **priority-truncated obstacle steering**, **6 arena templates with destructible crystal cover & Heat Vents**, **guaranteed pre-boss map pacing**, **Ascension 1–10 named rule mutators**, **Aspect alternate loadouts**, **Chrono Warp** slow-mo floor fields, live card aim previews & cascade tooltips, Deck/Pile inspector (`Tab`), and live Cloudflare Workers deployment. *(Complete)*
4. **Stage 3 (Shaders, Adaptive Audio, Touch/PWA & Run History):** Dual **WebGL2 GLSL ES 3.00 / WebGPU WGSL** post-processing shader (`ChronoPostFilter`: slow-mo desaturation & vignette, thresholded bloom, chromatic aberration pulses on Shatter/boss phase/unblocked hits, expanding boss phase ring), **master-limited Web Audio mix** with non-destructive music ducking, Act 1/2/3 motifs (`D Dorian` / `C Phrygian Dominant` / `F# Lydian`), Boss phase 1–3 escalation, hysteresis intensity, non-repeating SFX micro-variation & tab-visibility reset, **multi-touch twin-stick overlay** (`auto`/`on`/`off`) + **installable PWA** (`manifest.webmanifest`, `sw.js`, Obsidian-Prism SVG icons, `>=44px` coarse-pointer targets), and **Run History & Build Inspector** (30-run local/cloud-merged archive, Aspect win rates, `CSB1:` shareable build codes, URL `?build=`/`?seed=` launch, and Copy Build Card). *(Complete)*

## Feature Index
| Feature | Owner | Status |
|---|---|---|
| Deterministic PRNG & Daily Seed | `src/sim/rng.ts` | Implemented |
| Cards (36 w/ upgrades & reaction synergies) | `src/sim/content/cards.ts` | Implemented |
| Prism Relics (30 w/ affixes & `onReaction`) | `src/sim/content/relics.ts` | Implemented |
| Bestiary (15: 12 regular/elite + 3 bespoke multi-phase bosses) | `src/sim/content/enemies.ts` | Implemented |
| Aspects (3) & Alternate Loadouts (6 kits) | `src/sim/content/aspects.ts` | Implemented |
| Ascension 1–10 Named Rule Mutators | `src/sim/content/ascension.ts` | Implemented |
| Mystery Events (12) | `src/sim/content/events.ts` | Implemented |
| Priority-Truncated Obstacle Steering & Raycast Cover | `src/sim/ai.ts` | Implemented |
| Prism Cascade Engine | `src/sim/relicEngine.ts` | Implemented |
| 6 Arena Templates, Crystal Cover, Heat Vents & Chrono Warp | `src/sim/arena.ts` | Implemented |
| 7-Stage Guided Tutorial ("Chrono Crucible") | `src/sim/tutorial.ts` | Implemented |
| 3-Act Branching Map DAG w/ Pre-Boss & Elite Pacing | `src/sim/mapGen.ts` | Implemented |
| Outer-Loop Run State Machine | `src/sim/run.ts` | Implemented |
| Run History Archive, Analytics & `CSB1:` Build Sharing | `src/sim/runHistory.ts`, `src/ui/history.ts` | Implemented |
| Crash-Safe `.bak` Saves, Mid-Run Resume & Settings | `src/sim/save.ts` | Implemented |
| Optional Puter.com Cloud Sync & Conflict Resolution | `src/sim/cloudSync.ts`, `src/net/puterSync.ts` | Implemented |
| Rebindable Action Map, Gamepad & Touch Twin-Stick | `src/sim/inputBindings.ts`, `src/ui/input.ts`, `src/ui/touchControls.ts` | Implemented |
| PWA Manifest, Service Worker & Vector Icons | `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` | Implemented |
| Cloudflare Worker API + D1 (Leaderboards, Daily, Legacy Sync) | `src/worker/` | Implemented |
| PixiJS v8 Renderer, Post-FX Shaders & Perf Telemetry | `src/render/PixiRenderer.ts`, `src/render/ChronoPostFilter.ts` | Implemented |
| Master-Limited Adaptive Web Audio Synth & Act Motifs | `src/audio/AudioEngine.ts` | Implemented |
| Game UI/HUD, Focus-Trapped Modals, Conflict Resolver & Perf Pill | `src/ui/` | Implemented |

## Controls
*(All actions except `Esc` are rebindable in **Settings**, with automatic conflict swapping. Gamepads and touch twin-stick controls auto-switch HUD glyphs/layout on input; Touch Controls can be set to `Auto`, `Always On`, or `Off` in Settings.)*
- **Move:** `WASD` / Arrow Keys / Left Stick / Touch Left Thumbstick (accelerates time to 100%)
- **Aim:** Mouse cursor / Right Stick / Touch Right Thumbstick (hovering a card previews its exact AoE/cone/beam/mine shape!)
- **Dash (i-frames + graze):** `Space` / `Shift` / Gamepad `A` or `RB` / Touch `DASH`
- **Cast Card 1–4:** `1` / `2` / `3` / `4` / click tile / Gamepad `X`, `Y`, `B`, `LB` / Touch `CAST`
- **Cycle Hand (15 Flux; 20 at A7+, 4s CD):** `R` / click Cycle / Gamepad `LT` / Touch `CYCLE`
- **Prism Codex:** `C` or `?` icon
- **Deck / Pile Inspector:** `Tab` or click `D / R / X` counts
- **Pause:** `Esc` or `P` / Gamepad `Start` *(reserved)*
- **Mute:** `M`
- **Seeded Builds:** Share or launch `CSB1:<aspect>:<loadout>:A<asc>:<hex>` codes in **History**, or append `?build=<code>` / `?seed=<seed>` to the URL.

