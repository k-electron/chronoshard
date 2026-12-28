import type { DailyChallengeInfo, LeaderboardEntry } from "../net/api.js";
import { getCardDef, getCardStats } from "../sim/index.js";
import type {
  AspectId,
  CardInstance,
  RunState,
  SanctumSave,
  SanctumUpgradeId,
  ScreenId,
  VfxEvent,
} from "../sim/types.js";
import {
  type ForgeTab,
  renderEventOverlayHtml,
  renderForgeOverlayHtml,
  renderLeaderboardModalHtml,
  renderMapOverlayHtml,
  renderPauseModalHtml,
  renderRewardOverlayHtml,
  renderSanctumOverlayHtml,
  renderSummaryModalHtml,
  renderTitleScreenHtml,
  renderVaultOverlayHtml,
} from "./overlays.js";
import {
  ELEMENT_META,
  escapeHtml,
  getCardDescription,
  getCardSummaryStat,
  renderRelicRackHtml,
} from "./shared.js";

export interface SubmitScoreState {
  status: "idle" | "submitting" | "done" | "error";
  message: string;
  rank?: number;
}

export interface UiSnapshot {
  screen: ScreenId;
  paused: boolean;
  muted: boolean;
  backend: string;
  save: SanctumSave;
  run: RunState | null;
  daily: DailyChallengeInfo | null;
  controlsOpen: boolean;
  forgeTab: ForgeTab;
  exportedSaveCode: string;
  selectedSlot: number | null;
  onboardingDismissed: boolean;
  leaderboardOpen: boolean;
  leaderboardMode: "standard" | "daily";
  leaderboardLoading: boolean;
  leaderboardError: string | null;
  leaderboardEntries: readonly LeaderboardEntry[];
  leaderboardDate: string | null;
  submitState: SubmitScoreState;
}

export interface UiActions {
  onPlayStandard(): void;
  onPlayDaily(): void;
  onOpenSanctum(): void;
  onBackToTitle(): void;
  onToggleControls(): void;
  onOpenLeaderboard(mode?: "standard" | "daily"): void;
  onCloseLeaderboard(): void;
  onRefreshLeaderboard(): void;
  onToggleMute(): void;
  onTogglePause(): void;
  onAbandonRun(): void;
  onCastCardSlot(slot: number): void;
  onSelectMapNode(nodeId: string): void;
  onReorderRelic(fromIndex: number, toIndex: number): void;
  onClaimRelic(relicUid: string): void;
  onClaimCard(cardUid: string): void;
  onSkipReward(): void;
  onProceedToMap(): void;
  onForgeTab(tab: ForgeTab): void;
  onForgeUpgrade(cardUid: string): void;
  onForgePurge(cardUid: string): void;
  onForgeReroll(relicUid: string): void;
  onClaimVaultRelic(relicUid: string): void;
  onChooseEvent(choiceId: string): void;
  onSelectAspect(aspect: AspectId): void;
  onUnlockAspect(aspect: AspectId): void;
  onChangeAscension(delta: number): void;
  onBuyUpgrade(id: SanctumUpgradeId): void;
  onSetCallsign(callsign: string): void;
  onExportSave(): void;
  onImportSave(code: string): void;
  onCloudPush(): void;
  onCloudPull(): void;
  onSubmitScore(callsign: string): void;
  onPlayAgain(): void;
}

interface HudRefs {
  root: HTMLElement;
  hpFill: HTMLElement;
  hpText: HTMLElement;
  aegisBadge: HTMLElement;
  aegisText: HTMLElement;
  floorEl: HTMLElement;
  scoreEl: HTMLElement;
  comboEl: HTMLElement;
  relicRackEl: HTMLElement;
  timeFlowEl: HTMLElement;
  timeFlowText: HTMLElement;
  muteBtn: HTMLButtonElement;
  fluxValEl: HTMLElement;
  fluxMaxEl: HTMLElement;
  fluxOrbs: HTMLElement[];
  drawCountEl: HTMLElement;
  discardCountEl: HTMLElement;
  exhaustCountEl: HTMLElement;
  dashPillEl: HTMLElement;
  dashTextEl: HTMLElement;
  hintEl: HTMLElement;
  handDockEl: HTMLElement;
}

export class UiManager {
  private readonly uiRoot: HTMLElement;
  private readonly toastRegion: HTMLElement;
  private readonly actions: UiActions;

  private readonly hudContainer: HTMLElement;
  private readonly screenContainer: HTMLElement;
  private readonly modalContainer: HTMLElement;

  private hudRefs: HudRefs | null = null;
  private lastScreenKey = "";
  private lastModalKey = "";
  private lastRelicSignature = "";
  private lastHandSignature = "";
  private lastHudPushTime = 0;
  private returnFocusEl: HTMLElement | null = null;

  constructor(uiRoot: HTMLElement, toastRegion: HTMLElement, actions: UiActions) {
    this.uiRoot = uiRoot;
    this.toastRegion = toastRegion;
    this.actions = actions;

    this.hudContainer = document.createElement("div");
    this.hudContainer.id = "hud-layer";
    this.hudContainer.className = "hud-layer hidden";

    this.screenContainer = document.createElement("div");
    this.screenContainer.className = "screen-layer";

    this.modalContainer = document.createElement("div");
    this.modalContainer.className = "modal-layer";

    this.uiRoot.replaceChildren(this.hudContainer, this.screenContainer, this.modalContainer);
    this.initHudDom();
    this.bindDelegatedEvents();
  }

  public showToast(
    message: string,
    tone: "default" | "amber" | "danger" | "success" = "default",
    durationMs = 2800,
  ): void {
    const el = document.createElement("div");
    el.className = `toast${tone !== "default" ? ` toast-${tone}` : ""}`;
    el.textContent = message;
    this.toastRegion.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, durationMs);
  }

  public consumeEvents(events: readonly VfxEvent[]): void {
    if (!this.hudRefs || events.length === 0) return;
    for (const ev of events) {
      if (ev.type === "cascade") {
        for (const step of ev.breakdown.steps) {
          const chip = this.hudRefs.relicRackEl.querySelector<HTMLElement>(
            `[data-relic-uid="${CSS.escape(step.relicUid)}"]`,
          );
          if (chip) {
            chip.classList.remove("pulse");
            // Force reflow so rapid consecutive cascades re-trigger animation cleanly
            void chip.offsetWidth;
            chip.classList.add("pulse");
          }
        }
      }
    }
  }

  /** Force immediate full sync of overlays and HUD (e.g. after screen transitions or clicks). */
  public sync(snapshot: UiSnapshot, forceHud = false): void {
    const inCombat = snapshot.screen === "combat" && snapshot.run?.arena != null;

    if (inCombat && snapshot.run && snapshot.run.arena) {
      this.hudContainer.classList.remove("hidden");
      const now = performance.now();
      if (forceHud || now - this.lastHudPushTime >= 66) {
        this.lastHudPushTime = now;
        this.updateCombatHud(snapshot);
      }
    } else {
      this.hudContainer.classList.add("hidden");
    }

    // Screen overlay (skip rewriting while strictly inside combat)
    const screenKey = inCombat ? "combat" : this.computeScreenKey(snapshot);
    if (screenKey !== this.lastScreenKey) {
      const prevWasCombat = this.lastScreenKey === "combat";
      this.lastScreenKey = screenKey;
      this.renderScreen(snapshot);
      if (prevWasCombat && !inCombat) {
        this.focusFirstInteractive(this.screenContainer);
      } else if (!inCombat && !snapshot.paused && !snapshot.leaderboardOpen) {
        this.focusFirstInteractive(this.screenContainer);
      }
    }

    // Modal overlay (Pause / Leaderboard / Summary)
    const modalKey = this.computeModalKey(snapshot);
    if (modalKey !== this.lastModalKey) {
      const hadModal = this.lastModalKey !== "none";
      const hasModal = modalKey !== "none";
      this.lastModalKey = modalKey;

      if (!hadModal && hasModal && document.activeElement instanceof HTMLElement) {
        this.returnFocusEl = document.activeElement;
      }

      this.renderModal(snapshot);

      if (hasModal) {
        this.focusFirstInteractive(this.modalContainer);
      } else if (hadModal && this.returnFocusEl) {
        this.returnFocusEl.focus();
        this.returnFocusEl = null;
      }
    }
  }

  public destroy(): void {
    this.uiRoot.removeEventListener("click", this.onClickBound);
    this.uiRoot.replaceChildren();
  }

  private readonly onClickBound = (e: Event): void => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const actionEl = target.closest<HTMLElement>("[data-action]");
    if (!actionEl) return;
    if (actionEl instanceof HTMLButtonElement && actionEl.disabled) return;

    const action = actionEl.dataset.action;
    if (!action) return;

    switch (action) {
      case "play-standard":
        this.actions.onPlayStandard();
        break;
      case "play-daily":
        this.actions.onPlayDaily();
        break;
      case "open-sanctum":
      case "summary-sanctum":
        this.actions.onOpenSanctum();
        break;
      case "back-title":
        this.actions.onBackToTitle();
        break;
      case "toggle-controls":
        this.actions.onToggleControls();
        break;
      case "open-leaderboard":
        this.actions.onOpenLeaderboard();
        break;
      case "close-leaderboard":
        this.actions.onCloseLeaderboard();
        break;
      case "lb-tab": {
        const mode = actionEl.dataset.mode === "daily" ? "daily" : "standard";
        this.actions.onOpenLeaderboard(mode);
        break;
      }
      case "lb-refresh":
        this.actions.onRefreshLeaderboard();
        break;
      case "toggle-mute":
        this.actions.onToggleMute();
        break;
      case "pause-open":
      case "pause-resume":
        this.actions.onTogglePause();
        break;
      case "abandon-run":
        this.actions.onAbandonRun();
        break;
      case "cast-slot": {
        const slot = Number(actionEl.dataset.slot);
        if (Number.isInteger(slot)) this.actions.onCastCardSlot(slot);
        break;
      }
      case "select-node": {
        const nodeId = actionEl.dataset.nodeId;
        if (nodeId) this.actions.onSelectMapNode(nodeId);
        break;
      }
      case "relic-move": {
        const from = Number(actionEl.dataset.from);
        const to = Number(actionEl.dataset.to);
        if (Number.isInteger(from) && Number.isInteger(to)) {
          this.actions.onReorderRelic(from, to);
        }
        break;
      }
      case "claim-relic": {
        const uid = actionEl.dataset.relicUid;
        if (uid) this.actions.onClaimRelic(uid);
        break;
      }
      case "claim-card": {
        const uid = actionEl.dataset.cardUid;
        if (uid) this.actions.onClaimCard(uid);
        break;
      }
      case "skip-reward":
        this.actions.onSkipReward();
        break;
      case "proceed-map":
        this.actions.onProceedToMap();
        break;
      case "forge-tab": {
        const tab = actionEl.dataset.tab;
        if (tab === "upgrade" || tab === "purge" || tab === "reroll") {
          this.actions.onForgeTab(tab);
        }
        break;
      }
      case "forge-upgrade": {
        const uid = actionEl.dataset.cardUid;
        if (uid) this.actions.onForgeUpgrade(uid);
        break;
      }
      case "forge-purge": {
        const uid = actionEl.dataset.cardUid;
        if (uid) this.actions.onForgePurge(uid);
        break;
      }
      case "forge-reroll": {
        const uid = actionEl.dataset.relicUid;
        if (uid) this.actions.onForgeReroll(uid);
        break;
      }
      case "claim-vault-relic": {
        const uid = actionEl.dataset.relicUid;
        if (uid) this.actions.onClaimVaultRelic(uid);
        break;
      }
      case "choose-event": {
        const choiceId = actionEl.dataset.choiceId;
        if (choiceId) this.actions.onChooseEvent(choiceId);
        break;
      }
      case "select-aspect": {
        const aspect = actionEl.dataset.aspect as AspectId | undefined;
        if (aspect) this.actions.onSelectAspect(aspect);
        break;
      }
      case "unlock-aspect": {
        const aspect = actionEl.dataset.aspect as AspectId | undefined;
        if (aspect) this.actions.onUnlockAspect(aspect);
        break;
      }
      case "asc-change": {
        const delta = Number(actionEl.dataset.delta);
        if (Number.isFinite(delta)) this.actions.onChangeAscension(delta);
        break;
      }
      case "buy-upgrade": {
        const id = actionEl.dataset.upgrade as SanctumUpgradeId | undefined;
        if (id) this.actions.onBuyUpgrade(id);
        break;
      }
      case "save-callsign": {
        const input = this.screenContainer.querySelector<HTMLInputElement>("#sanctum-callsign");
        if (input) this.actions.onSetCallsign(input.value);
        break;
      }
      case "export-save":
        this.actions.onExportSave();
        break;
      case "import-save": {
        const box = this.screenContainer.querySelector<HTMLTextAreaElement>("#sanctum-save-code");
        if (box) this.actions.onImportSave(box.value);
        break;
      }
      case "cloud-push":
        this.actions.onCloudPush();
        break;
      case "cloud-pull":
        this.actions.onCloudPull();
        break;
      case "submit-score": {
        const input = this.modalContainer.querySelector<HTMLInputElement>("#summary-callsign");
        this.actions.onSubmitScore(input?.value ?? "");
        break;
      }
      case "play-again":
        this.actions.onPlayAgain();
        break;
    }
  };

  private bindDelegatedEvents(): void {
    this.uiRoot.addEventListener("click", this.onClickBound);
  }

  private initHudDom(): void {
    this.hudContainer.innerHTML = `
      <div class="hud-top-bar">
        <div class="hud-vitals glass-panel">
          <div class="hp-row">
            <span class="hp-label" aria-hidden="true">HP</span>
            <div class="hp-bar-track">
              <div id="hud-hp-fill" class="hp-bar-fill"></div>
              <span id="hud-hp" class="hp-bar-text tabular">82 / 82</span>
            </div>
            <span id="hud-aegis-badge" class="aegis-badge hidden" aria-label="Aegis shield">
              <span aria-hidden="true">⬡</span><span id="hud-aegis" class="tabular">0</span>
            </span>
          </div>
          <div class="hud-stats-row">
            <span class="hud-stat">ACT/FL <strong id="hud-floor" class="tabular">1-1</strong></span>
            <span class="hud-stat">SCORE <strong id="hud-score" class="tabular">0</strong></span>
            <span id="hud-combo" class="combo-badge inactive tabular">0×</span>
          </div>
        </div>

        <div id="hud-relic-rack" class="relic-rack glass-pill" aria-label="Equipped Prism Relics"></div>

        <div class="hud-top-right">
          <div id="hud-time-flow" class="time-flow-pill" aria-live="off">
            <span class="tf-dot" aria-hidden="true"></span>
            <span id="hud-time-flow-text" class="tabular">5% TACTICAL</span>
          </div>
          <button id="btn-mute" type="button" class="btn btn-ghost btn-icon" data-action="toggle-mute" aria-label="Toggle mute" title="Mute (M)">🔊</button>
          <button id="btn-pause" type="button" class="btn btn-ghost btn-icon" data-action="pause-open" aria-label="Pause game" title="Pause (P / Esc)">⏸</button>
        </div>
      </div>

      <div class="hud-center">
        <div id="hud-onboarding" class="onboarding-hint">
          <span><span class="kbd">WASD</span> move</span>
          <span><span class="kbd">SPACE</span> dash</span>
          <span><span class="kbd">1–4</span> / Click cast</span>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="hud-side-cluster glass-panel">
          <div class="flux-readout tabular">
            <strong id="hud-flux">100</strong>
            <span>/ <span id="hud-flux-max">100</span> FLX</span>
          </div>
          <div id="hud-flux-orbs" class="flux-orbs" aria-hidden="true">
            <div class="flux-orb"><div class="flux-orb-fill"></div></div>
            <div class="flux-orb"><div class="flux-orb-fill"></div></div>
            <div class="flux-orb"><div class="flux-orb-fill"></div></div>
            <div class="flux-orb"><div class="flux-orb-fill"></div></div>
          </div>
          <div class="pile-counts tabular">
            <span title="Draw pile">D:<strong id="hud-draw">0</strong></span>
            <span title="Discard pile">R:<strong id="hud-discard">0</strong></span>
            <span title="Exhaust pile">X:<strong id="hud-exhaust">0</strong></span>
          </div>
        </div>

        <div id="hud-hand" class="hand-dock" aria-label="Active card hand"></div>

        <div class="hud-side-cluster right glass-panel">
          <div id="hud-dash-pill" class="dash-pill">
            <span class="kbd">SPACE</span>
            <span id="hud-dash-text" class="tabular">READY</span>
          </div>
          <div class="pile-counts" style="font-size:9.5px;color:var(--text-muted)">
            <span>Click slot or press 1–4</span>
          </div>
        </div>
      </div>
    `;

    const q = <T extends HTMLElement>(sel: string): T => {
      const el = this.hudContainer.querySelector<T>(sel);
      if (!el) throw new Error(`Missing HUD element ${sel}`);
      return el;
    };

    const orbFills = Array.from(this.hudContainer.querySelectorAll<HTMLElement>(".flux-orb-fill"));

    this.hudRefs = {
      root: this.hudContainer,
      hpFill: q("#hud-hp-fill"),
      hpText: q("#hud-hp"),
      aegisBadge: q("#hud-aegis-badge"),
      aegisText: q("#hud-aegis"),
      floorEl: q("#hud-floor"),
      scoreEl: q("#hud-score"),
      comboEl: q("#hud-combo"),
      relicRackEl: q("#hud-relic-rack"),
      timeFlowEl: q("#hud-time-flow"),
      timeFlowText: q("#hud-time-flow-text"),
      muteBtn: q<HTMLButtonElement>("#btn-mute"),
      fluxValEl: q("#hud-flux"),
      fluxMaxEl: q("#hud-flux-max"),
      fluxOrbs: orbFills,
      drawCountEl: q("#hud-draw"),
      discardCountEl: q("#hud-discard"),
      exhaustCountEl: q("#hud-exhaust"),
      dashPillEl: q("#hud-dash-pill"),
      dashTextEl: q("#hud-dash-text"),
      hintEl: q("#hud-onboarding"),
      handDockEl: q("#hud-hand"),
    };
  }

  private updateCombatHud(snapshot: UiSnapshot): void {
    const refs = this.hudRefs;
    const run = snapshot.run;
    const arena = run?.arena;
    if (!refs || !run || !arena) return;

    const p = arena.player;
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
    refs.hpFill.style.width = `${hpPct}%`;
    refs.hpText.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;

    const aegis = Math.round(p.aegis);
    if (aegis > 0) {
      refs.aegisBadge.classList.remove("hidden");
      refs.aegisText.textContent = String(aegis);
    } else {
      refs.aegisBadge.classList.add("hidden");
    }

    refs.floorEl.textContent = `${run.act}-${run.floor}`;
    refs.scoreEl.textContent = run.score.toLocaleString();

    refs.comboEl.textContent = `${p.comboCount}×`;
    refs.comboEl.classList.toggle("inactive", p.comboCount <= 0);

    // Time-flow pill
    const pct = Math.round(arena.timeScale * 100);
    const active = arena.timeScale > 0.3;
    refs.timeFlowEl.classList.toggle("active", active);
    refs.timeFlowText.textContent = active ? `${pct}% KINETIC` : `${pct}% TACTICAL`;

    refs.muteBtn.textContent = snapshot.muted ? "🔇" : "🔊";
    refs.muteBtn.setAttribute("aria-pressed", snapshot.muted ? "true" : "false");

    // Flux orbs
    const fluxInt = Math.floor(p.flux);
    refs.fluxValEl.textContent = String(fluxInt);
    refs.fluxMaxEl.textContent = String(Math.round(p.maxFlux));
    const perOrb = Math.max(1, p.maxFlux / refs.fluxOrbs.length);
    for (let i = 0; i < refs.fluxOrbs.length; i += 1) {
      const fill = refs.fluxOrbs[i];
      if (!fill) continue;
      const frac = Math.max(0, Math.min(1, (p.flux - i * perOrb) / perOrb));
      fill.style.width = `${Math.round(frac * 100)}%`;
    }

    refs.drawCountEl.textContent = String(arena.drawPile.length);
    refs.discardCountEl.textContent = String(arena.discardPile.length);
    refs.exhaustCountEl.textContent = String(arena.exhaustPile.length);

    // Dash readiness
    const dashReady = p.dashCooldown <= 0.02;
    refs.dashPillEl.classList.toggle("cooling", !dashReady);
    refs.dashTextEl.textContent = dashReady ? "READY" : `${p.dashCooldown.toFixed(1)}s`;

    // Floor 1 onboarding hint
    const showHint = run.floor <= 1 && !snapshot.onboardingDismissed;
    refs.hintEl.classList.toggle("fade-out", !showHint);
    refs.hintEl.classList.toggle("hidden", run.floor > 1);

    // Relic rack (rebuild only when order/uid list changes)
    const relicSig = run.relics.map((r) => `${r.uid}:${r.rarity}`).join("|");
    if (relicSig !== this.lastRelicSignature) {
      this.lastRelicSignature = relicSig;
      refs.relicRackEl.innerHTML = renderRelicRackHtml(run.relics);
    }

    // Hand cards (rebuild only when hand uids/upgraded/selection/affordability change)
    const handSig = `${snapshot.selectedSlot ?? -1}|${[0, 1, 2, 3]
      .map((i) => {
        const c = arena.hand[i];
        if (!c) return `empty${i}`;
        const stats = getCardStats(getCardDef(c.defId), c.upgraded);
        const afford = p.flux >= stats.cost ? 1 : 0;
        return `${c.uid}:${c.upgraded ? 1 : 0}:${afford}`;
      })
      .join(",")}`;

    if (handSig !== this.lastHandSignature) {
      this.lastHandSignature = handSig;
      this.renderHandCards(arena.hand, p.flux, snapshot.selectedSlot);
    }
  }

  private renderHandCards(
    hand: readonly CardInstance[],
    flux: number,
    selectedSlot: number | null,
  ): void {
    if (!this.hudRefs) return;
    const html = [0, 1, 2, 3]
      .map((slot) => {
        const card = hand[slot];
        if (!card) {
          return `<div class="card-tile-empty" data-slot="${slot}">Drawing…</div>`;
        }
        const def = getCardDef(card.defId);
        const stats = getCardStats(def, card.upgraded);
        const affordable = flux >= stats.cost;
        const elem = ELEMENT_META[def.element];
        const statLabel = getCardSummaryStat(stats);
        const desc = getCardDescription(def, card.upgraded);
        const classes = [
          "card-tile",
          card.upgraded ? "upgraded" : "",
          !affordable ? "unaffordable" : "",
          selectedSlot === slot ? "selected" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return `
          <button
            type="button"
            class="${classes}"
            data-action="cast-slot"
            data-slot="${slot}"
            style="--card-accent:${escapeHtml(def.color)}"
            aria-label="Slot ${slot + 1}: ${escapeHtml(def.name)}${card.upgraded ? "+" : ""}, Cost ${stats.cost} Flux, ${escapeHtml(desc)}"
          >
            <div class="card-head">
              <span class="card-hotkey">${slot + 1}</span>
              <span class="card-name">${escapeHtml(def.name)}${card.upgraded ? "+" : ""}</span>
              <span class="card-cost tabular">${stats.cost}</span>
            </div>
            <div class="card-desc">${escapeHtml(desc)}</div>
            <div class="card-foot">
              <span class="card-elem-tag" style="color:${elem.color}">${elem.symbol} ${elem.label}</span>
              <span class="card-stat-chip">${escapeHtml(statLabel)}</span>
            </div>
          </button>
        `;
      })
      .join("");

    this.hudRefs.handDockEl.innerHTML = html;
  }

  private computeScreenKey(snapshot: UiSnapshot): string {
    const r = snapshot.run;
    switch (snapshot.screen) {
      case "title":
        return `title:${snapshot.save.selectedAspect}:${snapshot.save.selectedAscension}:${snapshot.save.chronodust}:${snapshot.controlsOpen}:${snapshot.daily?.date ?? ""}:${snapshot.daily?.modifierName ?? ""}:${snapshot.backend}`;
      case "sanctum":
        return `sanctum:${snapshot.save.chronodust}:${snapshot.save.selectedAspect}:${snapshot.save.selectedAscension}:${snapshot.save.unlockedAspects.join(",")}:${JSON.stringify(snapshot.save.upgrades)}:${snapshot.save.callsign}:${snapshot.exportedSaveCode.length}`;
      case "map":
        return r
          ? `map:${r.act}:${r.currentNodeId ?? ""}:${r.visitedNodeIds.join(",")}:${r.hp}:${r.gold}:${r.relics.map((x) => x.uid).join(",")}:${r.lastEventResult ?? ""}`
          : "map:none";
      case "reward":
        return r?.reward
          ? `reward:${r.reward.cardClaimed}:${r.reward.relicClaimed}:${r.relics.map((x) => x.uid).join(",")}`
          : "reward:none";
      case "forge":
        return r
          ? `forge:${snapshot.forgeTab}:${r.forgeActionsLeft}:${r.deck.map((c) => `${c.uid}${c.upgraded ? "+" : ""}`).join(",")}:${r.relics.map((x) => x.uid).join(",")}`
          : "forge:none";
      case "vault":
        return r
          ? `vault:${r.vaultRelics.map((x) => x.uid).join(",")}:${r.relics.map((x) => x.uid).join(",")}`
          : "vault:none";
      case "event":
        return r?.currentEvent ? `event:${r.currentEvent.id}:${r.gold}:${r.hp}` : "event:none";
      case "summary":
        return "summary-bg";
      case "combat":
        return "combat";
    }
  }

  private computeModalKey(snapshot: UiSnapshot): string {
    if (snapshot.leaderboardOpen) {
      return `lb:${snapshot.leaderboardMode}:${snapshot.leaderboardLoading}:${snapshot.leaderboardError ?? ""}:${snapshot.leaderboardEntries.length}`;
    }
    if (snapshot.paused) {
      return `pause:${snapshot.muted}`;
    }
    if (snapshot.screen === "summary" && snapshot.run?.summary) {
      return `summary:${snapshot.run.summary.score}:${snapshot.submitState.status}:${snapshot.submitState.rank ?? ""}:${snapshot.submitState.message}`;
    }
    return "none";
  }

  private renderScreen(snapshot: UiSnapshot): void {
    const r = snapshot.run;
    switch (snapshot.screen) {
      case "title":
        this.screenContainer.innerHTML = renderTitleScreenHtml(
          snapshot.save,
          snapshot.daily,
          snapshot.controlsOpen,
          snapshot.backend,
        );
        break;
      case "sanctum":
        this.screenContainer.innerHTML = renderSanctumOverlayHtml(
          snapshot.save,
          snapshot.exportedSaveCode,
        );
        break;
      case "map":
        this.screenContainer.innerHTML = r ? renderMapOverlayHtml(r) : "";
        break;
      case "reward":
        this.screenContainer.innerHTML = r ? renderRewardOverlayHtml(r) : "";
        break;
      case "forge":
        this.screenContainer.innerHTML = r ? renderForgeOverlayHtml(r, snapshot.forgeTab) : "";
        break;
      case "vault":
        this.screenContainer.innerHTML = r ? renderVaultOverlayHtml(r) : "";
        break;
      case "event":
        this.screenContainer.innerHTML = r ? renderEventOverlayHtml(r) : "";
        break;
      case "combat":
      case "summary":
        this.screenContainer.innerHTML = "";
        break;
    }
  }

  private renderModal(snapshot: UiSnapshot): void {
    if (snapshot.leaderboardOpen) {
      this.modalContainer.innerHTML = renderLeaderboardModalHtml(
        snapshot.leaderboardMode,
        snapshot.leaderboardLoading,
        snapshot.leaderboardError,
        snapshot.leaderboardEntries,
        snapshot.leaderboardDate,
      );
      return;
    }
    if (snapshot.paused) {
      this.modalContainer.innerHTML = renderPauseModalHtml(snapshot.muted);
      return;
    }
    if (snapshot.screen === "summary" && snapshot.run?.summary) {
      this.modalContainer.innerHTML = renderSummaryModalHtml(
        snapshot.run,
        snapshot.save.callsign,
        snapshot.submitState,
      );
      return;
    }
    this.modalContainer.innerHTML = "";
  }

  private focusFirstInteractive(container: HTMLElement): void {
    window.requestAnimationFrame(() => {
      const btn = container.querySelector<HTMLElement>(
        "button:not([disabled]), input:not([disabled])",
      );
      btn?.focus({ preventScroll: true });
    });
  }
}
