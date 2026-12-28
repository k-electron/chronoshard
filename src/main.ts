import { AudioEngine } from "./audio/index.js";
import {
  type DailyChallengeInfo,
  type LeaderboardEntry,
  buildSubmitPayload,
  fetchCloudSave,
  fetchDailyChallenge,
  fetchLeaderboard,
  pushCloudSave,
  submitRun,
} from "./net/api.js";
import { PixiRenderer, type PreviewCardSpec } from "./render/index.js";
import {
  advanceTutorialStage,
  chooseCardReward,
  chooseEventOption,
  claimRelicReward,
  claimVaultRelic,
  completeTutorial,
  createRun,
  createTutorialRun,
  exportSaveCode,
  forgePurgeCard,
  forgeRerollRelic,
  forgeUpgradeCard,
  getAspectLoadoutDef,
  getCardDef,
  getCardStats,
  getSelectableNodeIds,
  importSaveCode,
  loadSave,
  migrateSave,
  persistSave,
  proceedToMap,
  purchaseUpgrade,
  recordRunResult,
  reorderRelic,
  selectAscension,
  selectAspect,
  selectAspectLoadout,
  selectMapNode,
  skipReward,
  stepRun,
  unlockAspect,
  unlockAspectLoadout,
  updateSettings,
  validateSave,
} from "./sim/index.js";
import type {
  AspectId,
  AspectLoadoutId,
  GameSettings,
  RunState,
  SanctumSave,
  SanctumUpgradeId,
  ScreenId,
} from "./sim/types.js";
import type { CodexElementFilter, CodexRelicFilter, CodexTab } from "./ui/codex.js";
import { InputController } from "./ui/input.js";
import type { DeckViewKind, ForgeTab } from "./ui/overlays.js";
import { type SubmitScoreState, UiManager, type UiSnapshot } from "./ui/renderer.js";

const FIXED_DT = 1 / 60;
const MAX_REAL_DT = 0.05;
const PROFILE_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

interface DebugHandle {
  readonly screen: ScreenId;
  readonly mode: "standard" | "daily" | "tutorial" | null;
  readonly seed: string | null;
  readonly dailyDate: string | null;
  readonly backend: string;
  readonly act: number;
  readonly floor: number;
  readonly score: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly aegis: number;
  readonly flux: number;
  readonly maxFlux: number;
  readonly timeScale: number;
  readonly comboCount: number;
  readonly reactionsTriggered: number;
  readonly tutorialStage: number;
  readonly tutorialStageId: string | null;
  readonly tutorialCompleted: boolean;
  readonly codexOpen: boolean;
  readonly settingsOpen: boolean;
  readonly deckOpen: boolean;
  readonly playerPos: { readonly x: number; readonly y: number } | null;
  readonly enemyCount: number;
  readonly enemies: readonly {
    readonly id: string;
    readonly archetypeId: string;
    readonly hp: number;
    readonly maxHp: number;
    readonly x: number;
    readonly y: number;
  }[];
  readonly hand: readonly {
    readonly uid: string;
    readonly defId: string;
    readonly upgraded: boolean;
    readonly cost: number;
  }[];
  readonly relics: readonly {
    readonly uid: string;
    readonly defId: string;
    readonly rarity: string;
  }[];
  readonly selectableNodes: readonly string[];
  readonly wave: number;
  readonly maxWaves: number;
  readonly cleared: boolean;
  readonly failed: boolean;
  readonly muted: boolean;
  readonly errors: readonly string[];
}

declare global {
  interface Window {
    __CHRONOSHARD_DEBUG__?: DebugHandle;
    render_game_to_text?: () => string;
  }
}

function getSafeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function generateProfileId(): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replaceAll("-", "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36).slice(-4);
  return `cs_${random}`;
}

function ensureValidProfileId(save: SanctumSave): void {
  if (!PROFILE_ID_REGEX.test(save.profileId) || save.profileId === "local_default") {
    save.profileId = generateProfileId();
  }
}

async function bootstrap(): Promise<void> {
  const canvasHost = document.getElementById("canvas-host");
  const uiRoot = document.getElementById("ui-root");
  const toastRegion = document.getElementById("toast-region");
  if (!canvasHost || !uiRoot || !toastRegion) {
    throw new Error("Missing required root DOM nodes");
  }

  const runtimeErrors: string[] = [];
  window.addEventListener("error", (ev) => {
    runtimeErrors.push(ev.message || "Uncaught error");
    if (runtimeErrors.length > 20) runtimeErrors.shift();
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const msg = ev.reason instanceof Error ? ev.reason.message : String(ev.reason);
    runtimeErrors.push(msg);
    if (runtimeErrors.length > 20) runtimeErrors.shift();
  });

  const storage = getSafeStorage();
  let save: SanctumSave = loadSave(storage);
  if (save.profileId === "local_default") {
    ensureValidProfileId(save);
    persistSave(save, storage);
  }

  const audio = new AudioEngine();
  const renderer = new PixiRenderer();
  let backend = "initializing";

  try {
    const initResult = await renderer.init(canvasHost);
    backend = initResult.backend;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    runtimeErrors.push(`Renderer init failed: ${msg}`);
    backend = "error";
  }

  // Application state
  let screen: ScreenId = "title";
  let run: RunState | null = null;
  let lastRunMode: "standard" | "daily" = "standard";
  let paused = false;
  let controlsOpen = false;
  let forgeTab: ForgeTab = "upgrade";
  let exportedSaveCode = "";
  let onboardingDismissed = false;
  let daily: DailyChallengeInfo | null = null;
  let recordedCurrentSummary = false;

  let leaderboardOpen = false;
  let leaderboardMode: "standard" | "daily" = "standard";
  let leaderboardLoading = false;
  let leaderboardError: string | null = null;
  let leaderboardEntries: LeaderboardEntry[] = [];
  let leaderboardDate: string | null = null;
  let submitState: SubmitScoreState = { status: "idle", message: "" };

  let codexOpen = false;
  let codexTab: CodexTab = "mechanics";
  let codexElementFilter: CodexElementFilter = "all";
  let codexRelicFilter: CodexRelicFilter = "all";
  let codexShowUpgraded = false;
  let settingsOpen = false;
  let deckView: DeckViewKind | null = null;
  let tutorialBonusGranted = false;
  let tutorialCompletionHandled = false;
  let hoveredCardSlot: number | null = null;

  const isAnyModalOpen = (): boolean =>
    paused ||
    leaderboardOpen ||
    codexOpen ||
    settingsOpen ||
    deckView !== null ||
    Boolean(run?.mode === "tutorial" && run.tutorial?.completed);

  const applyAllSettings = (): void => {
    audio.setVolumes(
      save.settings.masterVolume,
      save.settings.musicVolume,
      save.settings.sfxVolume,
    );
    if (backend !== "error") {
      renderer.setVisualOptions({
        screenShake: save.settings.screenShake,
        reduceFlashes: save.settings.reduceFlashes,
        highContrastTelegraphs: save.settings.highContrastTelegraphs,
      });
    }
  };
  applyAllSettings();

  const unlockAudioOnce = (): void => {
    audio.unlock();
    applyAllSettings();
  };
  window.addEventListener("pointerdown", unlockAudioOnce, { once: true });
  window.addEventListener("keydown", unlockAudioOnce, { once: true });

  const input = new InputController({
    isCombatActive: () => screen === "combat" && run?.arena != null,
    isPaused: () => isAnyModalOpen(),
    onPauseToggle: () => {
      if (codexOpen) {
        codexOpen = false;
        syncUi(true);
        return;
      }
      if (settingsOpen) {
        settingsOpen = false;
        syncUi(true);
        return;
      }
      if (deckView !== null) {
        deckView = null;
        syncUi(true);
        return;
      }
      if (leaderboardOpen) {
        leaderboardOpen = false;
        syncUi(true);
        return;
      }
      if (screen !== "title" && screen !== "sanctum" && screen !== "summary") {
        paused = !paused;
        input.clearAll();
        audio.playUiClick();
        syncUi(true);
      }
    },
    onCodexToggle: () => {
      audio.unlock();
      audio.playUiClick();
      codexOpen = !codexOpen;
      if (codexOpen) {
        settingsOpen = false;
        deckView = null;
        input.clearAll();
      }
      syncUi(true);
    },
    onDeckToggle: () => {
      if (!run) return;
      audio.unlock();
      audio.playUiClick();
      deckView = deckView === null ? "deck" : null;
      if (deckView !== null) {
        codexOpen = false;
        settingsOpen = false;
        input.clearAll();
      }
      syncUi(true);
    },
    onMuteToggle: () => {
      audio.unlock();
      audio.toggleMute();
      syncUi(true);
    },
    onFirstInput: () => {
      if (!onboardingDismissed) {
        onboardingDismissed = true;
        syncUi(true);
      }
    },
    onSelectSlotChange: () => {
      syncUi(true);
    },
    screenToWorld: (clientX, clientY) => {
      if (backend === "error") return { x: 550, y: 340 };
      return renderer.screenToWorld(clientX, clientY);
    },
  });

  if (backend !== "error") {
    input.attach(renderer.getCanvas());
  }

  const getSnapshot = (): UiSnapshot => ({
    screen,
    paused,
    muted: audio.isMuted(),
    backend,
    save,
    run,
    daily,
    controlsOpen,
    forgeTab,
    exportedSaveCode,
    selectedSlot: input.getSelectedSlot(),
    onboardingDismissed,
    leaderboardOpen,
    leaderboardMode,
    leaderboardLoading,
    leaderboardError,
    leaderboardEntries,
    leaderboardDate,
    submitState,
    codexOpen,
    codexTab,
    codexElementFilter,
    codexRelicFilter,
    codexShowUpgraded,
    settingsOpen,
    deckView,
    tutorialBonusGranted,
  });

  const handleSummaryArrival = (): void => {
    if (!run || !run.summary || recordedCurrentSummary || run.mode === "tutorial") return;
    recordedCurrentSummary = true;
    recordRunResult(save, run.summary);
    persistSave(save, storage);
    submitState = { status: "idle", message: "" };
  };

  const handleTutorialComplete = (): void => {
    if (!run?.tutorial?.completed || tutorialCompletionHandled) return;
    tutorialCompletionHandled = true;
    tutorialBonusGranted = completeTutorial(save);
    persistSave(save, storage);
    audio.playRewardSelect();
    if (tutorialBonusGranted) {
      ui.showToast("Tutorial Complete! +50 Chronodust awarded!", "amber", 4000);
    }
  };

  const loadLeaderboardData = async (mode: "standard" | "daily"): Promise<void> => {
    leaderboardMode = mode;
    leaderboardLoading = true;
    leaderboardError = null;
    syncUi(true);

    const res = await fetchLeaderboard(mode, mode === "daily" ? daily?.date : undefined);
    leaderboardLoading = false;
    if (res.ok) {
      leaderboardDate = res.date;
      leaderboardEntries = res.entries;
      leaderboardError = null;
    } else {
      leaderboardDate = null;
      leaderboardEntries = [];
      leaderboardError = res.error;
    }
    syncUi(true);
  };

  const closeAllModals = (): void => {
    paused = false;
    leaderboardOpen = false;
    codexOpen = false;
    settingsOpen = false;
    deckView = null;
    hoveredCardSlot = null;
  };

  const clearTransientVfx = (): void => {
    if (backend !== "error") {
      renderer.clearVfx();
    }
  };

  const startNewRun = (mode: "standard" | "daily"): void => {
    audio.unlock();
    audio.playUiClick();
    lastRunMode = mode;
    closeAllModals();
    clearTransientVfx();
    recordedCurrentSummary = false;
    tutorialCompletionHandled = false;
    tutorialBonusGranted = false;
    onboardingDismissed = false;
    forgeTab = "upgrade";
    submitState = { status: "idle", message: "" };
    input.clearAll();
    input.setSelectedSlot(null);

    const seedOrDate =
      mode === "daily"
        ? { mode: "daily" as const, dailyDate: daily?.date }
        : { mode: "standard" as const, seed: Date.now() };

    run = createRun({
      ...seedOrDate,
      aspect: save.selectedAspect,
      ascension: save.selectedAscension,
      save,
      startTimeMs: Date.now(),
    });
    screen = run.screen;
    syncUi(true);
  };

  const startTutorial = (): void => {
    audio.unlock();
    audio.playUiClick();
    closeAllModals();
    clearTransientVfx();
    recordedCurrentSummary = false;
    tutorialCompletionHandled = false;
    tutorialBonusGranted = false;
    onboardingDismissed = true;
    input.clearAll();
    input.setSelectedSlot(null);
    run = createTutorialRun(save);
    screen = run.screen;
    syncUi(true);
  };

  const ui = new UiManager(uiRoot, toastRegion, {
    onPlayStandard: () => startNewRun("standard"),
    onPlayDaily: () => startNewRun("daily"),
    onPlayTutorial: () => startTutorial(),
    onSkipTutorialStage: () => {
      if (!run || run.mode !== "tutorial") return;
      audio.unlock();
      audio.playUiClick();
      clearTransientVfx();
      advanceTutorialStage(run);
      handleTutorialComplete();
      syncUi(true);
    },
    onOpenSanctum: () => {
      audio.unlock();
      audio.playUiClick();
      closeAllModals();
      clearTransientVfx();
      screen = "sanctum";
      syncUi(true);
    },
    onBackToTitle: () => {
      audio.unlock();
      audio.playUiClick();
      closeAllModals();
      clearTransientVfx();
      input.clearAll();
      input.setSelectedSlot(null);
      run = null;
      screen = "title";
      audio.setTimeScale(1);
      syncUi(true);
    },
    onToggleControls: () => {
      audio.unlock();
      audio.playUiClick();
      controlsOpen = !controlsOpen;
      syncUi(true);
    },
    onOpenCodex: () => {
      audio.unlock();
      audio.playUiClick();
      codexOpen = true;
      settingsOpen = false;
      deckView = null;
      input.clearAll();
      syncUi(true);
    },
    onCloseCodex: () => {
      audio.playUiClick();
      codexOpen = false;
      syncUi(true);
    },
    onCodexTab: (tab) => {
      audio.playUiClick();
      codexTab = tab;
      syncUi(true);
    },
    onCodexFilter: (filter) => {
      audio.playUiClick();
      codexElementFilter = filter;
      syncUi(true);
    },
    onCodexRelicFilter: (filter) => {
      audio.playUiClick();
      codexRelicFilter = filter;
      syncUi(true);
    },
    onCodexToggleUpgraded: () => {
      audio.playUiClick();
      codexShowUpgraded = !codexShowUpgraded;
      syncUi(true);
    },
    onOpenSettings: () => {
      audio.unlock();
      audio.playUiClick();
      settingsOpen = true;
      codexOpen = false;
      deckView = null;
      input.clearAll();
      syncUi(true);
    },
    onCloseSettings: () => {
      audio.playUiClick();
      settingsOpen = false;
      syncUi(true);
    },
    onUpdateSettings: (patch: Partial<GameSettings>) => {
      updateSettings(save, patch);
      persistSave(save, storage);
      applyAllSettings();
      syncUi(true);
    },
    onOpenDeck: (kind) => {
      if (!run) return;
      audio.unlock();
      audio.playUiClick();
      deckView = kind;
      codexOpen = false;
      settingsOpen = false;
      input.clearAll();
      syncUi(true);
    },
    onCloseDeck: () => {
      audio.playUiClick();
      deckView = null;
      syncUi(true);
    },
    onOpenLeaderboard: (mode) => {
      audio.unlock();
      audio.playUiClick();
      leaderboardOpen = true;
      void loadLeaderboardData(mode ?? leaderboardMode);
    },
    onCloseLeaderboard: () => {
      audio.playUiClick();
      leaderboardOpen = false;
      syncUi(true);
    },
    onRefreshLeaderboard: () => {
      audio.playUiClick();
      void loadLeaderboardData(leaderboardMode);
    },
    onToggleMute: () => {
      audio.unlock();
      audio.toggleMute();
      syncUi(true);
    },
    onTogglePause: () => {
      audio.unlock();
      audio.playUiClick();
      if (screen !== "title" && screen !== "sanctum" && screen !== "summary") {
        paused = !paused;
        input.clearAll();
        syncUi(true);
      }
    },
    onAbandonRun: () => {
      audio.playUiClick();
      closeAllModals();
      clearTransientVfx();
      input.clearAll();
      input.setSelectedSlot(null);
      run = null;
      screen = "title";
      audio.setTimeScale(1);
      ui.showToast("Run abandoned.", "amber");
      syncUi(true);
    },
    onCastCardSlot: (slot) => {
      audio.unlock();
      input.queueCastSlot(slot);
    },
    onCycleHand: () => {
      audio.unlock();
      input.queueCycleHand();
    },
    onCardHover: (slot) => {
      hoveredCardSlot = slot;
    },
    onSelectMapNode: (nodeId) => {
      if (!run) return;
      audio.unlock();
      if (selectMapNode(run, nodeId)) {
        audio.playUiClick();
        input.clearAll();
        input.setSelectedSlot(null);
        screen = run.screen;
        syncUi(true);
      }
    },
    onReorderRelic: (from, to) => {
      if (!run) return;
      if (reorderRelic(run, from, to)) {
        audio.playUiClick();
        syncUi(true);
      }
    },
    onClaimRelic: (relicUid) => {
      if (!run) return;
      if (claimRelicReward(run, relicUid)) {
        audio.playRewardSelect();
        ui.showToast("Relic equipped to Prism Rack!", "amber");
        syncUi(true);
      }
    },
    onClaimCard: (cardUid) => {
      if (!run) return;
      if (claimCard(run, cardUid)) {
        audio.playRewardSelect();
        ui.showToast("Card added to your deck.", "success");
        syncUi(true);
      }
    },
    onSkipReward: () => {
      if (!run) return;
      audio.playUiClick();
      skipReward(run);
      screen = run.screen;
      handleSummaryArrival();
      syncUi(true);
    },
    onProceedToMap: () => {
      if (!run) return;
      audio.playUiClick();
      proceedToMap(run);
      screen = run.screen;
      handleSummaryArrival();
      syncUi(true);
    },
    onForgeTab: (tab) => {
      audio.playUiClick();
      forgeTab = tab;
      syncUi(true);
    },
    onForgeUpgrade: (cardUid) => {
      if (!run) return;
      if (forgeUpgradeCard(run, cardUid)) {
        audio.playRewardSelect();
        ui.showToast("Card upgraded!", "amber");
        syncUi(true);
      }
    },
    onForgePurge: (cardUid) => {
      if (!run) return;
      if (forgePurgeCard(run, cardUid)) {
        audio.playUiClick();
        ui.showToast("Card purged from deck.");
        syncUi(true);
      }
    },
    onForgeReroll: (relicUid) => {
      if (!run) return;
      if (forgeRerollRelic(run, relicUid)) {
        audio.playRewardSelect();
        ui.showToast("Relic reforged!", "amber");
        syncUi(true);
      }
    },
    onClaimVaultRelic: (relicUid) => {
      if (!run) return;
      if (claimVaultRelic(run, relicUid)) {
        audio.playRewardSelect();
        screen = run.screen;
        ui.showToast("Vault Relic claimed!", "amber");
        syncUi(true);
      }
    },
    onChooseEvent: (choiceId) => {
      if (!run) return;
      if (chooseEventOption(run, choiceId)) {
        audio.playRewardSelect();
        screen = run.screen;
        if (run.lastEventResult) {
          ui.showToast(run.lastEventResult, "success");
        }
        syncUi(true);
      }
    },
    onSelectAspect: (aspect: AspectId) => {
      if (selectAspect(save, aspect)) {
        audio.playUiClick();
        persistSave(save, storage);
        syncUi(true);
      }
    },
    onUnlockAspect: (aspect: AspectId) => {
      if (unlockAspect(save, aspect)) {
        audio.playRewardSelect();
        persistSave(save, storage);
        ui.showToast(`Unlocked ${aspect}!`, "amber");
        syncUi(true);
      } else {
        ui.showToast("Not enough Chronodust.", "danger");
      }
    },
    onSelectLoadout: (aspect: AspectId, loadout: AspectLoadoutId) => {
      if (selectAspectLoadout(save, aspect, loadout)) {
        const def = getAspectLoadoutDef(aspect, loadout);
        audio.playUiClick();
        persistSave(save, storage);
        ui.showToast(`Equipped ${def.name} loadout.`, "success");
        syncUi(true);
      }
    },
    onUnlockLoadout: (aspect: AspectId, loadout: AspectLoadoutId) => {
      if (unlockAspectLoadout(save, aspect, loadout)) {
        const def = getAspectLoadoutDef(aspect, loadout);
        audio.playRewardSelect();
        persistSave(save, storage);
        ui.showToast(`Unlocked ${def.name}!`, "amber");
        syncUi(true);
      } else {
        ui.showToast("Not enough Chronodust.", "danger");
      }
    },
    onChangeAscension: (delta) => {
      if (selectAscension(save, save.selectedAscension + delta)) {
        audio.playUiClick();
        persistSave(save, storage);
        syncUi(true);
      }
    },
    onBuyUpgrade: (id: SanctumUpgradeId) => {
      if (purchaseUpgrade(save, id)) {
        audio.playRewardSelect();
        persistSave(save, storage);
        syncUi(true);
      } else {
        ui.showToast("Not enough Chronodust.", "danger");
      }
    },
    onSetCallsign: (rawCallsign) => {
      const cleaned = rawCallsign
        .replace(/[^a-zA-Z0-9 _-]/g, "")
        .trim()
        .slice(0, 18);
      if (cleaned.length < 2) {
        ui.showToast("Callsign must be 2–18 characters.", "danger");
        return;
      }
      save.callsign = cleaned;
      persistSave(save, storage);
      audio.playUiClick();
      ui.showToast(`Callsign set to ${cleaned}.`, "success");
      syncUi(true);
    },
    onExportSave: () => {
      exportedSaveCode = exportSaveCode(save);
      audio.playUiClick();
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(exportedSaveCode).catch(() => {});
      }
      ui.showToast("Save code exported (copied if permitted).", "success");
      syncUi(true);
    },
    onImportSave: (code) => {
      try {
        const imported = importSaveCode(code);
        save = imported;
        ensureValidProfileId(save);
        persistSave(save, storage);
        exportedSaveCode = "";
        audio.playRewardSelect();
        ui.showToast("Save imported successfully!", "success");
        syncUi(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Invalid save code";
        ui.showToast(msg, "danger");
      }
    },
    onCloudPush: () => {
      audio.playUiClick();
      ensureValidProfileId(save);
      void pushCloudSave(save.profileId, save).then((res) => {
        if (res.ok) {
          ui.showToast("Cloud save synced!", "success");
        } else {
          ui.showToast(`Cloud save failed: ${res.error}`, "danger");
        }
      });
    },
    onCloudPull: () => {
      audio.playUiClick();
      ensureValidProfileId(save);
      void fetchCloudSave(save.profileId).then((res) => {
        if (!res.ok) {
          ui.showToast(res.error, res.notFound ? "amber" : "danger");
          return;
        }
        try {
          const migrated = migrateSave(res.payload);
          if (!validateSave(migrated)) {
            ui.showToast("Cloud save failed validation.", "danger");
            return;
          }
          save = migrated;
          persistSave(save, storage);
          ui.showToast("Cloud save loaded!", "success");
          syncUi(true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to migrate cloud save";
          ui.showToast(msg, "danger");
        }
      });
    },
    onSubmitScore: (rawCallsign) => {
      if (!run?.summary) return;
      const cleaned = rawCallsign
        .replace(/[^a-zA-Z0-9 _-]/g, "")
        .trim()
        .slice(0, 18);
      if (cleaned.length < 2) {
        submitState = { status: "error", message: "Callsign must be 2–18 characters." };
        syncUi(true);
        return;
      }
      save.callsign = cleaned;
      persistSave(save, storage);
      submitState = { status: "submitting", message: "" };
      syncUi(true);

      const payload = buildSubmitPayload(
        run.summary,
        cleaned,
        run.deck.map((c) => c.defId),
        run.relics.map((r) => r.defId),
        run.mode === "daily" ? daily?.seedCode : null,
      );

      void submitRun(payload).then((res) => {
        if (res.ok) {
          submitState = {
            status: "done",
            rank: res.rank,
            message: `Submitted! Ranked #${res.rank} on the ${payload.mode} leaderboard.`,
          };
          audio.playRewardSelect();
        } else {
          submitState = { status: "error", message: res.error };
        }
        syncUi(true);
      });
    },
    onPlayAgain: () => startNewRun(lastRunMode),
  });

  function claimCard(currentRun: RunState, cardUid: string): boolean {
    return chooseCardReward(currentRun, cardUid);
  }

  function syncUi(forceHud = false): void {
    ui.sync(getSnapshot(), forceHud);
  }

  // Strictly read-only debug handle (getters only — zero mutators)
  const debugHandle: DebugHandle = Object.freeze({
    get screen() {
      return screen;
    },
    get mode() {
      return run?.mode ?? null;
    },
    get seed() {
      return run ? (run.mode === "daily" && daily ? daily.seedCode : String(run.seed)) : null;
    },
    get dailyDate() {
      return run?.dailyDate ?? daily?.date ?? null;
    },
    get backend() {
      return backend === "error" ? "error" : renderer.getBackend();
    },
    get act() {
      return run?.act ?? 0;
    },
    get floor() {
      return run?.floor ?? 0;
    },
    get score() {
      return run?.score ?? 0;
    },
    get hp() {
      return run?.arena ? run.arena.player.hp : (run?.hp ?? 0);
    },
    get maxHp() {
      return run?.arena ? run.arena.player.maxHp : (run?.maxHp ?? 0);
    },
    get aegis() {
      return run?.arena ? run.arena.player.aegis : 0;
    },
    get flux() {
      return run?.arena ? run.arena.player.flux : 0;
    },
    get maxFlux() {
      return run?.arena ? run.arena.player.maxFlux : (run?.maxFlux ?? 0);
    },
    get timeScale() {
      return run?.arena ? run.arena.timeScale : 1;
    },
    get comboCount() {
      return run?.arena ? run.arena.player.comboCount : 0;
    },
    get reactionsTriggered() {
      return run?.reactionsTriggered ?? 0;
    },
    get tutorialStage() {
      return run?.mode === "tutorial" && run.tutorial ? run.tutorial.stageIndex : -1;
    },
    get tutorialStageId() {
      return run?.mode === "tutorial" && run.tutorial ? run.tutorial.stageId : null;
    },
    get tutorialCompleted() {
      return save.tutorialCompleted;
    },
    get codexOpen() {
      return codexOpen;
    },
    get settingsOpen() {
      return settingsOpen;
    },
    get deckOpen() {
      return deckView !== null;
    },
    get playerPos() {
      return run?.arena ? { x: run.arena.player.x, y: run.arena.player.y } : null;
    },
    get enemyCount() {
      return run?.arena ? run.arena.enemies.length : 0;
    },
    get enemies() {
      return run?.arena
        ? run.arena.enemies.map((e) => ({
            id: e.id,
            archetypeId: e.archetypeId,
            hp: e.hp,
            maxHp: e.maxHp,
            x: e.x,
            y: e.y,
          }))
        : [];
    },
    get hand() {
      return run?.arena
        ? run.arena.hand.map((c) => ({
            uid: c.uid,
            defId: c.defId,
            upgraded: c.upgraded,
            cost: getCardStats(getCardDef(c.defId), c.upgraded).cost,
          }))
        : [];
    },
    get relics() {
      return run
        ? run.relics.map((r) => ({
            uid: r.uid,
            defId: r.defId,
            rarity: r.rarity,
          }))
        : [];
    },
    get selectableNodes() {
      return run ? getSelectableNodeIds(run.map, run.currentNodeId, run.visitedNodeIds) : [];
    },
    get wave() {
      return run?.arena?.wave ?? 0;
    },
    get maxWaves() {
      return run?.arena?.maxWaves ?? 0;
    },
    get cleared() {
      return run?.arena?.cleared ?? false;
    },
    get failed() {
      return run?.arena?.failed ?? false;
    },
    get muted() {
      return audio.isMuted();
    },
    get errors() {
      return runtimeErrors.slice();
    },
  });
  Object.defineProperty(window, "__CHRONOSHARD_DEBUG__", {
    value: debugHandle,
    writable: false,
    configurable: false,
    enumerable: true,
  });

  window.render_game_to_text = () =>
    JSON.stringify({
      screen,
      mode: run?.mode ?? null,
      act: run?.act ?? 0,
      floor: run?.floor ?? 0,
      hp: run?.arena ? Math.round(run.arena.player.hp) : (run?.hp ?? 0),
      aegis: run?.arena ? Math.round(run.arena.player.aegis) : 0,
      flux: run?.arena ? Math.round(run.arena.player.flux) : 0,
      enemies: run?.arena?.enemies.length ?? 0,
      combo: run?.arena?.player.comboCount ?? 0,
      reactions: run?.reactionsTriggered ?? 0,
      tutorialStage: run?.mode === "tutorial" && run.tutorial ? run.tutorial.stageIndex + 1 : 0,
      tutorialDone: save.tutorialCompleted,
      codexOpen,
      settingsOpen,
      deckOpen: deckView !== null,
      paused,
      errorCount: runtimeErrors.length,
    });

  // Initial render + async Daily Challenge load
  syncUi(true);
  void fetchDailyChallenge().then((info) => {
    daily = info;
    if (screen === "title") {
      syncUi(true);
    }
  });

  // Main fixed-timestep simulation loop
  let lastFrameTime = performance.now();
  let accumulator = 0;
  let ambientTime = 0;

  const getPreviewCard = (): PreviewCardSpec | null => {
    if (screen !== "combat" || !run?.arena) return null;
    const slot = hoveredCardSlot ?? input.getSelectedSlot();
    if (slot === null) return null;
    const card = run.arena.hand[slot];
    if (!card) return null;
    const def = getCardDef(card.defId);
    const stats = getCardStats(def, card.upgraded);
    return {
      targetType: def.targetType,
      range: stats.range,
      arcAngle: stats.arcAngle,
      spreadAngle: stats.spreadAngle,
      projectileCount: stats.projectileCount,
      element: def.element,
    };
  };

  const frame = (now: number): void => {
    const rawDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    const realDt = Math.max(0, Math.min(MAX_REAL_DT, rawDt));
    ambientTime += realDt;

    let screenChanged = false;
    if (screen === "combat" && run?.arena && !isAnyModalOpen()) {
      accumulator += realDt;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < 4) {
        const sampledInput = input.sample();
        const prevScreen = run.screen;
        stepRun(run, sampledInput, FIXED_DT);
        accumulator -= FIXED_DT;
        steps += 1;

        const arena = run.arena;
        if (arena) {
          if (arena.events.length > 0) {
            if (backend !== "error") {
              renderer.consumeEvents(arena.events);
            }
            audio.playEvents(arena.events);
            ui.consumeEvents(arena.events);
          }
          audio.setTimeScale(arena.timeScale);
        }

        if (run.mode === "tutorial" && run.tutorial?.completed) {
          handleTutorialComplete();
          screenChanged = true;
          input.clearAll();
          break;
        }

        if (run.screen !== prevScreen) {
          screen = run.screen;
          screenChanged = true;
          input.clearAll();
          input.setSelectedSlot(null);
          audio.setTimeScale(1);
          if (screen === "summary") {
            handleSummaryArrival();
          }
          break;
        }
      }
    } else {
      accumulator = 0;
    }

    // Update adaptive music context
    if (screen === "combat" && run?.arena) {
      const hasBoss = run.arena.enemies.some((e) => e.isBoss && e.hp > 0);
      audio.setMusicContext(
        run.mode === "tutorial" ? "tutorial" : hasBoss ? "boss" : "combat",
        run.arena.player.comboCount,
      );
    } else if (screen === "map" || screen === "forge" || screen === "vault" || screen === "event") {
      audio.setMusicContext("map", 0);
    } else {
      audio.setMusicContext("title", 0);
    }

    const aim = input.getAimWorld();
    if (backend !== "error") {
      renderer.renderArena(
        screen === "combat" && run?.arena ? run.arena : null,
        realDt,
        aim.x,
        aim.y,
        input.getSelectedSlot(),
        ambientTime,
        getPreviewCard(),
      );
    }

    syncUi(screenChanged);
    window.requestAnimationFrame(frame);
  };

  window.requestAnimationFrame(frame);

  window.addEventListener("beforeunload", () => {
    input.detach();
    ui.destroy();
    audio.destroy();
    if (backend !== "error") {
      renderer.destroy();
    }
  });
}

void bootstrap();
