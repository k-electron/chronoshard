import { getCardDef, getCardStats, getRelicDef } from "../sim/index.js";
import type {
  CardDef,
  CardInstance,
  CardStats,
  ElementType,
  MapNodeType,
  RelicInstance,
  RelicRarity,
} from "../sim/types.js";

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export const ELEMENT_META: Record<ElementType, { label: string; symbol: string; color: string }> = {
  chrono: { label: "Chrono", symbol: "◈", color: "#38bdf8" },
  pyro: { label: "Pyro", symbol: "▲", color: "#f97316" },
  aegis: { label: "Aegis", symbol: "⬡", color: "#34d399" },
  kinetic: { label: "Kinetic", symbol: "◆", color: "#e2e8f0" },
};

export const RARITY_COLOR: Record<RelicRarity, string> = {
  common: "#94a3b8",
  rare: "#38bdf8",
  mythic: "#fbbf24",
};

export const NODE_META: Record<MapNodeType, { icon: string; label: string; desc: string }> = {
  combat: { icon: "⚔", label: "Battle", desc: "Standard encounter — earn Gold & draft a card." },
  elite: {
    icon: "☠",
    label: "Elite",
    desc: "Dangerous foe — drops a Relic, extra Gold, and rare cards.",
  },
  forge: {
    icon: "⚒",
    label: "Forge",
    desc: "Heal 25% HP and perform 2 upgrades, purges, or relic rerolls.",
  },
  vault: { icon: "✧", label: "Vault", desc: "Claim 1 of 3 high-tier Prism Relics." },
  event: { icon: "?", label: "Anomaly", desc: "Encounter a mysterious risk/reward choice." },
  boss: { icon: "❖", label: "Boss", desc: "Act guardian — defeat to advance or win the run." },
};

export function getCardSummaryStat(stats: CardStats): string {
  if (stats.baseDamage > 0) {
    return stats.projectileCount > 1
      ? `${stats.baseDamage}×${stats.projectileCount}`
      : `${stats.baseDamage} DMG`;
  }
  if (stats.aegisGain > 0) return `+${stats.aegisGain} SHD`;
  if (stats.healGain > 0) return `+${stats.healGain} HP`;
  if (stats.fluxGain > 0) return `+${stats.fluxGain} FLX`;
  if (stats.drawCards && stats.drawCards > 0) return `DRAW ${stats.drawCards}`;
  return "UTIL";
}

export function getCardDescription(def: CardDef, upgraded: boolean): string {
  return upgraded ? def.upgradedDescription : def.description;
}

export function renderRelicRackHtml(relics: readonly RelicInstance[]): string {
  if (relics.length === 0) {
    return `<span class="relic-rack-empty">No Prism Relics</span>`;
  }
  return relics
    .map((relic, idx) => {
      const def = getRelicDef(relic.defId);
      const rarityColor = RARITY_COLOR[relic.rarity];
      const affixItems = relic.affixes.map((a) => `<li>${escapeHtml(a.label)}</li>`).join("");
      const affixesHtml =
        affixItems.length > 0 ? `<ul class="relic-tooltip-affixes">${affixItems}</ul>` : "";
      return `
        <div
          class="relic-chip"
          data-relic-uid="${escapeHtml(relic.uid)}"
          data-rarity="${relic.rarity}"
          tabindex="0"
          role="note"
          aria-label="${escapeHtml(def.name)} (${relic.rarity}): ${escapeHtml(def.description)}"
        >
          <span aria-hidden="true">${escapeHtml(def.icon)}</span>
          <span class="relic-order-idx">${idx + 1}</span>
          <div class="relic-tooltip">
            <div class="relic-tooltip-head">
              <span class="relic-tooltip-name">${escapeHtml(def.name)}</span>
              <span class="relic-tooltip-rarity" style="color:${rarityColor}">${relic.rarity}</span>
            </div>
            <p class="relic-tooltip-desc">${escapeHtml(def.description)}</p>
            ${affixesHtml}
          </div>
        </div>
      `;
    })
    .join("");
}

export function renderReorderRelicStripHtml(relics: readonly RelicInstance[]): string {
  const canReorder = relics.length >= 2;
  const items = relics
    .map((relic, idx) => {
      const def = getRelicDef(relic.defId);
      const affixTitle = relic.affixes.map((a) => a.label).join(" · ");
      const fullTitle = affixTitle
        ? `${def.name} (${relic.rarity}) — ${def.description} | ${affixTitle}`
        : `${def.name} (${relic.rarity}) — ${def.description}`;
      return `
        <div class="relic-reorder-item${canReorder ? "" : " single"}" data-rarity="${relic.rarity}" title="${escapeHtml(fullTitle)}">
          <button
            type="button"
            class="relic-move-btn"
            data-action="relic-move"
            data-from="${idx}"
            data-to="${idx - 1}"
            aria-label="Move ${escapeHtml(def.name)} left"
            ${!canReorder || idx === 0 ? "disabled" : ""}
          >◀</button>
          <span aria-hidden="true">${escapeHtml(def.icon)}</span>
          <span>${escapeHtml(def.name)}</span>
          <button
            type="button"
            class="relic-move-btn"
            data-action="relic-move"
            data-from="${idx}"
            data-to="${idx + 1}"
            aria-label="Move ${escapeHtml(def.name)} right"
            ${!canReorder || idx === relics.length - 1 ? "disabled" : ""}
          >▶</button>
        </div>
      `;
    })
    .join("");

  return `
    <div class="relic-reorder-strip">
      <span class="relic-strip-label">Relic Cascade Order (L→R)</span>
      <div class="relic-strip-list">${items || `<span class="relic-rack-empty">None equipped</span>`}</div>
    </div>
  `;
}

export function renderOfferCardHtml(card: CardInstance, action: string, disabled = false): string {
  const def = getCardDef(card.defId);
  const stats = getCardStats(def, card.upgraded);
  const elem = ELEMENT_META[def.element];
  const statLabel = getCardSummaryStat(stats);
  const desc = getCardDescription(def, card.upgraded);
  const rarity = def.rarity === "starter" ? "common" : def.rarity;
  return `
    <button
      type="button"
      class="offer-card"
      data-action="${action}"
      data-card-uid="${escapeHtml(card.uid)}"
      data-rarity="${rarity}"
      style="--card-accent:${escapeHtml(def.color)}"
      ${disabled ? "disabled" : ""}
    >
      <div class="offer-card-head">
        <h3 class="offer-card-title">${escapeHtml(def.name)}${card.upgraded ? "+" : ""}</h3>
        <span class="card-cost tabular">${stats.cost}</span>
      </div>
      <p class="offer-card-desc">${escapeHtml(desc)}</p>
      <div class="offer-card-meta">
        <span class="card-elem-tag" style="color:${elem.color}">${elem.symbol} ${elem.label}</span>
        <span class="card-stat-chip">${escapeHtml(statLabel)}</span>
      </div>
    </button>
  `;
}
