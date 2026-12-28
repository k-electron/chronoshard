# CHRONOSHARD — One-Page GDD

## High Concept
**CHRONOSHARD** is a **Tactical Time-Dilation Action-Deckbuilder Roguelike** hosted as a full-stack Cloudflare Worker.
- **Kinetic Time Dilation (SUPERHOT × Hades):** Time crawls at **5% speed** while you stand still and aim your next card, then snaps to **100% speed** when you move, dash, or cast. Near-misses graze attacks for Flux energy and combo mult!
- **Card Combat & Prism Relic Cascade (Slay the Spire 1/2 × Balatro):** Cast from a 4-card hand funded by Flux energy. Every attack fires through your **Prism Relic Rack**, evaluating relics strictly **left-to-right** (`+Base`, `+Mult`, `×Mult`, elemental synergies) with unmistakable cascading popups.
- **Tiered Loot & Multi-Hour Meta-Progression (Diablo 2/3 × Brotato):** Elites and Bosses drop Common / Rare / Mythic relics with rolled affixes. Conquer a branching **3-Act DAG Map** across 3 multi-phase bosses, spend **Chronodust** in the **Sanctum Hub** to unlock Aspects (**Chronomancer**, **Pyroclast**, **Aegis Warden**), permanent upgrades, and **Ascension Tiers 1–10**, or compete on the **Daily Seeded Leaderboard** backed by Cloudflare D1.

## Crawl → Walk → Run Milestones
1. **Crawl (Vertical Slice):** Headless deterministic arena sim, kinetic time dilation, 4-card hand + Flux, 3 enemy types + 1 boss, Prism cascade evaluator, PixiJS v8 arena + Web Audio synth, playable start→combat→reward→retry.
2. **Walk (Full Core Loop):** 24+ cards with `+` upgrades, 20+ Prism relics with Diablo affixes, 8+ enemy archetypes, 3 multi-phase Act bosses, branching 3-Act map (Combat/Elite/Forge/Vault/Event/Boss), Sanctum Hub, local versioned saves + export/import codes.
3. **Run (Full-Stack Polish & Overdrive):** Cloudflare D1-backed Daily Seeded Runs, Global/Daily Leaderboards, Cloud Save sync, Overdrive playtest polish passes (controls, contrast, pacing, audio, layout at 1280×720 & 1024×600), and live Cloudflare Workers deployment.

## Feature Index
| Feature | Owner | Status |
|---|---|---|
| Deterministic PRNG & Daily Seed | `src/sim/rng.ts` | Planned |
| Cards (24+ w/ upgrades) | `src/sim/content/cards.ts` | Planned |
| Prism Relics (20+ w/ affixes) | `src/sim/content/relics.ts` | Planned |
| Enemies (8+) & 3 Act Bosses | `src/sim/content/enemies.ts` | Planned |
| Mystery Events (8+) | `src/sim/content/events.ts` | Planned |
| Prism Cascade Engine | `src/sim/relicEngine.ts` | Planned |
| Kinetic Time-Dilation Arena | `src/sim/arena.ts` | Planned |
| 3-Act Branching Map DAG | `src/sim/mapGen.ts` | Planned |
| Outer-Loop Run State Machine | `src/sim/run.ts` | Planned |
| Versioned Local/Export Saves | `src/sim/save.ts` | Planned |
| Cloudflare Worker API + D1 | `src/worker/` | Planned |
| PixiJS v8 Renderer (WebGPU/WebGL2) | `src/render/` | Planned |
| Procedural Web Audio Synth | `src/audio/` | Planned |
| Game UI/HUD & Input Controller | `src/ui/` | Planned |

## Controls
- **Move:** `WASD` or Arrow Keys (accelerates time to 100%)
- **Aim:** Mouse cursor
- **Dash (i-frames + graze):** `Space` or `Shift`
- **Cast Card 1–4:** `1` / `2` / `3` / `4` or click card tile (also left-click fires selected card or quick-casts slot 1 if affordable)
- **Pause:** `Esc` or `P`
- **Mute:** `M`
