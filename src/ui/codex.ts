import {
  ALL_CARD_IDS,
  ALL_RELIC_IDS,
  ASCENSION_MUTATORS,
  ENEMIES,
  getCardDef,
  getCardStats,
  getRelicDef,
} from "../sim/index.js";
import type { ElementType, EnemyArchetypeId, RelicTrigger } from "../sim/types.js";
import { ELEMENT_META, RARITY_COLOR, escapeHtml, getCardSummaryStat } from "./shared.js";

export type CodexTab = "mechanics" | "cards" | "relics" | "bestiary";
export type CodexElementFilter = "all" | ElementType;
export type CodexRelicFilter = "all" | "base" | "addMult" | "xMult" | "triggers";

const ENEMY_COUNTER_TIPS: Record<EnemyArchetypeId, string> = {
  acolyte: "Step sideways or Phase Dash through the 3-orb volley to harvest +10 Flux from Grazing.",
  sniper:
    "Keep moving when the violet laser sight locks (last 35% of telegraph), then dash laterally.",
  charger:
    "Bait the red charge lane near a pillar or sidestep at the last beat to punish recovery.",
  mortar:
    "Walk outside the growing blast ring before it fills white; slow-mo makes spacing effortless.",
  prism: "High HP flanker — inflict Fracture first, then burst with a Meltdown or Prism Lance.",
  stalker:
    "Fast dasher; drop a Stasis Snare or Pyre Mine between you and the Stalker to lock it down.",
  weaver: "Strafe smoothly around wide spiral volleys and farm massive Graze Combo stacks.",
  leech: "Aggressive mid-range cone attacker; raise Aegis to trigger Reprisal knockback pulses.",
  bulwark:
    "Flank or Phase Dash behind its directional emerald front shield, or bypass it with AoE blasts and elemental reactions.",
  splitter:
    "Splits into 2 nimble Shardlings on death — save an AoE sweep or kite back before finishing it.",
  conduit:
    "Interrupt or burst down before its summon telegraph finishes spawning up to 2 Shardlings.",
  shardling:
    "Fast, fragile melee crystal dart — clear packs quickly with wide sweeps or piercing bolts.",
  boss_archon:
    "Take cover behind pillars to block sweeping lasers; Phase 2 restores shattered crystal cover.",
  boss_colossus:
    "Destroy glowing Heat Vents to strip slag armor and rupture shield/HP, and dodge molten lava pools.",
  boss_singularity:
    "Dash out of violet Gravity Wells and avoid golden Chrono Warp fields that raise your slow-mo floor.",
};

const TRIGGER_LABELS: Record<RelicTrigger, string> = {
  base: "+Base",
  addMult: "+Mult",
  xMult: "×Mult",
  onGraze: "On Graze",
  onDash: "On Dash",
  onKill: "On Kill",
  onCast: "On Cast",
  onReaction: "On Reaction",
};

const MECHANIC_CARDS: readonly {
  readonly icon: string;
  readonly badge: string;
  readonly title: string;
  readonly accent: string;
  readonly body: string;
}[] = [
  {
    icon: "⧖",
    badge: "CORE",
    title: "Kinetic Time Dilation",
    accent: "#38bdf8",
    body: "Time crawls at <strong>5%</strong> while you stand still and aim, then snaps to <strong>100%</strong> when you move (WASD), Dash (Space), or cast. Pause inside bullet storms to read telegraphs and line up multi-shot cards.",
  },
  {
    icon: "◈",
    badge: "1–4 · R",
    title: "Flux Energy & Hand Cycling",
    accent: "#22d3ee",
    body: "Cast cards from your 4-card hand using <strong>Flux</strong> (regenerates even in slow-mo). Stuck with the wrong elements? Press <strong>R</strong> (or click Cycle) to spend <strong>15 Flux</strong> (20 at A7+) and draw a fresh 4-card hand (4s cooldown).",
  },
  {
    icon: "»",
    badge: "SPACE",
    title: "Phase Dash & Graze",
    accent: "#67e8f9",
    body: "Phase Dash grants invulnerability frames. Passing near an enemy bullet (inside your cyan aura ring) without getting hit triggers <strong>GRAZE</strong>: <strong>+10 Flux</strong>, <strong>+1 Combo</strong>, and relic triggers.",
  },
  {
    icon: "⬡",
    badge: "DEFENSE",
    title: "Aegis Shield & Reprisal",
    accent: "#34d399",
    body: "Aegis absorbs incoming hits before HP. Fully absorbing a hit with Aegis triggers <strong>REPRISAL</strong> — an emerald 135px counter-shockwave that blasts nearby enemies back and triggers <em>On Reaction</em> relics.",
  },
  {
    icon: "✹",
    badge: "COMBOS",
    title: "Statuses & Elemental Reactions",
    accent: "#fb923c",
    body: "<strong>Fracture</strong> (+35% dmg taken) · <strong>Scorch</strong> (stacking burn DoT) · <strong>Stasis</strong> (65% slow).<br/>• <strong>Stasis + Chrono/Kinetic = SHATTER!</strong> (burst + 4 shrapnel)<br/>• <strong>Fracture + Pyro = MELTDOWN!</strong> (110px AoE + Scorch)<br/>• <strong>Scorch + Chrono = THERMAL SHOCK!</strong> (burst + Flux refund)",
  },
  {
    icon: "★",
    badge: "L → R",
    title: "Prism Relic Cascade Order",
    accent: "#c084fc",
    body: "Relics fire strictly <strong>left → right</strong> on every attack! Always place <strong>+Base</strong> and <strong>+Mult</strong> BEFORE <strong>×Mult</strong>:<br/><code>(20 + 0.85) → ×1.65</code> yields <strong>×3.05 Mult</strong>, while <code>×1.65 → +0.85</code> only yields <strong>×2.50 Mult</strong>.",
  },
  {
    icon: "⚔",
    badge: "MAP",
    title: "Branching 3-Act Run Map",
    accent: "#fbbf24",
    body: "Fight through 3 Acts and 3 multi-phase Bosses. Choose routes between <strong>Battle</strong> (cards/gold), <strong>Elite</strong> (guaranteed Relic drop), <strong>Forge</strong> (heal + 2 upgrades/purges/rerolls), <strong>Vault</strong> (high-tier Relic), and <strong>Anomaly</strong> (risk/reward events).",
  },
  {
    icon: "✦",
    badge: "META",
    title: "Sanctum, Aspects & Ascension",
    accent: "#a78bfa",
    body: "Every run earns <strong>Chronodust</strong>. Spend it in The Sanctum to unlock <strong>Pyroclast</strong> and <strong>Aegis Warden</strong> Aspects, alternate starter Loadouts, permanent Prism Upgrades, and climb <strong>Ascension 1–10</strong>.",
  },
];

function renderMechanicsTab(): string {
  return `
    <div class="codex-mech-grid">
      ${MECHANIC_CARDS.map(
        (m) => `
          <article class="codex-mech-card" style="--card-accent:${m.accent}">
            <div class="codex-mech-head">
              <span class="codex-mech-icon" aria-hidden="true">${m.icon}</span>
              <h3>${escapeHtml(m.title)}</h3>
              <span class="codex-mech-badge">${escapeHtml(m.badge)}</span>
            </div>
            <p class="codex-mech-body">${m.body}</p>
          </article>
        `,
      ).join("")}
    </div>
    <div class="codex-cascade-demo">
      <div class="codex-demo-row good">
        <span class="codex-demo-tag">OPTIMAL</span>
        <span>Base 20</span><span>→</span>
        <span class="step-add">+0.85 Mult</span><span>→</span>
        <span class="step-mul">×1.65 Mult</span><span>=</span>
        <strong class="tabular">61 DMG (×3.05)</strong>
      </div>
      <div class="codex-demo-row bad">
        <span class="codex-demo-tag">SUBOPTIMAL</span>
        <span>Base 20</span><span>→</span>
        <span class="step-mul">×1.65 Mult</span><span>→</span>
        <span class="step-add">+0.85 Mult</span><span>=</span>
        <strong class="tabular">50 DMG (×2.50)</strong>
      </div>
    </div>
    <section class="codex-asc-section" aria-label="Ascension 1 to 10 Mutators">
      <h3 class="codex-subhead">Ascension 1–10 Mutators <span class="codex-subnote">Cumulative — each tier stacks a new rule</span></h3>
      <div class="codex-asc-grid">
        ${ASCENSION_MUTATORS.map(
          (m) => `
            <div class="codex-asc-card">
              <div class="codex-asc-head">
                <span class="codex-asc-tier tabular">A${m.tier}</span>
                <strong>${escapeHtml(m.name)}</strong>
              </div>
              <p>${escapeHtml(m.description)}</p>
            </div>
          `,
        ).join("")}
      </div>
    </section>
  `;
}

function renderCardsTab(elementFilter: CodexElementFilter, showUpgraded: boolean): string {
  const filters: { id: CodexElementFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "chrono", label: "◈ Chrono" },
    { id: "pyro", label: "▲ Pyro" },
    { id: "aegis", label: "⬡ Aegis" },
    { id: "kinetic", label: "◆ Kinetic" },
  ];

  const defs = ALL_CARD_IDS.map((id) => getCardDef(id)).filter(
    (d) => elementFilter === "all" || d.element === elementFilter,
  );

  const cardsHtml = defs
    .map((def) => {
      const stats = getCardStats(def, showUpgraded);
      const elem = ELEMENT_META[def.element];
      const desc = showUpgraded ? def.upgradedDescription : def.description;
      const rarity = def.rarity === "starter" ? "common" : def.rarity;
      const statusBadge = stats.statusApplied
        ? `<span class="codex-status-tag status-${stats.statusApplied}">${stats.statusApplied.toUpperCase()}</span>`
        : "";
      return `
        <div class="codex-item-card" data-rarity="${rarity}" style="--card-accent:${escapeHtml(def.color)}">
          <div class="offer-card-head">
            <h4 class="offer-card-title">${escapeHtml(def.name)}${showUpgraded ? "+" : ""}</h4>
            <span class="card-cost tabular">${stats.cost}</span>
          </div>
          <p class="offer-card-desc">${escapeHtml(desc)}</p>
          <div class="offer-card-meta">
            <span class="card-elem-tag" style="color:${elem.color}">${elem.symbol} ${elem.label}</span>
            ${statusBadge}
            <span class="card-stat-chip">${escapeHtml(getCardSummaryStat(stats))}</span>
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <div class="codex-toolbar">
      <div class="codex-filter-row">
        ${filters
          .map(
            (f) =>
              `<button type="button" class="btn btn-sm ${elementFilter === f.id ? "btn-primary" : "btn-ghost"}" data-action="codex-filter" data-filter="${f.id}">${escapeHtml(f.label)}</button>`,
          )
          .join("")}
      </div>
      <button type="button" class="btn btn-sm ${showUpgraded ? "btn-amber" : "btn-ghost"}" data-action="codex-toggle-upgraded">
        ${showUpgraded ? "Showing + Upgraded" : "Show + Upgraded"}
      </button>
    </div>
    <div class="codex-items-grid">${cardsHtml}</div>
  `;
}

function renderRelicsTab(relicFilter: CodexRelicFilter): string {
  const filters: { id: CodexRelicFilter; label: string }[] = [
    { id: "all", label: "All (30)" },
    { id: "base", label: "+Base" },
    { id: "addMult", label: "+Mult" },
    { id: "xMult", label: "×Mult" },
    { id: "triggers", label: "Triggers" },
  ];

  const defs = ALL_RELIC_IDS.map((id) => getRelicDef(id)).filter((d) => {
    if (relicFilter === "all") return true;
    if (relicFilter === "triggers") {
      return (
        d.trigger === "onGraze" ||
        d.trigger === "onDash" ||
        d.trigger === "onKill" ||
        d.trigger === "onCast" ||
        d.trigger === "onReaction"
      );
    }
    return d.trigger === relicFilter;
  });

  const relicsHtml = defs
    .map((def) => {
      const color = RARITY_COLOR[def.rarity];
      return `
        <div class="codex-item-card" data-rarity="${def.rarity}" style="--card-accent:${escapeHtml(def.accentColor)}">
          <div class="offer-card-head">
            <h4 class="offer-card-title"><span aria-hidden="true">${escapeHtml(def.icon)}</span> ${escapeHtml(def.name)}</h4>
            <span class="codex-trigger-tag" style="color:${color}">${escapeHtml(TRIGGER_LABELS[def.trigger])}</span>
          </div>
          <p class="offer-card-desc">${escapeHtml(def.description)}</p>
          <div class="offer-card-meta">
            <span style="font-size:10px;text-transform:uppercase;font-weight:700;color:${color}">${def.rarity}</span>
            ${def.elementFilter ? `<span class="card-stat-chip">${escapeHtml(def.elementFilter.toUpperCase())}</span>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <div class="codex-toolbar">
      <div class="codex-filter-row">
        ${filters
          .map(
            (f) =>
              `<button type="button" class="btn btn-sm ${relicFilter === f.id ? "btn-primary" : "btn-ghost"}" data-action="codex-relic-filter" data-filter="${f.id}">${escapeHtml(f.label)}</button>`,
          )
          .join("")}
      </div>
      <span style="font-size:11px;color:var(--text-muted)">Rare/Mythic drops also roll bonus Diablo-style Affixes!</span>
    </div>
    <div class="codex-items-grid">${relicsHtml}</div>
  `;
}

function renderBestiaryTab(): string {
  const list = Object.values(ENEMIES);
  return `
    <div class="codex-items-grid">
      ${list
        .map(
          (e) => `
            <div class="codex-item-card ${e.isBoss ? "boss-entry" : ""}" style="--card-accent:${escapeHtml(e.color)}">
              <div class="offer-card-head">
                <h4 class="offer-card-title">${escapeHtml(e.name)}</h4>
                <span class="card-stat-chip">${e.isBoss ? `ACT ${e.actMin} BOSS` : `ACT ${e.actMin}+`}</span>
              </div>
              <div class="codex-enemy-stats tabular">
                <span>HP <strong>${e.maxHp}</strong></span>
                <span>DMG <strong>${e.projectileDamage}</strong></span>
                <span>TELEG <strong>${escapeHtml(e.telegraphType.replace("_", " ").toUpperCase())}</strong></span>
              </div>
              <p class="offer-card-desc">${escapeHtml(ENEMY_COUNTER_TIPS[e.id])}</p>
            </div>
          `,
        )
        .join("")}
    </div>
  `;
}

export function renderCodexModalHtml(
  activeTab: CodexTab,
  elementFilter: CodexElementFilter,
  relicFilter: CodexRelicFilter,
  showUpgraded: boolean,
): string {
  let bodyHtml = "";
  if (activeTab === "mechanics") {
    bodyHtml = renderMechanicsTab();
  } else if (activeTab === "cards") {
    bodyHtml = renderCardsTab(elementFilter, showUpgraded);
  } else if (activeTab === "relics") {
    bodyHtml = renderRelicsTab(relicFilter);
  } else {
    bodyHtml = renderBestiaryTab();
  }

  return `
    <div id="overlay-codex" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="codex-title">
      <div class="screen-shell codex-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Field Manual · Press C Anytime</span>
            <h2 id="codex-title" class="screen-title">Prism Codex</h2>
          </div>
          <div class="lb-tabs" role="tablist" aria-label="Codex sections">
            <button type="button" class="btn btn-sm ${activeTab === "mechanics" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="mechanics">Mechanics</button>
            <button type="button" class="btn btn-sm ${activeTab === "cards" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="cards">Cards (${ALL_CARD_IDS.length})</button>
            <button type="button" class="btn btn-sm ${activeTab === "relics" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="relics">Relics (${ALL_RELIC_IDS.length})</button>
            <button type="button" class="btn btn-sm ${activeTab === "bestiary" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="bestiary">Bestiary (${Object.keys(ENEMIES).length})</button>
          </div>
        </div>

        <div class="screen-body codex-body">
          ${bodyHtml}
        </div>

        <div class="screen-footer">
          <button type="button" class="btn btn-amber btn-sm" data-action="play-tutorial">Play Guided Tutorial</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="close-codex">Close</button>
        </div>
      </div>
    </div>
  `;
}
