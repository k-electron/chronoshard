import type { DailyChallengeInfo, LeaderboardEntry } from "../net/api.js";
import {
  ACTION_META,
  CYCLE_HAND_COST,
  evaluateDamageCascade,
  formatKeyCodeLabel,
  getActiveAscensionMutators,
  getCardDef,
  getCardStats,
  getCycleHandCost,
  resolveKeyBindings,
} from "../sim/index.js";
import type {
  ActionId,
  AspectId,
  AspectLoadoutId,
  CardInstance,
  GameSettings,
  RunState,
  SanctumSave,
  SanctumUpgradeId,
  ScreenId,
  TouchControlsMode,
  VfxEvent,
} from "../sim/types.js";
import {
  type CodexElementFilter,
  type CodexRelicFilter,
  type CodexTab,
  renderCodexModalHtml,
} from "./codex.js";
import { renderHistoryModalHtml } from "./history.js";
import type { InputDevice } from "./input.js";
import {
  type CloudConflictState,
  type CloudUiStatus,
  type DeckViewKind,
  type ForgeTab,
  type ResumableRunInfo,
  renderCloudConflictModalHtml,
  renderDeckModalHtml,
  renderEventOverlayHtml,
  renderForgeOverlayHtml,
  renderLeaderboardModalHtml,
  renderMapOverlayHtml,
  renderPauseModalHtml,
  renderRewardOverlayHtml,
  renderSanctumOverlayHtml,
  renderSettingsModalHtml,
  renderSummaryModalHtml,
  renderTitleScreenHtml,
  renderTutorialCompleteModalHtml,
  renderVaultOverlayHtml,
} from "./overlays.js";
import { renderCardArtHtml, renderElementIconHtml } from "./pixelIcons.js";
import {
  ELEMENT_META,
  STATUS_LABEL,
  escapeHtml,
  getCardDescription,
  getCardSummaryStat,
  renderRelicRackHtml,
  renderReorderRelicStripHtml,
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
  codexOpen: boolean;
  codexTab: CodexTab;
  codexElementFilter: CodexElementFilter;
  codexRelicFilter: CodexRelicFilter;
  codexShowUpgraded: boolean;
  settingsOpen: boolean;
  deckView: DeckViewKind | null;
  tutorialBonusGranted: boolean;
  resumableRun: ResumableRunInfo | null;
  cloudStatus: CloudUiStatus;
  cloudConflict: CloudConflictState | null;
  rebindingAction: ActionId | null;
  rebindMessage: string | null;
  inputDevice: InputDevice;
  perfText: string;
  historyOpen: boolean;
  selectedHistoryId: string | null;
  historySeedError: string | null;
  pwaInstallAvailable: boolean;
}

export interface UiActions {
  onPlayStandard(): void;
  onPlayDaily(): void;
  onPlayTutorial(): void;
  onContinueRun(): void;
  onSkipTutorialStage(): void;
  onOpenSanctum(): void;
  onBackToTitle(): void;
  onToggleControls(): void;
  onOpenLeaderboard(mode?: "standard" | "daily"): void;
  onCloseLeaderboard(): void;
  onRefreshLeaderboard(): void;
  onOpenHistory(): void;
  onCloseHistory(): void;
  onSelectHistory(id: string): void;
  onCopyBuildCard(): void;
  onCopySummaryBuild(): void;
  onLaunchSeededBuild(raw: string): void;
  onReplayHistorySeed(): void;
  onInstallPwa(): void;
  onOpenCodex(): void;
  onCloseCodex(): void;
  onCodexTab(tab: CodexTab): void;
  onCodexFilter(filter: CodexElementFilter): void;
  onCodexRelicFilter(filter: CodexRelicFilter): void;
  onCodexToggleUpgraded(): void;
  onOpenSettings(): void;
  onCloseSettings(): void;
  onUpdateSettings(patch: Partial<GameSettings>): void;
  onStartRebind(action: ActionId): void;
  onResetBindings(): void;
  onOpenDeck(kind: DeckViewKind): void;
  onCloseDeck(): void;
  onToggleMute(): void;
  onTogglePause(): void;
  onAbandonRun(): void;
  onCastCardSlot(slot: number): void;
  onCycleHand(): void;
  onCardHover(slot: number | null): void;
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
  onSelectLoadout(aspect: AspectId, loadout: AspectLoadoutId): void;
  onUnlockLoadout(aspect: AspectId, loadout: AspectLoadoutId): void;
  onChangeAscension(delta: number): void;
  onBuyUpgrade(id: SanctumUpgradeId): void;
  onSetCallsign(callsign: string): void;
  onExportSave(): void;
  onImportSave(code: string): void;
  onCloudPush(): void;
  onCloudPull(): void;
  onPuterSignIn(): void;
  onPuterSignOut(): void;
  onPuterSyncNow(): void;
  onOpenConflict(): void;
  onResolveConflict(choice: "local" | "cloud" | "merge" | "cancel"): void;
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
  ascBadgeEl: HTMLElement;
  scoreEl: HTMLElement;
  comboEl: HTMLElement;
  relicRackEl: HTMLElement;
  timeFlowEl: HTMLElement;
  timeFlowText: HTMLElement;
  muteBtn: HTMLButtonElement;
  perfEl: HTMLElement;
  bossBarEl: HTMLElement;
  tutorialBarEl: HTMLElement;
  cascadeRibbonEl: HTMLElement;
  fluxValEl: HTMLElement;
  fluxMaxEl: HTMLElement;
  fluxOrbs: HTMLElement[];
  drawCountEl: HTMLElement;
  discardCountEl: HTMLElement;
  exhaustCountEl: HTMLElement;
  dashPillEl: HTMLElement;
  dashKeyEl: HTMLElement;
  dashTextEl: HTMLElement;
  cycleBtn: HTMLButtonElement;
  cycleKeyEl: HTMLElement;
  cycleTextEl: HTMLElement;
  hintEl: HTMLElement;
  handDockEl: HTMLElement;
}

function getCardReactionHint(element: string, status?: string): string {
  if (status === "stasis") return "Applies Freeze (65% slow). Follow with Clock/Force → SHATTER!";
  if (status === "fracture") return "Applies Crack (+35% dmg). Follow with Fire → MELTDOWN!";
  if (status === "scorch") return "Applies Burn DoT. Follow with Clock → THERMAL SHOCK!";
  if (element === "chrono") return "Pops Freeze (SHATTER) or Burn (THERMAL SHOCK).";
  if (element === "pyro") return "Triggers MELTDOWN blast on Cracked foes.";
  if (element === "kinetic") return "Pops Freeze for SHATTER burst.";
  if (element === "aegis") return "Full Shield block fires a counter blast.";
  return "";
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
  private lastBossSignature = "";
  private lastTutorialSignature = "";
  private lastBindingsSig = "";
  private rebindingActive = false;
  private lastHudPushTime = 0;
  private returnFocusEl: HTMLElement | null = null;
  private cascadeFadeTimer: number | null = null;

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
            void chip.offsetWidth;
            chip.classList.add("pulse");
          }
        }
        this.showCascadeRibbon(ev.breakdown.steps, ev.breakdown.total, ev.breakdown.crit);
      }
    }
  }

  private showCascadeRibbon(
    steps: readonly { valueText: string; kind: string }[],
    total: number,
    crit: boolean,
  ): void {
    const ribbon = this.hudRefs?.cascadeRibbonEl;
    if (!ribbon || steps.length === 0) return;
    const pills = steps
      .slice(0, 5)
      .map(
        (s) => `<span class="cr-step cr-${escapeHtml(s.kind)}">${escapeHtml(s.valueText)}</span>`,
      )
      .join(`<span class="cr-arrow">→</span>`);
    ribbon.innerHTML = `<span class="cr-label">GEAR</span>${pills}<span class="cr-arrow">=</span><strong class="cr-total tabular">${Math.round(total)}${crit ? "★" : ""}</strong>`;
    ribbon.classList.remove("hidden", "fade");
    if (this.cascadeFadeTimer !== null) {
      window.clearTimeout(this.cascadeFadeTimer);
    }
    this.cascadeFadeTimer = window.setTimeout(() => {
      ribbon.classList.add("fade");
    }, 2000);
  }

  public sync(snapshot: UiSnapshot, forceHud = false): void {
    this.rebindingActive = snapshot.rebindingAction !== null;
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
      this.actions.onCardHover(null);
    }

    const screenKey = inCombat ? "combat" : this.computeScreenKey(snapshot);
    if (screenKey !== this.lastScreenKey) {
      const prevWasCombat = this.lastScreenKey === "combat";
      this.lastScreenKey = screenKey;
      this.renderScreen(snapshot);
      if (prevWasCombat && !inCombat) {
        this.focusFirstInteractive(this.screenContainer);
      } else if (
        !inCombat &&
        !snapshot.paused &&
        !snapshot.leaderboardOpen &&
        !snapshot.historyOpen &&
        !snapshot.codexOpen &&
        !snapshot.settingsOpen &&
        !snapshot.cloudConflict &&
        !snapshot.deckView
      ) {
        this.focusFirstInteractive(this.screenContainer);
      }
    }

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
        if (this.returnFocusEl.isConnected) {
          this.returnFocusEl.focus({ preventScroll: true });
        }
        this.returnFocusEl = null;
      }
    }
  }

  public destroy(): void {
    if (this.cascadeFadeTimer !== null) {
      window.clearTimeout(this.cascadeFadeTimer);
      this.cascadeFadeTimer = null;
    }
    this.uiRoot.removeEventListener("click", this.onClickBound);
    this.uiRoot.removeEventListener("input", this.onInputBound);
    this.uiRoot.removeEventListener("change", this.onChangeBound);
    this.uiRoot.removeEventListener("pointerover", this.onPointerOverBound);
    this.uiRoot.removeEventListener("pointerout", this.onPointerOutBound);
    document.removeEventListener("keydown", this.onModalKeyDownBound);
    this.uiRoot.replaceChildren();
  }

  private readonly onModalKeyDownBound = (e: KeyboardEvent): void => {
    if (e.key !== "Tab" || this.lastModalKey === "none" || this.rebindingActive) return;
    if (!this.lastModalKey.startsWith("deck:")) {
      e.stopPropagation();
    }
    const focusables = Array.from(
      this.modalContainer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null);
    if (focusables.length === 0) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!first || !last) return;

    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !this.modalContainer.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus({ preventScroll: true });
      return;
    }

    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  private readonly onPointerOverBound = (e: Event): void => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const cardBtn = target.closest<HTMLElement>(".card-tile[data-slot]");
    if (cardBtn) {
      const slot = Number(cardBtn.dataset.slot);
      if (Number.isInteger(slot)) this.actions.onCardHover(slot);
    }
  };

  private readonly onPointerOutBound = (e: Event): void => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const cardBtn = target.closest<HTMLElement>(".card-tile[data-slot]");
    if (!cardBtn) return;
    const related = e instanceof PointerEvent ? e.relatedTarget : null;
    if (related instanceof Element && cardBtn.contains(related)) return;
    this.actions.onCardHover(null);
  };

  private readonly onInputBound = (e: Event): void => {
    const target = e.target;
    if (!(target instanceof HTMLInputElement)) return;
    const key = target.dataset.setting;
    if (!key || target.type !== "range") return;
    const val = Math.max(0, Math.min(1, Number(target.value) / 100));
    const strong = target.closest(".setting-row")?.querySelector("strong");
    if (strong) strong.textContent = `${Math.round(val * 100)}%`;
    this.actions.onUpdateSettings({ [key]: val } as Partial<GameSettings>);
  };

  private readonly onChangeBound = (e: Event): void => {
    const target = e.target;
    if (target instanceof HTMLSelectElement) {
      const selectKey = target.dataset.settingSelect;
      if (selectKey === "touchControls") {
        const val = target.value;
        if (val === "auto" || val === "on" || val === "off") {
          this.actions.onUpdateSettings({ touchControls: val as TouchControlsMode });
        }
      }
      return;
    }
    if (!(target instanceof HTMLInputElement)) return;
    const key = target.dataset.setting;
    if (!key || target.type !== "checkbox") return;
    this.actions.onUpdateSettings({ [key]: target.checked } as Partial<GameSettings>);
  };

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
      case "play-tutorial":
        this.actions.onPlayTutorial();
        break;
      case "skip-tutorial-stage":
        this.actions.onSkipTutorialStage();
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
      case "open-codex":
        this.actions.onOpenCodex();
        break;
      case "close-codex":
        this.actions.onCloseCodex();
        break;
      case "codex-tab": {
        const tab = actionEl.dataset.tab as CodexTab | undefined;
        if (tab) this.actions.onCodexTab(tab);
        break;
      }
      case "codex-filter": {
        const filter = actionEl.dataset.filter as CodexElementFilter | undefined;
        if (filter) this.actions.onCodexFilter(filter);
        break;
      }
      case "codex-relic-filter": {
        const filter = actionEl.dataset.filter as CodexRelicFilter | undefined;
        if (filter) this.actions.onCodexRelicFilter(filter);
        break;
      }
      case "codex-toggle-upgraded":
        this.actions.onCodexToggleUpgraded();
        break;
      case "open-settings":
        this.actions.onOpenSettings();
        break;
      case "close-settings":
        this.actions.onCloseSettings();
        break;
      case "open-deck":
        this.actions.onOpenDeck("deck");
        break;
      case "open-pile": {
        const kind = actionEl.dataset.pile as DeckViewKind | undefined;
        if (kind) this.actions.onOpenDeck(kind);
        break;
      }
      case "close-deck":
        this.actions.onCloseDeck();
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
      case "open-history":
        this.actions.onOpenHistory();
        break;
      case "close-history":
        this.actions.onCloseHistory();
        break;
      case "select-history": {
        const id = actionEl.dataset.historyId;
        if (id) this.actions.onSelectHistory(id);
        break;
      }
      case "copy-build":
        this.actions.onCopyBuildCard();
        break;
      case "copy-summary-build":
        this.actions.onCopySummaryBuild();
        break;
      case "launch-seeded-build": {
        const input = this.modalContainer.querySelector<HTMLInputElement>("#history-seed-input");
        this.actions.onLaunchSeededBuild(input?.value ?? "");
        break;
      }
      case "replay-history-seed":
        this.actions.onReplayHistorySeed();
        break;
      case "install-pwa":
        this.actions.onInstallPwa();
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
      case "cycle-hand":
        this.actions.onCycleHand();
        break;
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
      case "select-loadout": {
        const aspect = actionEl.dataset.aspect as AspectId | undefined;
        const loadout = actionEl.dataset.loadout as AspectLoadoutId | undefined;
        if (aspect && (loadout === "standard" || loadout === "alternate")) {
          this.actions.onSelectLoadout(aspect, loadout);
        }
        break;
      }
      case "unlock-loadout": {
        const aspect = actionEl.dataset.aspect as AspectId | undefined;
        const loadout = actionEl.dataset.loadout as AspectLoadoutId | undefined;
        if (aspect && (loadout === "standard" || loadout === "alternate")) {
          this.actions.onUnlockLoadout(aspect, loadout);
        }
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
      case "continue-run":
        this.actions.onContinueRun();
        break;
      case "puter-signin":
        this.actions.onPuterSignIn();
        break;
      case "puter-signout":
        this.actions.onPuterSignOut();
        break;
      case "puter-sync":
        this.actions.onPuterSyncNow();
        break;
      case "open-conflict":
        this.actions.onOpenConflict();
        break;
      case "conflict-keep-local":
        this.actions.onResolveConflict("local");
        break;
      case "conflict-use-cloud":
        this.actions.onResolveConflict("cloud");
        break;
      case "conflict-merge":
        this.actions.onResolveConflict("merge");
        break;
      case "conflict-cancel":
        this.actions.onResolveConflict("cancel");
        break;
      case "start-rebind": {
        const rebindAction = actionEl.dataset.rebindAction as ActionId | undefined;
        if (rebindAction) this.actions.onStartRebind(rebindAction);
        break;
      }
      case "reset-bindings":
        this.actions.onResetBindings();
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
    this.uiRoot.addEventListener("input", this.onInputBound);
    this.uiRoot.addEventListener("change", this.onChangeBound);
    this.uiRoot.addEventListener("pointerover", this.onPointerOverBound);
    this.uiRoot.addEventListener("pointerout", this.onPointerOutBound);
    document.addEventListener("keydown", this.onModalKeyDownBound);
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
            <span id="hud-aegis-badge" class="aegis-badge hidden" title="Shield blocks hits before HP. Full block fires a counter blast!" aria-label="Shield">
              <span aria-hidden="true">■</span><span id="hud-aegis" class="tabular">0</span>
            </span>
          </div>
          <div class="hud-stats-row">
            <span class="hud-stat">RM <strong id="hud-floor" class="tabular">1-1</strong><span id="hud-asc-badge" class="hud-asc-badge tabular hidden"></span></span>
            <span class="hud-stat">SCORE <strong id="hud-score" class="tabular">0</strong></span>
            <span id="hud-combo" class="combo-badge inactive tabular" title="Combo grows on Kills and bullet Grazes">0×</span>
          </div>
        </div>

        <div id="hud-relic-rack" class="relic-rack glass-pill" aria-label="Equipped Gear"></div>

        <div class="hud-top-right">
          <div id="hud-time-flow" class="time-flow time-flow-pill" title="Time crawls at 5% while still, snaps to 100% when moving/dashing/casting" aria-live="off">
            <span class="tf-dot" aria-hidden="true"></span>
            <span id="hud-time-flow-text" class="tabular">SLOW 5%</span>
          </div>
          <button id="btn-hud-codex" type="button" class="btn btn-ghost btn-icon" data-action="open-codex" aria-label="Open Field Manual" title="Field Manual (C)">?</button>
          <button id="btn-hud-settings" type="button" class="btn btn-ghost btn-icon" data-action="open-settings" aria-label="Open options" title="Options">⚙</button>
          <button id="btn-mute" type="button" class="btn btn-ghost btn-icon" data-action="toggle-mute" aria-label="Toggle mute" title="Mute (M)" data-muted="false"><svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="5" width="2" height="4" fill="#e8e0cf"/><rect x="4" y="4" width="2" height="6" fill="#e8e0cf"/><rect x="6" y="2" width="2" height="10" fill="#e8e0cf"/><rect x="9" y="5" width="1" height="4" fill="#4ec5d4"/><rect x="11" y="3" width="1" height="8" fill="#4ec5d4"/></svg></button>
          <button id="btn-pause" type="button" class="btn btn-ghost btn-icon" data-action="pause-open" aria-label="Pause game" title="Pause (P / Esc)">⏸</button>
        </div>
      </div>

      <div id="hud-perf" class="hud-perf-badge tabular hidden" aria-live="off"></div>
      <div id="hud-boss-bar" class="hud-boss-bar hidden" aria-live="off"></div>
      <div id="hud-tutorial-bar" class="hud-tutorial-bar hidden" aria-live="polite"></div>

      <div class="hud-center">
        <div id="hud-onboarding" class="onboarding-hint">
          <span><span class="kbd">WASD</span> move</span>
          <span><span class="kbd">SPACE</span> dash</span>
          <span><span class="kbd">1–4</span> cast</span>
          <span><span class="kbd">R</span> cycle</span>
          <span><span class="kbd">C</span> manual</span>
        </div>
      </div>

      <div class="hud-bottom-wrap">
        <div id="hud-cascade-ribbon" class="cascade-ribbon hidden" aria-live="off"></div>
        <div class="hud-bottom">
          <div class="hud-side-cluster glass-panel">
            <div class="flux-readout tabular" title="Flux casts cards & refills even in 5% slow-mo">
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
              <button type="button" class="pile-btn" data-action="open-pile" data-pile="draw" title="Inspect Draw Pile">D:<strong id="hud-draw">0</strong></button>
              <button type="button" class="pile-btn" data-action="open-pile" data-pile="discard" title="Inspect Discard Pile">R:<strong id="hud-discard">0</strong></button>
              <button type="button" class="pile-btn" data-action="open-pile" data-pile="exhaust" title="Inspect Exhaust Pile">X:<strong id="hud-exhaust">0</strong></button>
            </div>
          </div>

          <div id="hud-hand" class="hand-dock" aria-label="Active card hand"></div>

          <div class="hud-side-cluster right glass-panel">
            <div id="hud-dash-pill" class="dash-pill" title="Dash grants i-frames. Graze bullets for +Flux!">
              <span id="hud-dash-key" class="kbd">SPACE</span>
              <span id="hud-dash-text" class="tabular">READY</span>
            </div>
            <button id="btn-cycle-hand" type="button" class="dash-pill cycle-btn" data-action="cycle-hand" title="Discard hand & draw 4 fresh cards (${CYCLE_HAND_COST} Flux, 4s CD)">
              <span id="hud-cycle-key" class="kbd">R</span>
              <span id="hud-cycle-text" class="tabular">CYCLE · ${CYCLE_HAND_COST}</span>
            </button>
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
      ascBadgeEl: q("#hud-asc-badge"),
      scoreEl: q("#hud-score"),
      comboEl: q("#hud-combo"),
      relicRackEl: q("#hud-relic-rack"),
      timeFlowEl: q("#hud-time-flow"),
      timeFlowText: q("#hud-time-flow-text"),
      muteBtn: q<HTMLButtonElement>("#btn-mute"),
      perfEl: q("#hud-perf"),
      bossBarEl: q("#hud-boss-bar"),
      tutorialBarEl: q("#hud-tutorial-bar"),
      cascadeRibbonEl: q("#hud-cascade-ribbon"),
      fluxValEl: q("#hud-flux"),
      fluxMaxEl: q("#hud-flux-max"),
      fluxOrbs: orbFills,
      drawCountEl: q("#hud-draw"),
      discardCountEl: q("#hud-discard"),
      exhaustCountEl: q("#hud-exhaust"),
      dashPillEl: q("#hud-dash-pill"),
      dashKeyEl: q("#hud-dash-key"),
      dashTextEl: q("#hud-dash-text"),
      cycleBtn: q<HTMLButtonElement>("#btn-cycle-hand"),
      cycleKeyEl: q("#hud-cycle-key"),
      cycleTextEl: q("#hud-cycle-text"),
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

    refs.floorEl.textContent =
      run.mode === "tutorial" && run.tutorial
        ? `T-${run.tutorial.stageIndex + 1}`
        : `${run.act}-${run.floor}`;
    if (run.mode !== "tutorial" && run.ascension > 0) {
      const mutTags = getActiveAscensionMutators(run.ascension)
        .map((m) => `A${m.tier} ${m.name} (${m.shortTag})`)
        .join(" · ");
      refs.ascBadgeEl.textContent = `A${run.ascension}`;
      refs.ascBadgeEl.title = `Ascension ${run.ascension}: ${mutTags}`;
      refs.ascBadgeEl.classList.remove("hidden");
    } else {
      refs.ascBadgeEl.classList.add("hidden");
      refs.ascBadgeEl.title = "";
    }
    refs.scoreEl.textContent = run.score.toLocaleString();

    refs.comboEl.textContent = `${p.comboCount}×`;
    refs.comboEl.classList.toggle("inactive", p.comboCount <= 0);

    const inWarp = Boolean(arena.inChronoWarp);
    const pct = Math.round(arena.timeScale * 100);
    const active = arena.timeScale > 0.3;
    refs.timeFlowEl.classList.toggle("active", active);
    refs.timeFlowEl.classList.toggle("warp", inWarp);
    refs.timeFlowText.textContent = inWarp ? "WARP!" : active ? `GO ${pct}%` : `SLOW ${pct}%`;
    refs.timeFlowEl.title = inWarp
      ? "Inside a Warp field — slow-mo floor raised to 38%!"
      : "Time crawls at 5% while still, snaps to 100% when moving/dashing/casting";

    const nextMuted = snapshot.muted ? "true" : "false";
    if (refs.muteBtn.dataset.muted !== nextMuted) {
      refs.muteBtn.dataset.muted = nextMuted;
      refs.muteBtn.innerHTML = snapshot.muted
        ? '<svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="5" width="2" height="4" fill="#76708a"/><rect x="4" y="4" width="2" height="6" fill="#76708a"/><rect x="6" y="2" width="2" height="10" fill="#76708a"/><rect x="9" y="5" width="1" height="1" fill="#d63244"/><rect x="10" y="6" width="2" height="2" fill="#d63244"/><rect x="12" y="5" width="1" height="1" fill="#d63244"/><rect x="9" y="8" width="1" height="1" fill="#d63244"/><rect x="12" y="8" width="1" height="1" fill="#d63244"/></svg>'
        : '<svg width="14" height="14" viewBox="0 0 14 14" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="5" width="2" height="4" fill="#e8e0cf"/><rect x="4" y="4" width="2" height="6" fill="#e8e0cf"/><rect x="6" y="2" width="2" height="10" fill="#e8e0cf"/><rect x="9" y="5" width="1" height="4" fill="#4ec5d4"/><rect x="11" y="3" width="1" height="8" fill="#4ec5d4"/></svg>';
    }
    refs.muteBtn.setAttribute("aria-pressed", nextMuted);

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

    const dashReady = p.dashCooldown <= 0.02;
    refs.dashPillEl.classList.toggle("cooling", !dashReady);
    refs.dashTextEl.textContent = dashReady ? "READY" : `${p.dashCooldown.toFixed(1)}s`;

    const cycleCost = getCycleHandCost(run.ascension);
    const cycleReady = p.cycleCooldown <= 0.02 && p.flux >= cycleCost;
    refs.cycleBtn.disabled = !cycleReady;
    refs.cycleBtn.classList.toggle("cooling", !cycleReady);
    refs.cycleBtn.title = `Discard hand & draw 4 fresh cards (${cycleCost} Flux, 4s CD)`;
    refs.cycleTextEl.textContent =
      p.cycleCooldown > 0.05 ? `${p.cycleCooldown.toFixed(1)}s` : `CYCLE · ${cycleCost}`;

    // Performance telemetry HUD pill (toggleable in Options)
    const showPerf = Boolean(snapshot.save.settings.showPerfHud && snapshot.perfText);
    refs.perfEl.classList.toggle("hidden", !showPerf);
    if (showPerf && refs.perfEl.textContent !== snapshot.perfText) {
      refs.perfEl.textContent = snapshot.perfText;
    }

    // Dynamic rebound keyboard / gamepad glyphs
    const bindings = resolveKeyBindings(snapshot.save.settings.keyBindings);
    const bindingsSig = `${snapshot.inputDevice}:${JSON.stringify(bindings)}`;
    const slotLabels: readonly string[] =
      snapshot.inputDevice === "gamepad"
        ? [
            ACTION_META.cast1.gamepadGlyph,
            ACTION_META.cast2.gamepadGlyph,
            ACTION_META.cast3.gamepadGlyph,
            ACTION_META.cast4.gamepadGlyph,
          ]
        : [
            formatKeyCodeLabel(bindings.cast1),
            formatKeyCodeLabel(bindings.cast2),
            formatKeyCodeLabel(bindings.cast3),
            formatKeyCodeLabel(bindings.cast4),
          ];
    if (bindingsSig !== this.lastBindingsSig) {
      this.lastBindingsSig = bindingsSig;
      const dashGlyph =
        snapshot.inputDevice === "gamepad"
          ? ACTION_META.dash.gamepadGlyph
          : formatKeyCodeLabel(bindings.dash);
      const cycleGlyph =
        snapshot.inputDevice === "gamepad"
          ? ACTION_META.cycleHand.gamepadGlyph
          : formatKeyCodeLabel(bindings.cycleHand);
      const moveGlyph =
        snapshot.inputDevice === "gamepad"
          ? "LS"
          : `${formatKeyCodeLabel(bindings.moveUp)}${formatKeyCodeLabel(bindings.moveLeft)}${formatKeyCodeLabel(bindings.moveDown)}${formatKeyCodeLabel(bindings.moveRight)}`;
      const codexGlyph =
        snapshot.inputDevice === "gamepad"
          ? ACTION_META.codex.gamepadGlyph
          : formatKeyCodeLabel(bindings.codex);
      const castGlyph =
        snapshot.inputDevice === "gamepad"
          ? "X/Y/B/LB"
          : slotLabels.join("") === "1234"
            ? "1–4"
            : slotLabels.join("/");
      refs.dashKeyEl.textContent = dashGlyph;
      refs.cycleKeyEl.textContent = cycleGlyph;
      refs.hintEl.innerHTML =
        snapshot.inputDevice === "touch"
          ? ""
          : `
        <span><span class="kbd">${escapeHtml(moveGlyph)}</span> move</span>
        <span><span class="kbd">${escapeHtml(dashGlyph)}</span> dash</span>
        <span><span class="kbd">${escapeHtml(castGlyph)}</span> cast</span>
        <span><span class="kbd">${escapeHtml(cycleGlyph)}</span> cycle</span>
        <span><span class="kbd">${escapeHtml(codexGlyph)}</span> manual</span>
      `;
    }

    // Onboarding hint hidden in tutorial and on touch devices
    const isTouch = snapshot.inputDevice === "touch";
    const showHint =
      !isTouch &&
      run.mode !== "tutorial" &&
      snapshot.save.settings.showInRunHints &&
      run.floor <= 1 &&
      !snapshot.onboardingDismissed;
    refs.hintEl.classList.toggle("fade-out", !showHint);
    refs.hintEl.classList.toggle("hidden", isTouch || run.mode === "tutorial" || run.floor > 1);

    // Boss Health Bar
    const boss = arena.enemies.find((e) => e.isBoss && e.hp > 0);
    if (boss) {
      const bSig = `${boss.id}:${Math.ceil(boss.hp)}:${Math.ceil(boss.shield)}:${boss.phase}:${boss.statuses.fracture > 0 ? 1 : 0}:${boss.statuses.scorchStacks}:${boss.statuses.stasis > 0 ? 1 : 0}`;
      if (bSig !== this.lastBossSignature) {
        this.lastBossSignature = bSig;
        const hpFrac = Math.max(0, Math.min(100, (boss.hp / Math.max(1, boss.maxHp)) * 100));
        const shFrac = Math.min(100, (boss.shield / Math.max(1, boss.maxHp * 0.4)) * 100);
        const statuses: string[] = [];
        if (boss.statuses.fracture > 0)
          statuses.push(`<span class="bs-tag frac">${STATUS_LABEL.fracture}</span>`);
        if (boss.statuses.scorchStacks > 0)
          statuses.push(
            `<span class="bs-tag scor">${STATUS_LABEL.scorch} ×${boss.statuses.scorchStacks}</span>`,
          );
        if (boss.statuses.stasis > 0)
          statuses.push(`<span class="bs-tag stas">${STATUS_LABEL.stasis}</span>`);
        refs.bossBarEl.innerHTML = `
          <div class="boss-bar-head">
            <strong class="boss-name">${escapeHtml(boss.name)}</strong>
            <div class="boss-tags">${statuses.join("")}<span class="boss-phase-pill">PHASE ${boss.phase}/3</span></div>
            <span class="boss-hp-num tabular">${Math.ceil(boss.hp)} / ${boss.maxHp}</span>
          </div>
          <div class="boss-track">
            <div class="boss-fill" style="width:${hpFrac}%"></div>
            ${boss.shield > 0 ? `<div class="boss-shield-fill" style="width:${shFrac}%"></div>` : ""}
            <span class="boss-notch" style="left:66.6%"></span>
            <span class="boss-notch" style="left:33.3%"></span>
          </div>
        `;
      }
      refs.bossBarEl.classList.remove("hidden");
    } else {
      refs.bossBarEl.classList.add("hidden");
    }

    // Tutorial Briefing Bar
    if (run.mode === "tutorial" && run.tutorial) {
      const tut = run.tutorial;
      const tSig = `${tut.stageIndex}:${tut.objectives.map((o) => (o.done ? 1 : 0)).join("")}:${run.relics.map((r) => r.uid).join(",")}`;
      if (tSig !== this.lastTutorialSignature) {
        this.lastTutorialSignature = tSig;
        const objs = tut.objectives
          .map(
            (o) =>
              `<span class="tut-obj ${o.done ? "done" : ""}"><span aria-hidden="true">${o.done ? "✓" : "○"}</span> ${escapeHtml(o.label)}</span>`,
          )
          .join("");
        const reorderInline =
          tut.stageIndex === 5
            ? `<div class="tut-reorder-inline">${renderReorderRelicStripHtml(run.relics)}</div>`
            : "";
        refs.tutorialBarEl.innerHTML = `
          <div class="tut-bar-top">
            <span class="tut-stage-badge tabular">STAGE ${tut.stageIndex + 1}/${tut.totalStages}</span>
            <strong class="tut-title">${escapeHtml(tut.title)}</strong>
            <span class="tut-sub">${escapeHtml(tut.subtitle)}</span>
            <div class="tut-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-action="skip-tutorial-stage">Skip Step</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="back-title">Exit</button>
            </div>
          </div>
          <div class="tut-obj-row">${objs}</div>
          ${reorderInline}
        `;
      }
      refs.tutorialBarEl.classList.remove("hidden");
    } else {
      refs.tutorialBarEl.classList.add("hidden");
    }

    // Gear rack
    const relicSig = run.relics.map((r) => `${r.uid}:${r.rarity}:${r.counter}`).join("|");
    if (relicSig !== this.lastRelicSignature) {
      this.lastRelicSignature = relicSig;
      refs.relicRackEl.innerHTML = renderRelicRackHtml(run.relics);
    }

    // Hand cards (include combo/aegis/relicSig/bindingsSig so live damage & key badges stay accurate!)
    const handSig = `${bindingsSig}|${snapshot.selectedSlot ?? -1}|${p.comboCount}|${p.aegis > 0 ? 1 : 0}|${relicSig}|${[
      0, 1, 2, 3,
    ]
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
      this.renderHandCards(run, arena.hand, p.flux, snapshot.selectedSlot, slotLabels);
    }
  }

  private renderHandCards(
    run: RunState,
    hand: readonly CardInstance[],
    flux: number,
    selectedSlot: number | null,
    slotLabels: readonly string[],
  ): void {
    if (!this.hudRefs || !run.arena) return;
    const p = run.arena.player;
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
        const desc = getCardDescription(def, card.upgraded);
        const hotkeyLabel = slotLabels[slot] ?? String(slot + 1);

        let statLabel = getCardSummaryStat(stats);
        let boosted = false;
        let cascadeTip = "";
        if (stats.baseDamage > 0) {
          const preview = evaluateDamageCascade(def, stats.baseDamage, run.relics, {
            comboCount: p.comboCount,
            playerHpRatio: p.hp / Math.max(1, p.maxHp),
            playerAegis: p.aegis,
            metaDamageBonusPct: run.metaDamageBonusPct,
            doubleRelicMult: run.arena?.dailyModifierId === "glass_prism",
            skipCritRoll: true,
          });
          if (preview.total > stats.baseDamage) {
            boosted = true;
          }
          statLabel =
            stats.projectileCount > 1
              ? `${preview.total}×${stats.projectileCount}`
              : `${preview.total} DMG`;
          if (preview.steps.length > 0) {
            cascadeTip = `Base ${stats.baseDamage} → ${preview.steps.map((s) => s.valueText).join(" → ")} = ${preview.total}`;
          }
        }
        const reactionHint = getCardReactionHint(def.element, stats.statusApplied);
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
            aria-label="Slot ${slot + 1} (${escapeHtml(hotkeyLabel)}): ${escapeHtml(def.name)}${card.upgraded ? "+" : ""}, Cost ${stats.cost} Flux, ${escapeHtml(desc)}"
          >
            <div class="card-hover-tip" role="tooltip">
              ${cascadeTip ? `<div class="cht-cascade">${escapeHtml(cascadeTip)}</div>` : ""}
              ${reactionHint ? `<div class="cht-hint">${escapeHtml(reactionHint)}</div>` : ""}
            </div>
            <div class="card-head">
              <span class="card-hotkey">${escapeHtml(hotkeyLabel)}</span>
              <span class="card-name">${escapeHtml(def.name)}${card.upgraded ? "+" : ""}</span>
              <span class="card-cost tabular">${stats.cost}</span>
            </div>
            <div class="card-art-frame">${renderCardArtHtml(card.defId, 2)}</div>
            <div class="card-desc">${escapeHtml(desc)}</div>
            <div class="card-foot">
              <span class="card-elem-tag" style="color:${elem.color}">${renderElementIconHtml(def.element, 2)} ${elem.label}</span>
              <span class="card-stat-chip${boosted ? " boosted" : ""}">${escapeHtml(statLabel)}</span>
            </div>
          </button>
        `;
      })
      .join("");

    this.hudRefs.handDockEl.innerHTML = html;
  }

  private computeScreenKey(snapshot: UiSnapshot): string {
    const r = snapshot.run;
    const cloudKey = `${snapshot.cloudStatus.state}:${snapshot.cloudStatus.username ?? ""}:${snapshot.cloudStatus.revision}:${snapshot.cloudStatus.lastSyncedAt ?? ""}:${snapshot.cloudStatus.message ?? ""}`;
    switch (snapshot.screen) {
      case "title": {
        const resKey = snapshot.resumableRun
          ? `${snapshot.resumableRun.act}-${snapshot.resumableRun.floor}:${Math.ceil(snapshot.resumableRun.hp)}`
          : "none";
        return `title:${snapshot.save.selectedAspect}:${snapshot.save.selectedAscension}:${snapshot.save.chronodust}:${snapshot.save.tutorialCompleted}:${snapshot.save.totalRuns}:${snapshot.controlsOpen}:${snapshot.daily?.date ?? ""}:${snapshot.daily?.modifierName ?? ""}:${snapshot.backend}:${resKey}:${cloudKey}:${snapshot.pwaInstallAvailable}:${JSON.stringify(snapshot.save.settings.keyBindings ?? {})}`;
      }
      case "sanctum":
        return `sanctum:${snapshot.save.chronodust}:${snapshot.save.selectedAspect}:${snapshot.save.selectedAscension}:${snapshot.save.unlockedAspects.join(",")}:${snapshot.save.unlockedLoadouts.join(",")}:${JSON.stringify(snapshot.save.selectedLoadouts)}:${JSON.stringify(snapshot.save.upgrades)}:${snapshot.save.callsign}:${snapshot.exportedSaveCode.length}:${cloudKey}`;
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
    if (snapshot.cloudConflict) {
      return `conflict:${snapshot.cloudConflict.localSummary.revision}:${snapshot.cloudConflict.remoteSummary.revision}:${snapshot.cloudConflict.localSummary.chronodust}:${snapshot.cloudConflict.remoteSummary.chronodust}:${snapshot.cloudConflict.reason}`;
    }
    if (snapshot.codexOpen) {
      return `codex:${snapshot.codexTab}:${snapshot.codexElementFilter}:${snapshot.codexRelicFilter}:${snapshot.codexShowUpgraded}`;
    }
    if (snapshot.settingsOpen) {
      const s = snapshot.save.settings;
      return `settings:${s.reduceFlashes}:${s.highContrastTelegraphs}:${s.showInRunHints}:${Boolean(s.showPerfHud)}:${s.postProcessing !== false}:${s.touchControls ?? "auto"}:${JSON.stringify(s.keyBindings ?? {})}:${snapshot.rebindingAction ?? ""}:${snapshot.rebindMessage ?? ""}`;
    }
    if (snapshot.deckView) {
      const r = snapshot.run;
      const count = r
        ? snapshot.deckView === "deck"
          ? r.deck.length
          : snapshot.deckView === "draw"
            ? (r.arena?.drawPile.length ?? 0)
            : snapshot.deckView === "discard"
              ? (r.arena?.discardPile.length ?? 0)
              : (r.arena?.exhaustPile.length ?? 0)
        : 0;
      return `deck:${snapshot.deckView}:${count}`;
    }
    if (snapshot.historyOpen) {
      return `history:${snapshot.save.runHistory?.length ?? 0}:${snapshot.selectedHistoryId ?? ""}:${snapshot.historySeedError ?? ""}`;
    }
    if (snapshot.leaderboardOpen) {
      return `lb:${snapshot.leaderboardMode}:${snapshot.leaderboardLoading}:${snapshot.leaderboardError ?? ""}:${snapshot.leaderboardEntries.length}`;
    }
    if (snapshot.run?.mode === "tutorial" && snapshot.run.tutorial?.completed) {
      return `tutdone:${snapshot.tutorialBonusGranted}:${snapshot.run.reactionsTriggered}:${snapshot.run.maxHit}`;
    }
    if (snapshot.paused) {
      const cycleCost = snapshot.run ? getCycleHandCost(snapshot.run.ascension) : CYCLE_HAND_COST;
      return `pause:${snapshot.muted}:${cycleCost}:${JSON.stringify(snapshot.save.settings.keyBindings ?? {})}`;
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
          snapshot.resumableRun,
          snapshot.cloudStatus,
          snapshot.pwaInstallAvailable,
        );
        break;
      case "sanctum":
        this.screenContainer.innerHTML = renderSanctumOverlayHtml(
          snapshot.save,
          snapshot.exportedSaveCode,
          snapshot.cloudStatus,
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
    if (snapshot.cloudConflict) {
      this.modalContainer.innerHTML = renderCloudConflictModalHtml(snapshot.cloudConflict);
      return;
    }
    if (snapshot.codexOpen) {
      this.modalContainer.innerHTML = renderCodexModalHtml(
        snapshot.codexTab,
        snapshot.codexElementFilter,
        snapshot.codexRelicFilter,
        snapshot.codexShowUpgraded,
      );
      return;
    }
    if (snapshot.settingsOpen) {
      this.modalContainer.innerHTML = renderSettingsModalHtml(
        snapshot.save.settings,
        snapshot.rebindingAction,
        snapshot.rebindMessage,
      );
      return;
    }
    if (snapshot.deckView && snapshot.run) {
      const r = snapshot.run;
      const cards =
        snapshot.deckView === "deck"
          ? r.deck
          : snapshot.deckView === "draw"
            ? (r.arena?.drawPile ?? [])
            : snapshot.deckView === "discard"
              ? (r.arena?.discardPile ?? [])
              : (r.arena?.exhaustPile ?? []);
      this.modalContainer.innerHTML = renderDeckModalHtml(snapshot.deckView, cards);
      return;
    }
    if (snapshot.historyOpen) {
      this.modalContainer.innerHTML = renderHistoryModalHtml(
        snapshot.save.runHistory ?? [],
        snapshot.selectedHistoryId,
        snapshot.historySeedError,
      );
      return;
    }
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
    if (snapshot.run?.mode === "tutorial" && snapshot.run.tutorial?.completed) {
      this.modalContainer.innerHTML = renderTutorialCompleteModalHtml(
        snapshot.tutorialBonusGranted,
        snapshot.run.reactionsTriggered,
        snapshot.run.maxHit,
      );
      return;
    }
    if (snapshot.paused) {
      const cycleCost = snapshot.run ? getCycleHandCost(snapshot.run.ascension) : CYCLE_HAND_COST;
      this.modalContainer.innerHTML = renderPauseModalHtml(
        snapshot.muted,
        cycleCost,
        snapshot.save.settings,
      );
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
