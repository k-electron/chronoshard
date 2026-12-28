import type { DailyChallengeInfo, LeaderboardEntry } from "../net/api.js";
import {
  ACTION_META,
  ACTION_ORDER,
  ASPECT_ORDER,
  CYCLE_HAND_COST,
  SANCTUM_UPGRADE_ORDER,
  type SaveDiffSummary,
  formatKeyCodeLabel,
  getActiveAscensionMutators,
  getAscensionMutator,
  getAspectDef,
  getAspectLoadouts,
  getRelicDef,
  getSelectableNodeIds,
  getUpgradeCost,
  getUpgradeDef,
  getUpgradeLevel,
  isLoadoutUnlocked,
  resolveKeyBindings,
} from "../sim/index.js";
import type {
  ActionId,
  AspectId,
  CardInstance,
  GameSettings,
  MapNode,
  RunState,
  SanctumSave,
} from "../sim/types.js";
import {
  NODE_META,
  RARITY_COLOR,
  escapeHtml,
  formatDuration,
  renderOfferCardHtml,
  renderReorderRelicStripHtml,
} from "./shared.js";

export type ForgeTab = "upgrade" | "purge" | "reroll";
export type DeckViewKind = "deck" | "draw" | "discard" | "exhaust";

export interface ResumableRunInfo {
  readonly act: number;
  readonly floor: number;
  readonly aspect: AspectId;
  readonly hp: number;
  readonly maxHp: number;
  readonly mode: "standard" | "daily";
}

export type CloudSyncUiState = "guest" | "loading" | "synced" | "syncing" | "conflict" | "error";

export interface CloudUiStatus {
  readonly state: CloudSyncUiState;
  readonly username: string | null;
  readonly lastSyncedAt: string | null;
  readonly revision: number;
  readonly message: string | null;
}

export interface CloudConflictState {
  readonly localSummary: SaveDiffSummary;
  readonly remoteSummary: SaveDiffSummary;
  readonly reason: string;
  readonly deviceLabel: string;
}

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return "Unknown";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCloudBadgeLabel(status: CloudUiStatus): string {
  switch (status.state) {
    case "loading":
      return "Checking…";
    case "syncing":
      return "Syncing…";
    case "synced":
      return status.revision > 0 ? `Synced · rev ${status.revision}` : "Synced";
    case "conflict":
      return "Conflict";
    case "error":
      return "Sync Error";
    default:
      return "Local Save";
  }
}

export function renderTitleScreenHtml(
  save: SanctumSave,
  daily: DailyChallengeInfo | null,
  controlsOpen: boolean,
  backend: string,
  resumableRun: ResumableRunInfo | null = null,
  cloudStatus: CloudUiStatus = {
    state: "guest",
    username: null,
    lastSyncedAt: null,
    revision: 0,
    message: null,
  },
  pwaInstallAvailable = false,
): string {
  const aspect = getAspectDef(save.selectedAspect);
  const bindings = resolveKeyBindings(save.settings.keyBindings);
  const dailyBadge = daily
    ? `<div class="title-badge daily-badge" title="${escapeHtml(daily.modifierDesc)}">
         <span class="dot"></span>
         <span>DAILY <strong>${escapeHtml(daily.date)}</strong> · ${escapeHtml(daily.modifierName)}</span>
       </div>`
    : `<div class="title-badge daily-badge">
         <span class="dot"></span>
         <span>DAILY <strong>Loading…</strong></span>
       </div>`;

  const moveLabel = `${formatKeyCodeLabel(bindings.moveUp)}${formatKeyCodeLabel(bindings.moveLeft)}${formatKeyCodeLabel(bindings.moveDown)}${formatKeyCodeLabel(bindings.moveRight)}`;
  const castLabel = `${formatKeyCodeLabel(bindings.cast1)}–${formatKeyCodeLabel(bindings.cast4)}`;

  const controlsDrawer = controlsOpen
    ? `<div class="controls-drawer" role="region" aria-label="Controls reference">
         <div class="ctrl-row"><span class="kbd">${escapeHtml(moveLabel)}</span><span>Move (Time flows)</span></div>
         <div class="ctrl-row"><span class="kbd">MOUSE</span><span>Aim shard arc</span></div>
         <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.dash))}</span><span>Phase Dash / i-frames</span></div>
         <div class="ctrl-row"><span class="kbd">${escapeHtml(castLabel)}</span><span>Cast card slot</span></div>
         <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.cycleHand))}</span><span>Cycle hand</span></div>
         <div class="ctrl-row"><span class="kbd">ESC</span><span>Pause · <span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.mute))}</span> Mute</span></div>
       </div>`
    : "";

  const continueRow = resumableRun
    ? `<div class="title-continue-row">
         <button id="btn-continue-run" type="button" class="btn btn-amber btn-continue" data-action="continue-run">
           <span>Continue Run</span>
           <span class="continue-meta tabular">Act ${resumableRun.act}${resumableRun.floor > 0 ? `-${resumableRun.floor}` : " · Start"} · ${Math.ceil(resumableRun.hp)}/${resumableRun.maxHp} HP</span>
         </button>
       </div>`
    : "";

  const cloudBar = cloudStatus.username
    ? `<div class="cloud-bar signed-in ${cloudStatus.state === "conflict" ? "conflict" : cloudStatus.state === "error" ? "error" : ""}">
         <div class="cloud-bar-info">
           <span class="cloud-dot ${escapeHtml(cloudStatus.state)}" aria-hidden="true"></span>
           <span>Puter · <strong>@${escapeHtml(cloudStatus.username)}</strong> · <span class="cloud-status-label">${escapeHtml(formatCloudBadgeLabel(cloudStatus))}</span></span>
         </div>
         <div class="cloud-bar-actions">
           ${
             pwaInstallAvailable
               ? `<button id="btn-install-pwa" type="button" class="btn btn-amber btn-sm" data-action="install-pwa">Install App</button>`
               : ""
           }
           ${
             cloudStatus.state === "conflict"
               ? `<button type="button" class="btn btn-amber btn-sm" data-action="open-conflict">Resolve</button>`
               : `<button type="button" class="btn btn-ghost btn-sm" data-action="puter-sync" ${cloudStatus.state === "syncing" ? "disabled" : ""}>Sync</button>`
           }
           <button type="button" class="btn btn-ghost btn-sm" data-action="puter-signout">Sign Out</button>
         </div>
       </div>`
    : `<div class="cloud-bar">
         <div class="cloud-bar-info">
           <span class="cloud-dot ${escapeHtml(cloudStatus.state)}" aria-hidden="true"></span>
           <span>Guest · <strong>Local Save</strong>${cloudStatus.state === "error" && cloudStatus.message ? ` · <span class="cloud-err-inline">${escapeHtml(cloudStatus.message)}</span>` : ""}</span>
         </div>
         <div class="cloud-bar-actions">
           ${
             pwaInstallAvailable
               ? `<button id="btn-install-pwa" type="button" class="btn btn-amber btn-sm" data-action="install-pwa">Install App</button>`
               : ""
           }
           <button id="btn-puter-signin" type="button" class="btn btn-ghost btn-sm" data-action="puter-signin" ${cloudStatus.state === "loading" ? "disabled" : ""}>
             ${cloudStatus.state === "loading" ? "Connecting…" : "Sign in with Puter"}
           </button>
         </div>
       </div>`;

  return `
    <div id="overlay-title" class="overlay-screen overlay-title">
      <div class="title-card">
        <div class="title-emblem" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="54" height="54">
            <defs>
              <linearGradient id="cs-title-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#67e8f9" />
                <stop offset="50%" stop-color="#38bdf8" />
                <stop offset="100%" stop-color="#fbbf24" />
              </linearGradient>
            </defs>
            <polygon points="32,3 57,32 32,61 7,32" fill="rgba(12,24,44,0.7)" stroke="url(#cs-title-grad)" stroke-width="2.5" />
            <polygon points="32,14 46,32 32,50 18,32" fill="url(#cs-title-grad)" opacity="0.88" />
            <circle cx="32" cy="32" r="5" fill="#05070c" />
          </svg>
        </div>

        <h1 class="title-heading">CHRONOSHARD</h1>
        <p class="title-tagline">Time Moves When You Do</p>

        <div class="title-badges">
          ${dailyBadge}
          <div class="title-badge">
            <span class="dot" style="background:${escapeHtml(aspect.accentColor)};box-shadow:0 0 8px ${escapeHtml(aspect.color)}"></span>
            <span>ASPECT <strong>${escapeHtml(aspect.name)}</strong>${save.selectedAscension > 0 ? ` · A${save.selectedAscension}` : ""}</span>
          </div>
          <div class="title-badge">
            <span>DUST <strong class="tabular">${save.chronodust}</strong></span>
          </div>
        </div>

        ${continueRow}

        <div class="title-actions-primary">
          <button id="btn-play-standard" type="button" class="btn btn-primary" data-action="play-standard">
            Play Standard
          </button>
          <button id="btn-play-daily" type="button" class="btn btn-amber" data-action="play-daily">
            Daily Run
          </button>
        </div>

        <div class="title-actions-tutorial">
          <button id="btn-play-tutorial" type="button" class="btn btn-tutorial" data-action="play-tutorial">
            <span>Guided Tutorial</span>
            <span class="tutorial-pill ${save.tutorialCompleted ? "done" : ""}">
              ${save.tutorialCompleted ? "✓ MASTERED" : "START HERE · +50 ✦"}
            </span>
          </button>
        </div>

        ${
          !save.tutorialCompleted && save.totalRuns === 0 && !resumableRun
            ? `<div class="title-first-visit">
                 New to CHRONOSHARD? Play the 7-stage <strong>Chrono Crucible</strong> to master Time Dilation, Reactions &amp; Relic Cascades!
               </div>`
            : ""
        }

        <div class="title-actions-secondary">
          <button id="btn-open-codex" type="button" class="btn btn-ghost" data-action="open-codex">
            Codex
          </button>
          <button id="btn-open-sanctum" type="button" class="btn btn-ghost" data-action="open-sanctum">
            Sanctum
          </button>
          <button id="btn-open-history" type="button" class="btn btn-ghost" data-action="open-history">
            History
          </button>
          <button id="btn-open-leaderboard" type="button" class="btn btn-ghost" data-action="open-leaderboard">
            Leaderboard
          </button>
          <button id="btn-open-settings" type="button" class="btn btn-ghost" data-action="open-settings">
            Settings
          </button>
          <button
            id="btn-toggle-controls"
            type="button"
            class="btn btn-ghost"
            data-action="toggle-controls"
            aria-expanded="${controlsOpen ? "true" : "false"}"
          >
            Controls
          </button>
        </div>

        ${controlsDrawer}
        ${cloudBar}

        <div class="title-meta tabular">
          <span>Best ${save.bestScore.toLocaleString()}</span>
          <span>Wins ${save.victories}/${save.totalRuns}</span>
          <span>Renderer ${escapeHtml(backend.toUpperCase())}</span>
        </div>
      </div>
    </div>
  `;
}

export function renderMapOverlayHtml(run: RunState): string {
  const selectable = new Set(getSelectableNodeIds(run.map, run.currentNodeId, run.visitedNodeIds));
  const visited = new Set(run.visitedNodeIds);
  const byId = new Map<string, MapNode>();
  for (const node of run.map.nodes) {
    byId.set(node.id, node);
  }

  // Horizontal layout: row 0 on the left (7%) -> row 5 boss on the right (93%)
  const mapPos = (node: MapNode): { leftPct: number; topPct: number } => {
    const leftPct = 7 + node.y * 86;
    const topPct = 14 + node.x * 72;
    return { leftPct, topPct };
  };

  const edgesSvg = run.map.nodes
    .flatMap((from) =>
      from.nextIds.map((nextId) => {
        const to = byId.get(nextId);
        if (!to) return "";
        const p1 = mapPos(from);
        const p2 = mapPos(to);
        const isVisitedEdge = visited.has(from.id) && visited.has(to.id);
        const isReachableEdge = from.id === run.currentNodeId && selectable.has(to.id);
        const cls = isReachableEdge
          ? "map-edge reachable"
          : isVisitedEdge
            ? "map-edge visited"
            : "map-edge";
        const mx = (p1.leftPct + p2.leftPct) * 0.5;
        return `<path class="${cls}" d="M ${p1.leftPct} ${p1.topPct} C ${mx} ${p1.topPct}, ${mx} ${p2.topPct}, ${p2.leftPct} ${p2.topPct}" vector-effect="non-scaling-stroke" />`;
      }),
    )
    .join("");

  const nodesHtml = run.map.nodes
    .map((node) => {
      const meta = NODE_META[node.type];
      const pos = mapPos(node);
      const isSelectable = selectable.has(node.id);
      const isCurrent = node.id === run.currentNodeId;
      const isVisited = visited.has(node.id);
      const cls = [
        "map-node",
        isSelectable ? "selectable" : "",
        isCurrent ? "current" : "",
        isVisited && !isCurrent ? "visited" : "",
        !isSelectable && !isVisited ? "locked" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `
        <button
          type="button"
          class="${cls}"
          data-action="select-node"
          data-node-id="${escapeHtml(node.id)}"
          data-type="${node.type}"
          style="left:${pos.leftPct}%;top:${pos.topPct}%;"
          title="${escapeHtml(meta.label)} — ${escapeHtml(meta.desc)}"
          aria-label="${escapeHtml(meta.label)} (Row ${node.row + 1})${isSelectable ? ", selectable" : isVisited ? ", visited" : ", locked"}"
          ${isSelectable ? "" : "disabled"}
        >
          <span class="map-node-icon" aria-hidden="true">${meta.icon}</span>
          <span class="map-node-label">${meta.label}</span>
        </button>
      `;
    })
    .join("");

  const eventBanner = run.lastEventResult
    ? `<div class="event-result-banner">${escapeHtml(run.lastEventResult)}</div>`
    : "";

  return `
    <div id="overlay-map" class="overlay-screen">
      <div class="screen-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">${run.mode === "daily" ? "Daily Challenge" : "Standard Run"} · ${run.aspect.toUpperCase()}${run.ascension > 0 ? ` · Ascension ${run.ascension}` : ""}</span>
            <h2 class="screen-title">${escapeHtml(run.map.title)}</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip hp"><span>HP</span><strong class="tabular">${Math.ceil(run.hp)}/${run.maxHp}</strong></div>
            <div class="stat-chip gold"><span>GOLD</span><strong class="tabular">${run.gold}</strong></div>
            <button type="button" class="stat-chip stat-chip-btn" data-action="open-deck" title="Inspect your Deck (Tab)"><span>DECK</span><strong class="tabular">${run.deck.length}</strong></button>
            <div class="stat-chip"><span>SCORE</span><strong class="tabular">${run.score.toLocaleString()}</strong></div>
          </div>
        </div>

        <div class="screen-body">
          ${renderReorderRelicStripHtml(run.relics)}
          ${eventBanner}
          <div class="map-stage" role="region" aria-label="Act progression map">
            <svg class="map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              ${edgesSvg}
            </svg>
            ${nodesHtml}
          </div>
        </div>

        <div class="screen-footer">
          <span class="text-muted" style="font-size:11.5px;color:var(--text-secondary)">
            Choose a pulsing cyan node to advance. Reorder relics left→right so +Mult triggers before ×Mult.
          </span>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-ghost btn-sm" data-action="open-codex">Codex</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="pause-open">Menu</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderRewardOverlayHtml(run: RunState): string {
  const reward = run.reward;
  if (!reward) return "";

  const relicSection = reward.relics
    .map((relic) => {
      const def = getRelicDef(relic.defId);
      const color = RARITY_COLOR[relic.rarity];
      const affixes = relic.affixes.map((a) => `<span>${escapeHtml(a.label)}</span>`).join(" · ");
      return `
        <div class="relic-drop-banner" data-rarity="${relic.rarity}">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="font-size:20px" aria-hidden="true">${escapeHtml(def.icon)}</span>
              <strong style="font-size:14px">${escapeHtml(def.name)}</strong>
              <span style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:${color}">${relic.rarity}</span>
            </div>
            <div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px;">${escapeHtml(def.description)}</div>
            ${affixes ? `<div style="font-size:10.5px;color:var(--cyan-bright);margin-top:3px;font-family:var(--font-mono)">${affixes}</div>` : ""}
          </div>
          <button
            type="button"
            class="btn ${reward.relicClaimed ? "btn-ghost" : "btn-amber"} btn-sm"
            data-action="claim-relic"
            data-relic-uid="${escapeHtml(relic.uid)}"
            ${reward.relicClaimed ? "disabled" : ""}
          >
            ${reward.relicClaimed ? "Claimed" : "Claim Relic"}
          </button>
        </div>
      `;
    })
    .join("");

  const cardGrid = reward.cards
    .map((card) => renderOfferCardHtml(card, "claim-card", reward.cardClaimed))
    .join("");

  return `
    <div id="overlay-reward" class="overlay-screen">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">${reward.sourceType === "boss" ? "Boss Vanquished" : reward.sourceType === "elite" ? "Elite Cleared" : "Arena Cleared"}</span>
            <h2 class="screen-title">Spoils of the Prism</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip gold"><span>+${reward.gold} GOLD</span></div>
            <div class="stat-chip hp"><span>HP</span><strong class="tabular">${Math.ceil(run.hp)}/${run.maxHp}</strong></div>
          </div>
        </div>

        <div class="screen-body">
          ${renderReorderRelicStripHtml(run.relics)}
          ${relicSection}
          <p class="section-label">${reward.cardClaimed ? "Card Added to Deck" : "Draft 1 Card to Add to Your Deck"}</p>
          <div class="reward-grid">${cardGrid}</div>
        </div>

        <div class="screen-footer">
          <button type="button" class="btn btn-ghost btn-sm" data-action="skip-reward">Skip Remaining</button>
          <button id="btn-reward-continue" type="button" class="btn btn-primary" data-action="proceed-map">
            ${reward.sourceType === "boss" ? (run.act >= run.maxActs ? "Claim Victory" : "Enter Next Act") : "Continue to Map"}
          </button>
        </div>
      </div>
    </div>
  `;
}

export function renderForgeOverlayHtml(run: RunState, activeTab: ForgeTab): string {
  const canAct = run.forgeActionsLeft > 0;
  let contentHtml = "";

  if (activeTab === "upgrade") {
    const unupgraded = run.deck.filter((c) => !c.upgraded);
    contentHtml =
      unupgraded.length > 0
        ? `<div class="forge-grid">${unupgraded.map((c) => renderOfferCardHtml(c, "forge-upgrade", !canAct)).join("")}</div>`
        : `<div class="lb-empty">All cards in your deck are already upgraded.</div>`;
  } else if (activeTab === "purge") {
    const tooSmall = run.deck.length <= 4;
    contentHtml = `<div class="forge-grid">${run.deck
      .map((c) => renderOfferCardHtml(c, "forge-purge", !canAct || tooSmall))
      .join("")}</div>`;
  } else {
    contentHtml = `<div class="reward-grid">${run.relics
      .map((r) => {
        const def = getRelicDef(r.defId);
        const color = RARITY_COLOR[r.rarity];
        const affixes = r.affixes.map((a) => `<li>${escapeHtml(a.label)}</li>`).join("");
        return `
          <button
            type="button"
            class="offer-card"
            data-action="forge-reroll"
            data-relic-uid="${escapeHtml(r.uid)}"
            data-rarity="${r.rarity}"
            style="--card-accent:${color}"
            ${!canAct ? "disabled" : ""}
          >
            <div class="offer-card-head">
              <h3 class="offer-card-title">${escapeHtml(def.icon)} ${escapeHtml(def.name)}</h3>
              <span style="font-size:10px;font-weight:700;text-transform:uppercase;color:${color}">${r.rarity}</span>
            </div>
            <p class="offer-card-desc">${escapeHtml(def.description)}</p>
            ${affixes ? `<ul class="affix-list">${affixes}</ul>` : ""}
          </button>
        `;
      })
      .join("")}</div>`;
  }

  return `
    <div id="overlay-forge" class="overlay-screen">
      <div class="screen-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Molten Sanctuary · +25% HP Restored</span>
            <h2 class="screen-title">The Chrono Forge</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip dust"><span>ACTIONS</span><strong class="tabular">${run.forgeActionsLeft}</strong></div>
            <div class="stat-chip hp"><span>HP</span><strong class="tabular">${Math.ceil(run.hp)}/${run.maxHp}</strong></div>
            <div class="stat-chip"><span>DECK</span><strong class="tabular">${run.deck.length}</strong></div>
          </div>
        </div>

        <div class="screen-body">
          ${renderReorderRelicStripHtml(run.relics)}
          <div class="forge-tabs" role="tablist" aria-label="Forge actions">
            <button type="button" class="btn btn-sm forge-tab ${activeTab === "upgrade" ? "active" : ""}" data-action="forge-tab" data-tab="upgrade">Upgrade Card</button>
            <button type="button" class="btn btn-sm forge-tab ${activeTab === "purge" ? "active" : ""}" data-action="forge-tab" data-tab="purge">Purge Card (min 4)</button>
            <button type="button" class="btn btn-sm forge-tab ${activeTab === "reroll" ? "active" : ""}" data-action="forge-tab" data-tab="reroll">Reroll Relic</button>
          </div>
          ${contentHtml}
        </div>

        <div class="screen-footer">
          <span style="font-size:11.5px;color:var(--text-secondary)">
            ${canAct ? "Select a card or relic above to temper your build." : "Forge charges spent. Ready to depart."}
          </span>
          <button type="button" class="btn btn-primary" data-action="proceed-map">Continue to Map</button>
        </div>
      </div>
    </div>
  `;
}

export function renderVaultOverlayHtml(run: RunState): string {
  const relicsHtml = run.vaultRelics
    .map((relic) => {
      const def = getRelicDef(relic.defId);
      const color = RARITY_COLOR[relic.rarity];
      const affixes = relic.affixes.map((a) => `<li>${escapeHtml(a.label)}</li>`).join("");
      return `
        <button
          type="button"
          class="offer-card"
          data-action="claim-vault-relic"
          data-relic-uid="${escapeHtml(relic.uid)}"
          data-rarity="${relic.rarity}"
          style="--card-accent:${color}"
        >
          <div class="offer-card-head">
            <h3 class="offer-card-title"><span aria-hidden="true">${escapeHtml(def.icon)}</span> ${escapeHtml(def.name)}</h3>
            <span style="font-size:10px;font-weight:700;text-transform:uppercase;color:${color}">${relic.rarity}</span>
          </div>
          <p class="offer-card-desc">${escapeHtml(def.description)}</p>
          ${affixes ? `<ul class="affix-list">${affixes}</ul>` : ""}
        </button>
      `;
    })
    .join("");

  return `
    <div id="overlay-vault" class="overlay-screen">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Sealed Prism Reliquary</span>
            <h2 class="screen-title">Choose a High-Tier Relic</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip hp"><span>HP</span><strong class="tabular">${Math.ceil(run.hp)}/${run.maxHp}</strong></div>
          </div>
        </div>

        <div class="screen-body">
          ${renderReorderRelicStripHtml(run.relics)}
          <div class="reward-grid">${relicsHtml}</div>
        </div>

        <div class="screen-footer">
          <span style="font-size:11.5px;color:var(--text-secondary)">Select one relic to claim and continue to the map.</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="proceed-map">Leave Vault</button>
        </div>
      </div>
    </div>
  `;
}

export function renderEventOverlayHtml(run: RunState): string {
  const ev = run.currentEvent;
  if (!ev) return "";

  const choicesHtml = ev.choices
    .map((choice) => {
      const lacksGold = choice.requiresGold !== undefined && run.gold < choice.requiresGold;
      const lacksHp = choice.requiresMinHp !== undefined && run.hp < choice.requiresMinHp;
      const disabled = lacksGold || lacksHp;
      const costTag = choice.costLabel
        ? `<span style="font-size:11px;color:${disabled ? "#fb7185" : "var(--amber-bright)"}">${escapeHtml(choice.costLabel)}</span>`
        : "";
      return `
        <button
          type="button"
          class="event-choice-btn"
          data-action="choose-event"
          data-choice-id="${escapeHtml(choice.id)}"
          ${disabled ? "disabled" : ""}
        >
          <div class="event-choice-head">
            <span>${escapeHtml(choice.label)}</span>
            ${costTag}
          </div>
          <span class="event-choice-desc">${escapeHtml(choice.description)}</span>
        </button>
      `;
    })
    .join("");

  return `
    <div id="overlay-event" class="overlay-screen">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Temporal Anomaly</span>
            <h2 class="screen-title">${escapeHtml(ev.title)}</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip hp"><span>HP</span><strong class="tabular">${Math.ceil(run.hp)}/${run.maxHp}</strong></div>
            <div class="stat-chip gold"><span>GOLD</span><strong class="tabular">${run.gold}</strong></div>
          </div>
        </div>

        <div class="screen-body">
          <p class="event-flavor" style="border-left-color:${escapeHtml(ev.accentColor)}">${escapeHtml(ev.flavor)}</p>
          <div class="event-choices">${choicesHtml}</div>
        </div>

        <div class="screen-footer">
          <span style="font-size:11px;color:var(--text-muted)">Choices apply immediately and return to the map.</span>
        </div>
      </div>
    </div>
  `;
}

export function renderSanctumOverlayHtml(
  save: SanctumSave,
  exportedCode: string,
  cloudStatus: CloudUiStatus = {
    state: "guest",
    username: null,
    lastSyncedAt: null,
    revision: 0,
    message: null,
  },
): string {
  const maxAsc = save.victories > 0 ? Math.min(10, save.bestAscension + 1) : 0;

  const aspectsHtml = ASPECT_ORDER.map((id) => {
    const def = getAspectDef(id);
    const unlocked = save.unlockedAspects.includes(id);
    const selected = save.selectedAspect === id;
    const canAfford = save.chronodust >= def.unlockCost;
    const loadoutsHtml = unlocked
      ? `<div class="loadout-row" role="group" aria-label="${escapeHtml(def.name)} loadouts">
          ${getAspectLoadouts(id)
            .map((lo) => {
              const loUnlocked = isLoadoutUnlocked(save, id, lo.id);
              const loActive = (save.selectedLoadouts[id] ?? "standard") === lo.id;
              const loAffordable = save.chronodust >= lo.unlockCost;
              const loControl = loActive
                ? `<span class="loadout-active-badge">Active</span>`
                : loUnlocked
                  ? `<button type="button" class="btn btn-ghost btn-sm loadout-btn" data-action="select-loadout" data-aspect="${id}" data-loadout="${lo.id}">Equip</button>`
                  : `<button type="button" class="btn btn-amber btn-sm loadout-btn" data-action="unlock-loadout" data-aspect="${id}" data-loadout="${lo.id}" ${!loAffordable ? "disabled" : ""}>Unlock ${lo.unlockCost} ✦</button>`;
              return `
                <div class="loadout-chip ${loActive ? "active" : ""} ${!loUnlocked ? "locked" : ""}">
                  <div class="loadout-info">
                    <div class="loadout-head">
                      <span class="loadout-tier">${lo.id === "standard" ? "Standard" : "Alternate"}</span>
                      <strong>${escapeHtml(lo.name)}</strong>
                    </div>
                    <span class="loadout-sub">${escapeHtml(lo.subtitle)}</span>
                  </div>
                  ${loControl}
                </div>
              `;
            })
            .join("")}
        </div>`
      : "";
    return `
      <div class="aspect-card ${selected ? "selected" : ""}">
        <div class="aspect-card-head">
          <div style="min-width:0">
            <h4 style="color:${escapeHtml(def.accentColor)}">${escapeHtml(def.name)}</h4>
            <p>${escapeHtml(def.description)}</p>
          </div>
          <button
            type="button"
            class="btn btn-sm ${selected ? "btn-primary" : unlocked ? "btn-ghost" : "btn-amber"}"
            data-action="${unlocked ? "select-aspect" : "unlock-aspect"}"
            data-aspect="${id}"
            ${!unlocked && !canAfford ? "disabled" : ""}
          >
            ${selected ? "Selected" : unlocked ? "Equip" : `Unlock ${def.unlockCost}`}
          </button>
        </div>
        ${loadoutsHtml}
      </div>
    `;
  }).join("");

  const activeMutators = getActiveAscensionMutators(save.selectedAscension);
  const a1Preview = getAscensionMutator(1);
  const ascMutatorsHtml =
    activeMutators.length > 0
      ? activeMutators
          .map(
            (m) =>
              `<span class="asc-mutator-pill" title="${escapeHtml(m.description)}"><strong>A${m.tier}</strong> ${escapeHtml(m.name)} <span class="asc-mut-tag">${escapeHtml(m.shortTag)}</span></span>`,
          )
          .join("")
      : a1Preview
        ? `<span class="asc-mutator-pill preview" title="${escapeHtml(a1Preview.description)}"><strong>A1 Preview</strong> ${escapeHtml(a1Preview.name)} · ${escapeHtml(a1Preview.description)}</span>`
        : "";

  const upgradesHtml = SANCTUM_UPGRADE_ORDER.map((id) => {
    const def = getUpgradeDef(id);
    const lvl = getUpgradeLevel(save, id);
    const maxed = lvl >= def.maxLevel;
    const cost = getUpgradeCost(save, id);
    const canAfford = !maxed && save.chronodust >= cost;
    const pips = Array.from(
      { length: def.maxLevel },
      (_, idx) => `<span class="pip ${idx < lvl ? "filled" : ""}"></span>`,
    ).join("");
    return `
      <div class="upgrade-card">
        <div class="upgrade-head">
          <span>${escapeHtml(def.icon)} ${escapeHtml(def.name)}</span>
          <span class="tabular" style="font-size:10.5px;color:var(--cyan-bright)">+${lvl * def.valuePerLevel}${escapeHtml(def.unit)}</span>
        </div>
        <div class="upgrade-desc">${escapeHtml(def.description)}</div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto">
          <div class="pip-row" aria-label="Level ${lvl} of ${def.maxLevel}">${pips}</div>
          <button
            type="button"
            class="btn btn-sm ${maxed ? "btn-ghost" : "btn-primary"}"
            data-action="buy-upgrade"
            data-upgrade="${id}"
            ${!canAfford ? "disabled" : ""}
          >
            ${maxed ? "Max" : `${cost} ✦`}
          </button>
        </div>
      </div>
    `;
  }).join("");

  const puterBlock = cloudStatus.username
    ? `<div class="sanctum-cloud-box signed-in ${escapeHtml(cloudStatus.state)}">
         <div class="sanctum-cloud-head">
           <span class="sanctum-cloud-title">
             <span class="cloud-dot ${escapeHtml(cloudStatus.state)}" aria-hidden="true"></span>
             Puter Cloud · @${escapeHtml(cloudStatus.username)}
           </span>
           <span class="sanctum-cloud-pill tabular">${escapeHtml(formatCloudBadgeLabel(cloudStatus))}</span>
         </div>
         <div class="sanctum-cloud-sub">
           Last synced: ${escapeHtml(formatSyncTimestamp(cloudStatus.lastSyncedAt))}${cloudStatus.message ? ` · ${escapeHtml(cloudStatus.message)}` : ""}
         </div>
         <div class="sanctum-cloud-actions">
           ${
             cloudStatus.state === "conflict"
               ? `<button type="button" class="btn btn-amber btn-sm" data-action="open-conflict">Resolve Conflict</button>`
               : `<button type="button" class="btn btn-primary btn-sm" data-action="puter-sync" ${cloudStatus.state === "syncing" ? "disabled" : ""}>Sync Now</button>`
           }
           <button type="button" class="btn btn-ghost btn-sm" data-action="puter-signout">Sign Out</button>
         </div>
       </div>`
    : `<div class="sanctum-cloud-box">
         <div class="sanctum-cloud-head">
           <span class="sanctum-cloud-title">
             <span class="cloud-dot ${escapeHtml(cloudStatus.state)}" aria-hidden="true"></span>
             Puter Cloud Save (Optional)
           </span>
           <span class="sanctum-cloud-pill">Guest</span>
         </div>
         <div class="sanctum-cloud-sub">
           ${cloudStatus.message ? escapeHtml(cloudStatus.message) : "Play locally as guest with automatic backup, or sign in with Puter to sync across devices."}
         </div>
         <div class="sanctum-cloud-actions">
           <button type="button" class="btn btn-primary btn-sm" data-action="puter-signin" ${cloudStatus.state === "loading" ? "disabled" : ""}>
             ${cloudStatus.state === "loading" ? "Connecting…" : "Sign in with Puter"}
           </button>
         </div>
       </div>`;

  return `
    <div id="overlay-sanctum" class="overlay-screen">
      <div class="screen-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Persistent Meta Progression</span>
            <h2 class="screen-title">The Sanctum</h2>
          </div>
          <div class="screen-stats">
            <div class="stat-chip dust"><span>CHRONODUST</span><strong class="tabular">${save.chronodust}</strong></div>
            <div class="stat-chip"><span>BEST</span><strong class="tabular">${save.bestScore.toLocaleString()}</strong></div>
            <div class="stat-chip"><span>WINS</span><strong class="tabular">${save.victories}/${save.totalRuns}</strong></div>
          </div>
        </div>

        <div class="screen-body sanctum-body">
          <div class="sanctum-grid">
            <div class="sanctum-col">
              <p class="section-label">Choose Aspect &amp; Loadout</p>
              <div class="aspect-list">${aspectsHtml}</div>
              <div class="ascension-block">
                <div class="ascension-row">
                  <div>
                    <div style="font-size:12px;font-weight:700">Ascension Tier</div>
                    <div style="font-size:10.5px;color:var(--text-muted)">
                      ${maxAsc === 0 ? "Win 1 run to unlock Ascension 1." : `Unlocked up to A${maxAsc}.`}
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:6px">
                    <button type="button" class="btn btn-ghost btn-sm" data-action="asc-change" data-delta="-1" ${save.selectedAscension <= 0 ? "disabled" : ""}>−</button>
                    <strong class="tabular" style="min-width:28px;text-align:center">A${save.selectedAscension}</strong>
                    <button type="button" class="btn btn-ghost btn-sm" data-action="asc-change" data-delta="1" ${save.selectedAscension >= maxAsc ? "disabled" : ""}>+</button>
                  </div>
                </div>
                ${ascMutatorsHtml ? `<div class="asc-mutator-list" aria-label="Active Ascension mutators">${ascMutatorsHtml}</div>` : ""}
              </div>
              <div class="save-panel">
                <p class="section-label">Profile &amp; Save Sync</p>
                ${puterBlock}
                <div class="input-row">
                  <label class="sr-only" for="sanctum-callsign">Callsign</label>
                  <input id="sanctum-callsign" class="text-input" type="text" maxlength="18" value="${escapeHtml(save.callsign)}" placeholder="Callsign" />
                  <button type="button" class="btn btn-ghost btn-sm" data-action="save-callsign">Set</button>
                </div>
                <span class="save-manual-label">Manual Backups &amp; Legacy D1 Sync</span>
                <div class="save-actions-grid">
                  <button type="button" class="btn btn-ghost btn-sm" data-action="export-save">Export Code</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="import-save">Import Code</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="cloud-push">D1 Push</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-action="cloud-pull">D1 Pull</button>
                </div>
                <textarea id="sanctum-save-code" class="save-code-box" placeholder="Paste CS1:... save code here to import, or click Export Code.">${escapeHtml(exportedCode)}</textarea>
              </div>
            </div>

            <div class="sanctum-col">
              <p class="section-label">Permanent Prism Upgrades</p>
              <div class="upgrade-grid">${upgradesHtml}</div>
            </div>
          </div>
        </div>

        <div class="screen-footer">
          <span class="tabular" style="font-size:10.5px;color:var(--text-muted)">Profile ID: ${escapeHtml(save.profileId)}</span>
          <button type="button" class="btn btn-primary" data-action="back-title">Back to Title</button>
        </div>
      </div>
    </div>
  `;
}

export function renderPauseModalHtml(
  muted: boolean,
  cycleCost = CYCLE_HAND_COST,
  settings?: GameSettings,
): string {
  const bindings = resolveKeyBindings(settings?.keyBindings);
  const moveLabel = `${formatKeyCodeLabel(bindings.moveUp)}${formatKeyCodeLabel(bindings.moveLeft)}${formatKeyCodeLabel(bindings.moveDown)}${formatKeyCodeLabel(bindings.moveRight)}`;
  const castLabel = `${formatKeyCodeLabel(bindings.cast1)}–${formatKeyCodeLabel(bindings.cast4)}`;

  return `
    <div id="overlay-pause" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="pause-title">
      <div class="screen-shell narrow">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Time Suspended</span>
            <h2 id="pause-title" class="screen-title">Paused</h2>
          </div>
        </div>
        <div class="screen-body">
          <div class="controls-drawer" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            <div class="ctrl-row"><span class="kbd">${escapeHtml(moveLabel)}</span><span>Move / Flow Time</span></div>
            <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.dash))}</span><span>Phase Dash</span></div>
            <div class="ctrl-row"><span class="kbd">${escapeHtml(castLabel)}</span><span>Cast Card Slot</span></div>
            <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.cycleHand))}</span><span>Cycle Hand (${cycleCost} FLX)</span></div>
            <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.codex))}</span><span>Prism Codex</span></div>
            <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.deck))}</span><span>Inspect Deck</span></div>
            <div class="ctrl-row"><span class="kbd">${escapeHtml(formatKeyCodeLabel(bindings.mute))}</span><span>Mute Toggle</span></div>
            <div class="ctrl-row"><span class="kbd">ESC/P</span><span>Resume</span></div>
          </div>
          <div class="pause-actions">
            <button id="btn-pause-resume" type="button" class="btn btn-primary" data-action="pause-resume">Resume</button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <button type="button" class="btn btn-ghost btn-sm" data-action="open-codex">Prism Codex</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="open-settings">Settings</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-mute">Audio: ${muted ? "Muted" : "Active"}</button>
              <button type="button" class="btn btn-amber btn-sm" data-action="play-tutorial">Tutorial</button>
            </div>
            <button type="button" class="btn btn-danger" data-action="abandon-run">Abandon Run to Title</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderSummaryModalHtml(
  run: RunState,
  callsign: string,
  submitState: { status: "idle" | "submitting" | "done" | "error"; message: string; rank?: number },
): string {
  const s = run.summary;
  if (!s) return "";
  const isDisabled = submitState.status === "submitting" || submitState.status === "done";
  const statusLine = submitState.message
    ? `<div class="event-result-banner" style="${
        submitState.status === "error"
          ? "background:rgba(136,19,55,0.4);border-color:rgba(244,63,94,0.65);color:#ffe4e6"
          : ""
      }">${escapeHtml(submitState.message)}</div>`
    : "";

  return `
    <div id="overlay-summary" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="summary-title">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">${s.mode === "daily" ? "Daily Run Complete" : "Standard Run Complete"}</span>
            <h2 id="summary-title" class="screen-title ${s.won ? "summary-banner-won" : "summary-banner-lost"}">
              ${s.won ? "PRISM ASCENDANT — VICTORY" : "TIME SHATTERED — DEFEAT"}
            </h2>
          </div>
          <div class="stat-chip dust"><span>+${s.chronodustEarned} DUST</span></div>
        </div>

        <div class="screen-body">
          <div class="summary-stats">
            <div class="summary-stat"><span>Score</span><strong>${s.score.toLocaleString()}</strong></div>
            <div class="summary-stat"><span>Act / Floor</span><strong>${s.actReached} · ${s.floorReached}</strong></div>
            <div class="summary-stat"><span>Duration</span><strong>${formatDuration(s.durationMs)}</strong></div>
            <div class="summary-stat"><span>Slain</span><strong>${s.enemiesSlain}</strong></div>
            <div class="summary-stat"><span>Max Combo</span><strong>${s.maxCombo}×</strong></div>
            <div class="summary-stat"><span>Max Hit</span><strong>${s.maxHit}</strong></div>
            <div class="summary-stat"><span>Deck Size</span><strong>${s.deckSize}</strong></div>
            <div class="summary-stat"><span>Relics</span><strong>${s.relicCount}</strong></div>
          </div>

          <div class="save-panel">
            <div class="input-row">
              <label class="sr-only" for="summary-callsign">Leaderboard callsign</label>
              <input id="summary-callsign" class="text-input" type="text" maxlength="18" value="${escapeHtml(callsign)}" placeholder="Callsign (2–18 chars)" />
              <button
                id="btn-submit-score"
                type="button"
                class="btn btn-amber btn-sm"
                data-action="submit-score"
                ${isDisabled ? "disabled" : ""}
              >
                ${submitState.status === "submitting" ? "Submitting…" : submitState.status === "done" ? `Ranked #${submitState.rank ?? "?"}` : "Submit Score"}
              </button>
            </div>
            ${statusLine}
          </div>
        </div>

        <div class="screen-footer">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-action="summary-sanctum">Sanctum</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="back-title">Title</button>
            <button id="btn-copy-summary-build" type="button" class="btn btn-ghost btn-sm" data-action="copy-summary-build">Copy Build Card</button>
          </div>
          <button id="btn-play-again" type="button" class="btn btn-primary" data-action="play-again">
            Play Again
          </button>
        </div>
      </div>
    </div>
  `;
}

export function renderLeaderboardModalHtml(
  mode: "standard" | "daily",
  loading: boolean,
  error: string | null,
  entries: readonly LeaderboardEntry[],
  dailyDate: string | null,
): string {
  let bodyHtml = "";
  if (loading) {
    bodyHtml = `<div class="lb-empty">Loading rankings…</div>`;
  } else if (error) {
    bodyHtml = `<div class="lb-empty">${escapeHtml(error)}</div>`;
  } else if (entries.length === 0) {
    bodyHtml = `<div class="lb-empty">No runs recorded yet. Be the first to claim #1!</div>`;
  } else {
    const rows = entries
      .map(
        (e, i) => `
        <tr>
          <td class="rank-cell tabular">#${i + 1}</td>
          <td>${escapeHtml(e.callsign)}</td>
          <td style="text-transform:capitalize">${escapeHtml(e.aspect)}</td>
          <td class="tabular">A${e.ascension}</td>
          <td class="tabular">${e.actReached}–${e.floorReached}</td>
          <td class="score-cell tabular">${e.score.toLocaleString()}</td>
          <td class="${e.won ? "win-cell" : "loss-cell"}">${e.won ? "Won" : "Fallen"}</td>
        </tr>`,
      )
      .join("");
    bodyHtml = `
      <table class="lb-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Callsign</th>
            <th>Aspect</th>
            <th>Asc</th>
            <th>Act/Floor</th>
            <th>Score</th>
            <th>Outcome</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  return `
    <div id="overlay-leaderboard" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="lb-title">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">${mode === "daily" ? `Daily Rankings${dailyDate ? ` · ${dailyDate}` : ""}` : "All-Time Rankings"}</span>
            <h2 id="lb-title" class="screen-title">Leaderboard</h2>
          </div>
          <div class="lb-tabs">
            <button type="button" class="btn btn-sm ${mode === "standard" ? "btn-primary" : "btn-ghost"}" data-action="lb-tab" data-mode="standard">Standard</button>
            <button type="button" class="btn btn-sm ${mode === "daily" ? "btn-amber" : "btn-ghost"}" data-action="lb-tab" data-mode="daily">Daily</button>
          </div>
        </div>

        <div class="screen-body">
          <div class="lb-table-wrap">${bodyHtml}</div>
        </div>

        <div class="screen-footer">
          <button type="button" class="btn btn-ghost btn-sm" data-action="lb-refresh">Refresh</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="close-leaderboard">Close</button>
        </div>
      </div>
    </div>
  `;
}

export function renderSettingsModalHtml(
  settings: GameSettings,
  rebindingAction: ActionId | null = null,
  rebindMessage: string | null = null,
): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const bindings = resolveKeyBindings(settings.keyBindings);
  const rebindRows = ACTION_ORDER.map((action) => {
    const meta = ACTION_META[action];
    const isListening = rebindingAction === action;
    const keyLabel = isListening ? "Press key…" : formatKeyCodeLabel(bindings[action]);
    return `
      <div class="rebind-row">
        <div class="rebind-meta">
          <span class="rebind-label">${escapeHtml(meta.label)}</span>
          <span class="rebind-pad" title="Gamepad button">${escapeHtml(meta.gamepadGlyph)}</span>
        </div>
        <button
          type="button"
          class="rebind-btn${isListening ? " listening" : ""}"
          data-action="start-rebind"
          data-rebind-action="${action}"
          aria-pressed="${isListening ? "true" : "false"}"
        >
          ${escapeHtml(keyLabel)}
        </button>
      </div>
    `;
  }).join("");

  return `
    <div id="overlay-settings" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div class="screen-shell compact settings-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Audio, Accessibility &amp; Controls</span>
            <h2 id="settings-title" class="screen-title">Settings</h2>
          </div>
        </div>

        <div class="screen-body settings-body">
          <div class="settings-list">
            <div class="settings-sliders-grid">
              <label class="setting-row">
                <div class="setting-label-line"><span>Master Volume</span><strong class="tabular">${pct(settings.masterVolume)}</strong></div>
                <input type="range" min="0" max="100" value="${Math.round(settings.masterVolume * 100)}" data-setting="masterVolume" />
              </label>
              <label class="setting-row">
                <div class="setting-label-line"><span>Music Volume</span><strong class="tabular">${pct(settings.musicVolume)}</strong></div>
                <input type="range" min="0" max="100" value="${Math.round(settings.musicVolume * 100)}" data-setting="musicVolume" />
              </label>
              <label class="setting-row">
                <div class="setting-label-line"><span>SFX Volume</span><strong class="tabular">${pct(settings.sfxVolume)}</strong></div>
                <input type="range" min="0" max="100" value="${Math.round(settings.sfxVolume * 100)}" data-setting="sfxVolume" />
              </label>
              <label class="setting-row">
                <div class="setting-label-line"><span>Screen Shake</span><strong class="tabular">${pct(settings.screenShake)}</strong></div>
                <input type="range" min="0" max="100" value="${Math.round(settings.screenShake * 100)}" data-setting="screenShake" />
              </label>
            </div>
            <div class="settings-toggles-grid">
              <label class="setting-toggle">
                <input type="checkbox" data-setting="reduceFlashes" ${settings.reduceFlashes ? "checked" : ""} />
                <span>Reduce Flashing Effects</span>
              </label>
              <label class="setting-toggle">
                <input type="checkbox" data-setting="highContrastTelegraphs" ${settings.highContrastTelegraphs ? "checked" : ""} />
                <span>High-Contrast Telegraphs</span>
              </label>
              <label class="setting-toggle">
                <input type="checkbox" data-setting="showInRunHints" ${settings.showInRunHints ? "checked" : ""} />
                <span>In-Run Hints &amp; Tips</span>
              </label>
              <label class="setting-toggle">
                <input type="checkbox" data-setting="showPerfHud" ${settings.showPerfHud ? "checked" : ""} />
                <span>Show Performance HUD (FPS / p95 ms)</span>
              </label>
              <label class="setting-toggle">
                <input type="checkbox" data-setting="postProcessing" ${settings.postProcessing !== false ? "checked" : ""} />
                <span>Prism Post-FX Shaders (bloom, slow-mo grade, impact aberration)</span>
              </label>
              <label class="setting-select-row">
                <span>Touch Controls</span>
                <select class="setting-select" data-setting-select="touchControls">
                  <option value="auto" ${(settings.touchControls ?? "auto") === "auto" ? "selected" : ""}>Auto (Touch Devices)</option>
                  <option value="on" ${settings.touchControls === "on" ? "selected" : ""}>Always On</option>
                  <option value="off" ${settings.touchControls === "off" ? "selected" : ""}>Off</option>
                </select>
              </label>
            </div>

            <div class="rebind-section">
              <div class="rebind-header">
                <div>
                  <p class="section-label">Controls &amp; Key Rebinding</p>
                  <span class="rebind-note">ESC is reserved for Pause / Back. Gamepad auto-switches on input.</span>
                </div>
                <button type="button" class="btn btn-ghost btn-sm" data-action="reset-bindings">Reset Defaults</button>
              </div>
              ${rebindMessage ? `<div class="rebind-status">${escapeHtml(rebindMessage)}</div>` : ""}
              <div class="rebind-grid">${rebindRows}</div>
            </div>
          </div>
        </div>

        <div class="screen-footer">
          <button type="button" class="btn btn-amber btn-sm" data-action="play-tutorial">Play Tutorial</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="close-settings">Done</button>
        </div>
      </div>
    </div>
  `;
}

export function renderCloudConflictModalHtml(conflict: CloudConflictState): string {
  const l = conflict.localSummary;
  const r = conflict.remoteSummary;

  const statRow = (
    label: string,
    localVal: string | number,
    remoteVal: string | number,
    localNum?: number,
    remoteNum?: number,
  ) => {
    const lHi = localNum !== undefined && remoteNum !== undefined && localNum > remoteNum;
    const rHi = localNum !== undefined && remoteNum !== undefined && remoteNum > localNum;
    return `
      <div class="conflict-stat-row">
        <span class="conflict-stat-label">${escapeHtml(label)}</span>
        <strong class="tabular${lHi ? " diff-higher" : ""}">${escapeHtml(String(localVal))}</strong>
        <strong class="tabular${rHi ? " diff-higher" : ""}">${escapeHtml(String(remoteVal))}</strong>
      </div>
    `;
  };

  return `
    <div id="overlay-cloud-conflict" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="conflict-title">
      <div class="screen-shell compact conflict-shell">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Puter Cloud Sync · Action Required</span>
            <h2 id="conflict-title" class="screen-title">Cloud Save Conflict</h2>
          </div>
        </div>

        <div class="screen-body conflict-body">
          <p class="conflict-reason">${escapeHtml(conflict.reason)}</p>
          <div class="conflict-grid">
            <div class="conflict-col-head">
              <span>Metric</span>
              <span class="conflict-badge local">This Device (Local)</span>
              <span class="conflict-badge cloud">Puter Cloud · ${escapeHtml(conflict.deviceLabel)}</span>
            </div>
            ${statRow("Callsign", l.callsign, r.callsign)}
            ${statRow("Chronodust", l.chronodust, r.chronodust, l.chronodust, r.chronodust)}
            ${statRow("Victories / Runs", `${l.victories}/${l.totalRuns}`, `${r.victories}/${r.totalRuns}`, l.victories * 1000 + l.totalRuns, r.victories * 1000 + r.totalRuns)}
            ${statRow("Best Score", l.bestScore.toLocaleString(), r.bestScore.toLocaleString(), l.bestScore, r.bestScore)}
            ${statRow("Best Ascension", `A${l.bestAscension}`, `A${r.bestAscension}`, l.bestAscension, r.bestAscension)}
            ${statRow("Aspects Unlocked", l.aspectsUnlocked, r.aspectsUnlocked, l.aspectsUnlocked, r.aspectsUnlocked)}
            ${statRow("Loadouts Unlocked", l.loadoutsUnlocked, r.loadoutsUnlocked, l.loadoutsUnlocked, r.loadoutsUnlocked)}
            ${statRow("Upgrade Levels", l.upgradeLevels, r.upgradeLevels, l.upgradeLevels, r.upgradeLevels)}
            ${statRow("Tutorial", l.tutorialCompleted ? "Done" : "Incomplete", r.tutorialCompleted ? "Done" : "Incomplete", l.tutorialCompleted ? 1 : 0, r.tutorialCompleted ? 1 : 0)}
            ${statRow("Revision", l.revision > 0 ? `rev ${l.revision}` : "Guest", `rev ${r.revision}`)}
            ${statRow("Last Synced", formatSyncTimestamp(l.updatedAt), formatSyncTimestamp(r.updatedAt))}
          </div>
          <div class="conflict-tip">
            <strong>Merge Best Progress</strong> keeps all unlocked Aspects &amp; Loadouts plus your highest Dust, Upgrades, Wins, Scores, and Ascension.
          </div>
          <div class="conflict-actions">
            <button id="btn-conflict-merge" type="button" class="btn btn-amber" data-action="conflict-merge">
              Merge Best Progress
            </button>
            <button id="btn-conflict-local" type="button" class="btn btn-primary" data-action="conflict-keep-local">
              Keep Local (Overwrite Cloud)
            </button>
            <button id="btn-conflict-cloud" type="button" class="btn btn-ghost" data-action="conflict-use-cloud">
              Use Cloud (Overwrite Local)
            </button>
          </div>
        </div>

        <div class="screen-footer">
          <span style="font-size:11px;color:var(--text-muted)">Auto-sync is paused until you pick a resolution.</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="conflict-cancel">Decide Later</button>
        </div>
      </div>
    </div>
  `;
}

export function renderDeckModalHtml(kind: DeckViewKind, cards: readonly CardInstance[]): string {
  const titles: Record<DeckViewKind, string> = {
    deck: "Full Deck",
    draw: "Draw Pile",
    discard: "Discard Pile",
    exhaust: "Exhaust Pile",
  };
  const bodyHtml =
    cards.length > 0
      ? `<div class="deck-view-grid">${cards.map((c) => renderOfferCardHtml(c, "deck-noop", false)).join("")}</div>`
      : `<div class="lb-empty">No cards in this pile right now.</div>`;

  return `
    <div id="overlay-deck" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="deck-title">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Card Inspector · Press Tab to Close</span>
            <h2 id="deck-title" class="screen-title">${titles[kind]} (${cards.length})</h2>
          </div>
        </div>

        <div class="screen-body codex-body">
          ${bodyHtml}
        </div>

        <div class="screen-footer">
          <span style="font-size:11px;color:var(--text-muted)">Click any card in combat or press 1–4 to cast. R cycles your hand.</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="close-deck">Close</button>
        </div>
      </div>
    </div>
  `;
}

export function renderTutorialCompleteModalHtml(
  bonusGranted: boolean,
  reactionsTriggered: number,
  maxHit: number,
): string {
  return `
    <div id="overlay-tutorial-complete" class="overlay-screen overlay-modal" role="dialog" aria-modal="true" aria-labelledby="tut-done-title">
      <div class="screen-shell compact">
        <div class="screen-header">
          <div class="screen-title-group">
            <span class="screen-eyebrow">Chrono Crucible Complete</span>
            <h2 id="tut-done-title" class="screen-title summary-banner-won">ALL MECHANICS MASTERED!</h2>
          </div>
          <div class="stat-chip dust"><span>${bonusGranted ? "+50 DUST" : "✓ MASTERED"}</span></div>
        </div>

        <div class="screen-body">
          <p class="event-flavor" style="border-left-color:var(--cyan-bright)">
            You have mastered Kinetic Time Dilation, Flux Cycling, Phase Dash Grazing, Aegis Reprisal, Elemental Reactions, and Left-to-Right Prism Relic Cascades.
            ${bonusGranted ? " <strong>+50 Chronodust</strong> has been added to your Sanctum!" : " You can revisit the Crucible or press <strong>C</strong> for the Prism Codex anytime."}
          </p>
          <div class="summary-stats" style="grid-template-columns:repeat(3,1fr)">
            <div class="summary-stat"><span>Stages Cleared</span><strong>7 / 7</strong></div>
            <div class="summary-stat"><span>Reactions Triggered</span><strong>${reactionsTriggered}</strong></div>
            <div class="summary-stat"><span>Peak Hit</span><strong>${maxHit}</strong></div>
          </div>
        </div>

        <div class="screen-footer">
          <div style="display:flex;gap:8px">
            <button type="button" class="btn btn-ghost btn-sm" data-action="open-codex">Prism Codex</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="back-title">Title</button>
          </div>
          <button id="btn-tut-start-run" type="button" class="btn btn-primary" data-action="play-standard">
            Start Standard Run
          </button>
        </div>
      </div>
    </div>
  `;
}
