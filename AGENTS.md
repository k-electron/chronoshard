# AGENTS.md — CHRONOSHARD

For any game-development task, load the `router` skill first (`.agents/skills/router/SKILL.md`) and follow the skill it points to.

## Stack & Runtime
- **Runtime:** Node.js `>=26` (`.nvmrc` pinned to `26`), `pnpm`
- **Frontend:** PixiJS v8 (WebGPU preference, automatic WebGL2 fallback), TypeScript (strict), Vite
- **Backend:** Cloudflare Workers + Hono + Workers Static Assets (`@cloudflare/vite-plugin`) + Cloudflare D1 (`chronoshard-db`)
- **Quality:** Biome (`pnpm check`), Vitest (`pnpm test`), local-only Playwright playtests (`pnpm playtest` / `@playwright/test`)

## Context Hygiene
- Always prefer `rg`, `pnpm exec ast-grep`, `jq`, and `yq` for targeted lookups before reading whole files.
- Keep `src/sim/` 100% pure TypeScript with ZERO DOM, browser, PixiJS, or Worker imports so deterministic simulation tests run in milliseconds locally.
- Note: Linux `/usr/bin/sg` is `newgrp`'s `sg`, not `ast-grep`. Always use `pnpm exec ast-grep`.

## Cloudflare Workers Rules
- Use `wrangler.jsonc` with current `compatibility_date` and `"nodejs_compat"`.
- Never hand-write `interface Env`. Run `pnpm types` (`wrangler types`) after changing bindings.
- Keep `observability.enabled` and `observability.traces.enabled` set to `true`.
- Use structured JSON logs (`console.log(JSON.stringify({...}))`) and `crypto.randomUUID()`.
- Keep Playwright tests out of GitHub Actions CI to avoid overloading CI.

## Browser Support
- Target modern evergreen browsers supporting WebGL2/WebGPU and ES2024.
- Provide graceful WebGL2 fallback when WebGPU is unavailable (including headless Chromium with SwiftShader).
