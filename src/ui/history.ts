import {
  computeRunHistoryAnalytics,
  encodeBuildShareCode,
  getAspectDef,
  getAspectLoadoutDef,
  getCardDef,
  getRelicDef,
} from "../sim/index.js";
import type { AspectId, RunHistoryEntry } from "../sim/types.js";
import { ELEMENT_META, escapeHtml, formatDuration } from "./shared.js";

function formatHistoryDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function safeCardPillHtml(token: string): string {
  const upgraded = token.endsWith("+");
  const defId = upgraded ? token.slice(0, -1) : token;
  try {
    const def = getCardDef(defId);
    const elem = ELEMENT_META[def.element];
    return `<span class="history-card-pill${upgraded ? " upgraded" : ""}" style="--pill-accent:${escapeHtml(elem.color)}" title="${escapeHtml(def.description)}">${escapeHtml(elem.symbol)} ${escapeHtml(def.name)}${upgraded ? "+" : ""}</span>`;
  } catch {
    return `<span class="history-card-pill${upgraded ? " upgraded" : ""}">${escapeHtml(token)}</span>`;
  }
}

function safeRelicChipHtml(defId: string, idx: number): string {
  try {
    const def = getRelicDef(defId);
    return `<span class="history-relic-pill" title="${escapeHtml(def.description)}"><span class="history-relic-idx tabular">${idx + 1}</span><span aria-hidden="true">${escapeHtml(def.icon)}</span> ${escapeHtml(def.name)}</span>`;
  } catch {
    return `<span class="history-relic-pill"><span class="history-relic-idx tabular">${idx + 1}</span>${escapeHtml(defId)}</span>`;
  }
}

function getAspectLabel(aspect: AspectId): string {
  try {
    return getAspectDef(aspect).name;
  } catch {
    return aspect;
  }
}

export function renderHistoryModalHtml(
  history: readonly RunHistoryEntry[],
  selectedId: string | null,
  seedInputError: string | null,
): string {
  const analytics = computeRunHistoryAnalytics(history);
  const selected = history.find((h) => h.id === selectedId) ?? history[0] ?? null;

  const aspectPillsHtml = analytics.byAspect
    .map((stat) => {
      const pct = Math.round(stat.winRate * 100);
      const color = getAspectDef(stat.aspect).accentColor;
      return `
        <div class="history-aspect-pill">
          <span class="history-aspect-name" style="color:${escapeHtml(color)}">${escapeHtml(getAspectLabel(stat.aspect))}</span>
          <span class="tabular">${stat.wins}/${stat.runs} (${pct}%)</span>
          <span class="history-aspect-best tabular">Best ${stat.bestScore.toLocaleString()}</span>
        </div>
      `;
    })
    .join("");

  const listHtml =
    history.length > 0
      ? history
          .map((entry) => {
            const isSelected = selected?.id === entry.id;
            const loadoutName = getAspectLoadoutDef(entry.aspect, entry.loadout).name;
            return `
              <button
                type="button"
                class="history-row${isSelected ? " active" : ""}${entry.won ? " won" : " lost"}"
                data-action="select-history"
                data-history-id="${escapeHtml(entry.id)}"
              >
                <div class="history-row-top">
                  <span class="history-outcome-badge ${entry.won ? "won" : "lost"}">${entry.won ? "WIN" : `A${entry.actReached}-${Math.max(1, entry.floorReached)}`}</span>
                  <strong class="tabular">${entry.score.toLocaleString()}</strong>
                  <span class="history-row-date">${escapeHtml(formatHistoryDate(entry.timestamp))}</span>
                </div>
                <div class="history-row-sub">
                  <span>${escapeHtml(getAspectLabel(entry.aspect))} · ${escapeHtml(loadoutName)}${entry.ascension > 0 ? ` · Asc ${entry.ascension}` : ""}</span>
                  <span class="tabular">${entry.relics.length}R / ${entry.deck.length}C</span>
                </div>
              </button>
            `;
          })
          .join("")
      : `<div class="lb-empty history-empty">No completed runs recorded yet. Finish a Standard or Daily run to populate your archive and inspect winning builds!</div>`;

  let detailHtml = `<div class="lb-empty history-empty">Select a run on the left to inspect its Relic Cascade, Deck list, and shareable seed code.</div>`;
  if (selected) {
    const aspectDef = getAspectDef(selected.aspect);
    const loadoutDef = getAspectLoadoutDef(selected.aspect, selected.loadout);
    const shareCode = encodeBuildShareCode({
      seed: selected.seed,
      aspect: selected.aspect,
      loadout: selected.loadout,
      ascension: selected.ascension,
    });
    const relicsHtml =
      selected.relics.length > 0
        ? selected.relics.map((r, i) => safeRelicChipHtml(r, i)).join("")
        : `<span class="history-muted">None equipped</span>`;
    const deckHtml =
      selected.deck.length > 0
        ? selected.deck.map((c) => safeCardPillHtml(c)).join("")
        : `<span class="history-muted">Empty deck</span>`;

    detailHtml = `
      <div class="history-detail-head">
        <div>
          <div class="history-detail-title">
            <span class="history-outcome-badge ${selected.won ? "won" : "lost"}">${selected.won ? "VICTORY" : "DEFEAT"}</span>
            <h3 style="color:${escapeHtml(aspectDef.accentColor)}">${escapeHtml(aspectDef.name)} · ${escapeHtml(loadoutDef.name)}</h3>
            ${selected.ascension > 0 ? `<span class="hud-asc-badge tabular">A${selected.ascension}</span>` : ""}
          </div>
          <div class="history-detail-meta tabular">
            ${selected.mode === "daily" && selected.dailyDate ? `Daily ${escapeHtml(selected.dailyDate)}` : "Standard Run"} · ${escapeHtml(formatHistoryDate(selected.timestamp))} · ${escapeHtml(selected.causeOfEnd)}
          </div>
        </div>
        <div class="history-detail-actions">
          <button id="btn-copy-build" type="button" class="btn btn-amber btn-sm" data-action="copy-build">Copy Build Card</button>
          <button id="btn-replay-seed" type="button" class="btn btn-primary btn-sm" data-action="replay-history-seed">Replay Seed</button>
        </div>
      </div>

      <div class="history-detail-stats tabular">
        <div class="history-stat-cell"><span>Score</span><strong>${selected.score.toLocaleString()}</strong></div>
        <div class="history-stat-cell"><span>Reached</span><strong>Act ${selected.actReached}-${Math.max(1, selected.floorReached)}</strong></div>
        <div class="history-stat-cell"><span>Duration</span><strong>${formatDuration(selected.durationMs)}</strong></div>
        <div class="history-stat-cell"><span>Slain</span><strong>${selected.enemiesSlain}</strong></div>
        <div class="history-stat-cell"><span>Max Combo</span><strong>${selected.maxCombo}×</strong></div>
        <div class="history-stat-cell"><span>Max Hit</span><strong>${selected.maxHit}</strong></div>
      </div>

      <div class="history-share-line">
        <span class="history-share-label">Build Code</span>
        <code class="history-share-code tabular">${escapeHtml(shareCode)}</code>
      </div>

      <div class="history-section">
        <p class="section-label">Relic Cascade Order (${selected.relics.length})</p>
        <div class="history-pill-wrap">${relicsHtml}</div>
      </div>

      <div class="history-section">
        <p class="section-label">Final Deck (${selected.deck.length})</p>
        <div class="history-pill-wrap">${deckHtml}</div>
      </div>
    `;
  }

  return `
    <div id="overlay-history" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="history-title">
      <div class="screen-shell history-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Archive, Analytics &amp; Seeded Runs</span>
            <h2 id="history-title" class="screen-title">Run History &amp; Build Inspector</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip"><span>RUNS</span><strong class="tabular">${analytics.totalRuns}</strong></div>
            <div class="stat-chip dust"><span>WIN RATE</span><strong class="tabular">${Math.round(analytics.winRate * 100)}%</strong></div>
            <div class="stat-chip gold"><span>BEST</span><strong class="tabular">${analytics.bestScore.toLocaleString()}</strong></div>
            <div class="stat-chip"><span>PEAK HIT</span><strong class="tabular">${analytics.bestHit}</strong></div>
          </div>
        </div>

        <div class="screen-body history-body">
          <div class="history-analytics-row">
            <div class="history-aspect-list">${aspectPillsHtml}</div>
            <div class="seed-launch-row">
              <label class="sr-only" for="history-seed-input">Build share code or custom seed</label>
              <input
                id="history-seed-input"
                class="text-input tabular"
                type="text"
                maxlength="48"
                placeholder="Paste CSB1:... code or custom seed"
              />
              <button id="btn-launch-seed" type="button" class="btn btn-primary btn-sm" data-action="launch-seeded-build">
                Launch Seed
              </button>
            </div>
          </div>
          ${seedInputError ? `<div class="history-seed-error">${escapeHtml(seedInputError)}</div>` : ""}

          <div class="history-split">
            <div class="history-list" role="region" aria-label="Past runs list" tabindex="0">
              ${listHtml}
            </div>
            <div class="history-detail" role="region" aria-label="Build details" tabindex="0">
              ${detailHtml}
            </div>
          </div>
        </div>

        <div class="screen-footer">
          <span class="history-footer-note">Stores your latest 30 Standard/Daily runs locally (and syncs via Puter Cloud merge).</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="close-history">Close</button>
        </div>
      </div>
    </div>
  `;
}
