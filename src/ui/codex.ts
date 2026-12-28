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
import { renderCardArtHtml, renderElementIconHtml, renderRelicIconHtml } from "./pixelIcons.js";
import {
  ELEMENT_META,
  RARITY_COLOR,
  STATUS_LABEL,
  escapeHtml,
  getCardSummaryStat,
} from "./shared.js";

export type CodexTab = "mechanics" | "cards" | "relics" | "bestiary";
export type CodexElementFilter = "all" | ElementType;
export type CodexRelicFilter = "all" | "base" | "addMult" | "xMult" | "triggers";

const ENEMY_COUNTER_TIPS: Record<EnemyArchetypeId, string> = {
  acolyte: "Step sideways or Dash past the 3-orb volley to snag +10 Flux from Grazing.",
  sniper: "Keep moving when the laser sight locks (last 35% of windup), then dash sideways.",
  charger: "Bait the red charge lane near a pillar or sidestep late to punish recovery.",
  mortar: "Walk outside the growing blast ring before it flashes white; slow-mo makes it easy.",
  prism: "Tough flanker — land Crack first, then finish with Meltdown or a heavy Force shot.",
  stalker: "Fast rusher; drop a Freeze Trap or Coal Mine between you and the Razor-Hound.",
  weaver: "Strafe smoothly around wide spiral volleys to stack easy Graze combos.",
  leech: "Mid-range cone attacker; raise Shield to trigger a knockback counter blast.",
  bulwark: "Dash behind its green front shield, or bypass it with AoE blasts and combos.",
  splitter: "Splits into 2 fast Scrap-Imps on death — save a wide sweep or kite back first.",
  conduit: "Burst it down before its windup finishes spawning 2 Scrap-Imps.",
  shardling: "Fast, fragile melee dart — clear packs quickly with wide sweeps or piercing shots.",
  boss_archon: "Duck behind pillars to block sweeping beams; Phase 2 rebuilds broken cover blocks.",
  boss_colossus: "Break glowing Heat Vents to strip armor and HP, and stay off molten pools.",
  boss_singularity:
    "Dash out of violet Gravity Wells and golden Warp fields that speed up slow-mo.",
};

const TRIGGER_LABELS: Record<RelicTrigger, string> = {
  base: "+Base",
  addMult: "+Mult",
  xMult: "×Mult",
  onGraze: "On Graze",
  onDash: "On Dash",
  onKill: "On Kill",
  onCast: "On Cast",
  onReaction: "On Combo",
};

const MECHANIC_CARDS: readonly {
  readonly icon: string;
  readonly badge: string;
  readonly title: string;
  readonly accent: string;
  readonly body: string;
}[] = [
  {
    icon: "◷",
    badge: "CORE",
    title: "Stop-Time Movement",
    accent: "#4ec5d4",
    body: "Time crawls at <strong>5%</strong> while you stand still and aim, then snaps to <strong>100%</strong> when you move (WASD), Dash (Space), or fire. Stop inside bullet storms to read telegraphs and line up shots.",
  },
  {
    icon: "⚡",
    badge: "1–4 · R",
    title: "Flux & Hand Cycling",
    accent: "#4ec5d4",
    body: "Play cards from your 4-card hand with <strong>Flux</strong> (refills even in slow-mo). Bad draw? Press <strong>R</strong> (or click Cycle) to spend <strong>15 Flux</strong> (20 at A7+) for 4 fresh cards (4s cooldown).",
  },
  {
    icon: "»",
    badge: "SPACE",
    title: "Dash & Graze",
    accent: "#fae166",
    body: "Dash grants brief i-frames. Skimming past enemy bullets inside your ring without taking a hit triggers <strong>GRAZE</strong>: <strong>+10 Flux</strong>, <strong>+1 Combo</strong>, and Gear triggers.",
  },
  {
    icon: "■",
    badge: "DEFENSE",
    title: "Iron Shield & Counter",
    accent: "#48a842",
    body: "Shield blocks damage before HP. Absorbing a full hit with Shield fires a <strong>COUNTER</strong> — a green 135px blast that knocks enemies back and triggers <em>On Combo</em> Gear.",
  },
  {
    icon: "▲",
    badge: "COMBOS",
    title: "Crack, Burn & Freeze",
    accent: "#e05828",
    body: "<strong>Crack</strong> (+35% dmg taken) · <strong>Burn</strong> (stacking DoT) · <strong>Freeze</strong> (65% slow).<br/>• <strong>Freeze + Clock/Force = SHATTER!</strong> (burst + 4 shrapnel)<br/>• <strong>Crack + Fire = MELTDOWN!</strong> (110px AoE + Burn)<br/>• <strong>Burn + Clock = THERMAL SHOCK!</strong> (burst + Flux refund)",
  },
  {
    icon: "★",
    badge: "L → R",
    title: "Gear Order (L → R)",
    accent: "#fae166",
    body: "Gear fires strictly <strong>left → right</strong> on every attack! Always put <strong>+Base</strong> and <strong>+Mult</strong> LEFT of <strong>×Mult</strong>:<br/><code>(20 + 0.85) → ×1.65</code> hits <strong>×3.05 Mult</strong>, while <code>×1.65 → +0.85</code> only hits <strong>×2.50 Mult</strong>.",
  },
  {
    icon: "⚔",
    badge: "MAP",
    title: "3-Act Room Map",
    accent: "#fae166",
    body: "Push through 3 Acts and 3 multi-phase Bosses. Pick routes across <strong>Room</strong> (cards/gold), <strong>Elite</strong> (guaranteed Gear drop), <strong>Bench</strong> (heal + 2 upgrades/purges/rerolls), <strong>Vault</strong> (high-tier Gear), and <strong>Event</strong> (risk/reward).",
  },
  {
    icon: "⚙",
    badge: "META",
    title: "Workshop, Pilots & Asc",
    accent: "#48a842",
    body: "Every run earns <strong>Cogs</strong>. Spend them in the Workshop to unlock <strong>Stoker</strong> and <strong>Ironclad</strong> Pilots, alternate Loadouts, permanent Upgrades, and climb <strong>Ascension 1–10</strong>.",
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
        <span class="codex-demo-tag">GOOD</span>
        <span>Base 20</span><span>→</span>
        <span class="step-add">+0.85 Mult</span><span>→</span>
        <span class="step-mul">×1.65 Mult</span><span>=</span>
        <strong class="tabular">61 DMG (×3.05)</strong>
      </div>
      <div class="codex-demo-row bad">
        <span class="codex-demo-tag">WEAK</span>
        <span>Base 20</span><span>→</span>
        <span class="step-mul">×1.65 Mult</span><span>→</span>
        <span class="step-add">+0.85 Mult</span><span>=</span>
        <strong class="tabular">50 DMG (×2.50)</strong>
      </div>
    </div>
    <section class="codex-asc-section" aria-label="Ascension 1 to 10 Mutators">
      <h3 class="codex-subhead">Ascension 1–10 <span class="codex-subnote">Stacking modifiers</span></h3>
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
  const filters: { id: CodexElementFilter; label: string; iconHtml: string }[] = [
    { id: "all", label: "All", iconHtml: "" },
    { id: "chrono", label: "CLOCK", iconHtml: renderElementIconHtml("chrono", 2) },
    { id: "pyro", label: "FIRE", iconHtml: renderElementIconHtml("pyro", 2) },
    { id: "aegis", label: "IRON", iconHtml: renderElementIconHtml("aegis", 2) },
    { id: "kinetic", label: "FORCE", iconHtml: renderElementIconHtml("kinetic", 2) },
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
      const statusLabel = stats.statusApplied
        ? (STATUS_LABEL[stats.statusApplied] ?? stats.statusApplied.toUpperCase())
        : "";
      const statusBadge = stats.statusApplied
        ? `<span class="codex-status-tag status-${stats.statusApplied}">${statusLabel}</span>`
        : "";
      return `
        <div class="codex-item-card" data-rarity="${rarity}" style="--card-accent:${escapeHtml(def.color)}">
          <div class="offer-card-head">
            <h4 class="offer-card-title">${escapeHtml(def.name)}${showUpgraded ? "+" : ""}</h4>
            <span class="card-cost tabular">${stats.cost}</span>
          </div>
          <div class="card-art-frame">${renderCardArtHtml(def.id, 2)}</div>
          <p class="offer-card-desc">${escapeHtml(desc)}</p>
          <div class="offer-card-meta">
            <span class="card-elem-tag" style="color:${elem.color}">${renderElementIconHtml(def.element, 2)} ${elem.label}</span>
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
              `<button type="button" class="btn btn-sm ${elementFilter === f.id ? "btn-primary" : "btn-ghost"}" data-action="codex-filter" data-filter="${f.id}">${f.iconHtml} ${escapeHtml(f.label)}</button>`,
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
    { id: "all", label: `All (${ALL_RELIC_IDS.length})` },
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
      const elemFilterLabel = def.elementFilter ? ELEMENT_META[def.elementFilter].label : "";
      return `
        <div class="codex-item-card" data-rarity="${def.rarity}" style="--card-accent:${escapeHtml(def.accentColor)}">
          <div class="offer-card-head">
            <h4 class="offer-card-title">${renderRelicIconHtml(def.id, 2)} ${escapeHtml(def.name)}</h4>
            <span class="codex-trigger-tag" style="color:${color}">${escapeHtml(TRIGGER_LABELS[def.trigger])}</span>
          </div>
          <p class="offer-card-desc">${escapeHtml(def.description)}</p>
          <div class="offer-card-meta">
            <span style="font-size:10px;text-transform:uppercase;font-weight:700;color:${color}">${def.rarity}</span>
            ${elemFilterLabel ? `<span class="card-stat-chip">${escapeHtml(elemFilterLabel)}</span>` : ""}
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
      <span style="font-size:11px;color:var(--text-muted)">Rare &amp; Mythic Gear rolls bonus affixes.</span>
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
            <span class="screen-eyebrow">Quick Reference · Press C Anytime</span>
            <h2 id="codex-title" class="screen-title">Field Manual</h2>
          </div>
          <div class="lb-tabs" role="tablist" aria-label="Field Manual sections">
            <button type="button" class="btn btn-sm ${activeTab === "mechanics" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="mechanics">Rules</button>
            <button type="button" class="btn btn-sm ${activeTab === "cards" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="cards">Cards (${ALL_CARD_IDS.length})</button>
            <button type="button" class="btn btn-sm ${activeTab === "relics" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="relics">Gear (${ALL_RELIC_IDS.length})</button>
            <button type="button" class="btn btn-sm ${activeTab === "bestiary" ? "btn-primary" : "btn-ghost"}" data-action="codex-tab" data-tab="bestiary">Enemies (${Object.keys(ENEMIES).length})</button>
          </div>
        </div>

        <div class="screen-body codex-body">
          ${bodyHtml}
        </div>

        <div class="screen-footer">
          <button type="button" class="btn btn-amber btn-sm" data-action="play-tutorial">Play Tutorial</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="close-codex">Close</button>
        </div>
      </div>
    </div>
  `;
}
