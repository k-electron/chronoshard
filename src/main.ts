/// <reference types="vite/client" />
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
import {
  checkExistingPuterSession,
  readPuterActiveRun,
  readPuterCloudSave,
  signInWithPuter,
  signOutFromPuter,
  writePuterActiveRun,
  writePuterCloudSave,
} from "./net/puterSync.js";
import { PixiRenderer, type PreviewCardSpec } from "./render/index.js";
import {
  ACTION_META,
  type CloudSaveEnvelope,
  type CloudSyncDecision,
  SAFE_RESUME_SCREENS,
  type SyncMeta,
  advanceTutorialStage,
  appendRunHistory,
  buildCloudEnvelope,
  chooseCardReward,
  chooseEventOption,
  claimRelicReward,
  claimVaultRelic,
  clearActiveRun,
  completeTutorial,
  createDefaultSyncMeta,
  createRun,
  createRunHistoryEntry,
  createTutorialRun,
  decodeBuildShareCode,
  evaluateCloudSync,
  exportSaveCode,
  forgePurgeCard,
  forgeRerollRelic,
  forgeUpgradeCard,
  formatBuildSummaryText,
  formatKeyCodeLabel,
  getAspectLoadoutDef,
  getCardDef,
  getCardStats,
  getSelectableNodeIds,
  importSaveCode,
  loadActiveRun,
  loadSave,
  loadSyncMeta,
  mergeSavesSmart,
  migrateSave,
  persistActiveRun,
  persistSave,
  persistSyncMeta,
  proceedToMap,
  purchaseUpgrade,
  rebindAction,
  recordRunResult,
  reorderRelic,
  resolveKeyBindings,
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
  ActionId,
  AspectId,
  AspectLoadoutId,
  GameSettings,
  RunHistoryEntry,
  RunState,
  SanctumSave,
  SanctumUpgradeId,
  ScreenId,
} from "./sim/types.js";
import type { CodexElementFilter, CodexRelicFilter, CodexTab } from "./ui/codex.js";
import { InputController, type InputDevice } from "./ui/input.js";
import type {
  CloudConflictState,
  CloudUiStatus,
  DeckViewKind,
  ForgeTab,
  ResumableRunInfo,
} from "./ui/overlays.js";
import { type SubmitScoreState, UiManager, type UiSnapshot } from "./ui/renderer.js";
import { TouchControlsOverlay } from "./ui/touchControls.js";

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
  readonly conflictOpen: boolean;
  readonly hasResumableRun: boolean;
  readonly cloudState: CloudUiStatus["state"];
  readonly cloudUsername: string | null;
  readonly inputDevice: InputDevice;
  readonly dashBinding: string;
  readonly showPerfHud: boolean;
  readonly postFxActive: boolean;
  readonly touchControlsVisible: boolean;
  readonly historyOpen: boolean;
  readonly historyCount: number;
  readonly audioAct: number;
  readonly audioBossPhase: number;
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
  let syncMeta: SyncMeta = loadSyncMeta(storage);
  let resumableRun: RunState | null = loadActiveRun(storage);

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

  let cloudStatus: CloudUiStatus = {
    state: syncMeta.provider === "puter" && syncMeta.autoSyncOptIn ? "loading" : "guest",
    username: syncMeta.provider === "puter" ? syncMeta.username : null,
    lastSyncedAt: syncMeta.lastSyncedAt,
    revision: syncMeta.baseRevision,
    message: null,
  };
  let pendingConflict: {
    decision: Extract<CloudSyncDecision, { action: "conflict" }>;
    ui: CloudConflictState;
  } | null = null;
  let cloudConflictOpen = false;
  let rebindingAction: ActionId | null = null;
  let rebindMessage: string | null = null;
  let inputDevice: InputDevice = "keyboard";
  let perfText = "";
  let lastPerfUpdateMs = 0;
  let autosaveTimer: number | null = null;
  let cloudSyncInFlight = false;

  let historyOpen = false;
  let selectedHistoryId: string | null = null;
  let historySeedError: string | null = null;
  let lastCompletedHistoryEntry: RunHistoryEntry | null = null;

  type InstallPromptEvent = Event & {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  };
  let deferredInstallPrompt: InstallPromptEvent | null = null;
  let pwaInstallAvailable = false;

  const isAnyModalOpen = (): boolean =>
    paused ||
    leaderboardOpen ||
    historyOpen ||
    codexOpen ||
    settingsOpen ||
    cloudConflictOpen ||
    deckView !== null ||
    Boolean(run?.mode === "tutorial" && run.tutorial?.completed);

  const generateSaveId = (): string =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `sv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  const getDeviceLabel = (): string => {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    if (/Mobile|Android|iPhone|iPad/i.test(ua)) return "Mobile Browser";
    return "Desktop Browser";
  };

  const getResumableRunInfo = (): ResumableRunInfo | null => {
    if (!resumableRun) return null;
    if (resumableRun.mode === "tutorial") return null;
    return {
      act: resumableRun.act,
      floor: resumableRun.floor,
      aspect: resumableRun.aspect,
      hp: resumableRun.hp,
      maxHp: resumableRun.maxHp,
      mode: resumableRun.mode,
    };
  };

  let touchControls: TouchControlsOverlay | null = null;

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
        postProcessing: save.settings.postProcessing !== false,
      });
    }
    touchControls?.setMode(save.settings.touchControls ?? "auto");
  };
  applyAllSettings();

  const onVisibilityChange = (): void => {
    audio.handleVisibilityChange(document.hidden);
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const onBeforeInstallPrompt = (ev: Event): void => {
    ev.preventDefault();
    deferredInstallPrompt = ev as InstallPromptEvent;
    pwaInstallAvailable = true;
    syncUi(true);
  };
  const onAppInstalled = (): void => {
    deferredInstallPrompt = null;
    pwaInstallAvailable = false;
    syncUi(true);
  };

  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  const unlockAudioOnce = (): void => {
    audio.unlock();
    applyAllSettings();
  };
  window.addEventListener("pointerdown", unlockAudioOnce, { once: true });
  window.addEventListener("keydown", unlockAudioOnce, { once: true });

  const input = new InputController({
    isCombatActive: () => screen === "combat" && run?.arena != null,
    isPaused: () => isAnyModalOpen(),
    getPlayerWorldPos: () => (run?.arena ? { x: run.arena.player.x, y: run.arena.player.y } : null),
    onInputDeviceChange: (device) => {
      inputDevice = device;
      syncUi(true);
    },
    onPauseToggle: () => {
      if (cloudConflictOpen) {
        cloudConflictOpen = false;
        syncUi(true);
        return;
      }
      if (codexOpen) {
        codexOpen = false;
        syncUi(true);
        return;
      }
      if (settingsOpen) {
        if (input.isCapturingRebind()) {
          input.cancelRebindCapture();
        }
        rebindingAction = null;
        rebindMessage = null;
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
      if (historyOpen) {
        historyOpen = false;
        historySeedError = null;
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
        if (input.isCapturingRebind()) input.cancelRebindCapture();
        rebindingAction = null;
        settingsOpen = false;
        deckView = null;
        historyOpen = false;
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
        if (input.isCapturingRebind()) input.cancelRebindCapture();
        rebindingAction = null;
        codexOpen = false;
        settingsOpen = false;
        historyOpen = false;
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
  input.setBindings(save.settings.keyBindings);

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
    resumableRun: getResumableRunInfo(),
    cloudStatus,
    cloudConflict: cloudConflictOpen && pendingConflict ? pendingConflict.ui : null,
    rebindingAction,
    rebindMessage,
    inputDevice,
    perfText,
    historyOpen,
    selectedHistoryId,
    historySeedError,
    pwaInstallAvailable,
  });

  const isPuterSyncEnabled = (): boolean =>
    syncMeta.provider === "puter" && syncMeta.autoSyncOptIn && cloudStatus.username !== null;

  const saveActiveRunBoundary = (currentRun: RunState | null): void => {
    if (!currentRun || currentRun.mode === "tutorial") return;
    if (!SAFE_RESUME_SCREENS.includes(currentRun.screen)) return;
    if (currentRun.hp <= 0 || currentRun.summary !== null) return;
    if (persistActiveRun(currentRun, storage)) {
      resumableRun = { ...currentRun, arena: null };
      if (isPuterSyncEnabled()) {
        void writePuterActiveRun(resumableRun);
      }
    }
  };

  const clearActiveRunBoundary = (): void => {
    clearActiveRun(storage);
    resumableRun = null;
    if (isPuterSyncEnabled()) {
      void writePuterActiveRun(null);
    }
  };

  const commitCloudUpload = async (
    targetSave: SanctumSave,
    baseRevision: number,
  ): Promise<{ ok: true; envelope: CloudSaveEnvelope } | { ok: false; error: string }> => {
    const nextRev = Math.max(1, Math.floor(baseRevision) + 1);
    const envelope = buildCloudEnvelope(
      targetSave,
      nextRev,
      generateSaveId(),
      new Date().toISOString(),
      getDeviceLabel(),
    );
    const res = await writePuterCloudSave(envelope);
    if (!res.ok) {
      cloudStatus = {
        ...cloudStatus,
        state: "error",
        message: res.error,
      };
      syncUi(true);
      return res;
    }
    syncMeta = {
      provider: "puter",
      username: cloudStatus.username ?? syncMeta.username,
      baseRevision: envelope.revision,
      lastSaveId: envelope.saveId,
      lastSyncedAt: envelope.updatedAt,
      autoSyncOptIn: true,
    };
    persistSyncMeta(syncMeta, storage);
    cloudStatus = {
      state: "synced",
      username: syncMeta.username,
      lastSyncedAt: envelope.updatedAt,
      revision: envelope.revision,
      message: null,
    };
    return { ok: true, envelope };
  };

  const applyDownloadedCloud = (envelope: CloudSaveEnvelope): void => {
    save = envelope.save;
    ensureValidProfileId(save);
    persistSave(save, storage);
    input.setBindings(save.settings.keyBindings);
    applyAllSettings();
    syncMeta = {
      provider: "puter",
      username: cloudStatus.username ?? syncMeta.username,
      baseRevision: envelope.revision,
      lastSaveId: envelope.saveId,
      lastSyncedAt: envelope.updatedAt,
      autoSyncOptIn: true,
    };
    persistSyncMeta(syncMeta, storage);
    cloudStatus = {
      state: "synced",
      username: syncMeta.username,
      lastSyncedAt: envelope.updatedAt,
      revision: envelope.revision,
      message: null,
    };
  };

  const reconcilePuterCloudSave = async (interactive: boolean): Promise<void> => {
    if (cloudSyncInFlight) return;
    cloudSyncInFlight = true;
    cloudStatus = { ...cloudStatus, state: "syncing", message: null };
    syncUi(true);

    try {
      const readRes = await readPuterCloudSave();
      if (!readRes.ok) {
        cloudStatus = {
          ...cloudStatus,
          state: "error",
          message: readRes.error,
        };
        if (interactive) {
          ui.showToast(`Puter sync error: ${readRes.error}`, "danger");
        }
        syncUi(true);
        return;
      }

      const decision = evaluateCloudSync(save, syncMeta, readRes.envelope);
      if (decision.action === "upload_local") {
        const upRes = await commitCloudUpload(
          save,
          readRes.envelope?.revision ?? syncMeta.baseRevision,
        );
        if (upRes.ok) {
          if (interactive) ui.showToast("Local save synced to Puter Cloud!", "success");
          if (resumableRun) void writePuterActiveRun(resumableRun);
        } else if (interactive) {
          ui.showToast(`Cloud upload failed: ${upRes.error}`, "danger");
        }
        syncUi(true);
        return;
      }

      if (decision.action === "download_cloud") {
        pendingConflict = null;
        cloudConflictOpen = false;
        applyDownloadedCloud(decision.remote);
        if (!resumableRun) {
          const remoteRun = await readPuterActiveRun();
          if (remoteRun && persistActiveRun(remoteRun, storage)) {
            resumableRun = remoteRun;
          }
        }
        if (interactive) ui.showToast("Puter Cloud save loaded!", "success");
        syncUi(true);
        return;
      }

      if (decision.action === "up_to_date") {
        pendingConflict = null;
        cloudConflictOpen = false;
        syncMeta = {
          provider: "puter",
          username: cloudStatus.username ?? syncMeta.username,
          baseRevision: decision.remote.revision,
          lastSaveId: decision.remote.saveId,
          lastSyncedAt: decision.remote.updatedAt,
          autoSyncOptIn: true,
        };
        persistSyncMeta(syncMeta, storage);
        cloudStatus = {
          state: "synced",
          username: syncMeta.username,
          lastSyncedAt: decision.remote.updatedAt,
          revision: decision.remote.revision,
          message: null,
        };
        if (!resumableRun) {
          const remoteRun = await readPuterActiveRun();
          if (remoteRun && persistActiveRun(remoteRun, storage)) {
            resumableRun = remoteRun;
          }
        }
        if (interactive) ui.showToast("Cloud save is already up to date.", "success");
        syncUi(true);
        return;
      }

      // Conflict detected — never silently overwrite either side!
      pendingConflict = {
        decision,
        ui: {
          localSummary: decision.localSummary,
          remoteSummary: decision.remoteSummary,
          reason: decision.reason,
          deviceLabel: decision.remote.deviceLabel,
        },
      };
      cloudConflictOpen = true;
      cloudStatus = {
        ...cloudStatus,
        state: "conflict",
        message: "Resolve conflict to resume sync",
      };
      audio.playUiClick();
      syncUi(true);
    } finally {
      cloudSyncInFlight = false;
    }
  };

  const schedulePuterAutosave = (): void => {
    if (!isPuterSyncEnabled() || pendingConflict) return;
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
    }
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = null;
      if (isPuterSyncEnabled() && !pendingConflict) {
        void reconcilePuterCloudSave(false);
      }
    }, 1200);
  };

  const handleSummaryArrival = (): void => {
    if (!run || !run.summary || recordedCurrentSummary || run.mode === "tutorial") return;
    recordedCurrentSummary = true;
    recordRunResult(save, run.summary);
    lastCompletedHistoryEntry = createRunHistoryEntry(
      run,
      run.summary,
      generateSaveId(),
      new Date().toISOString(),
    );
    appendRunHistory(save, lastCompletedHistoryEntry);
    selectedHistoryId = lastCompletedHistoryEntry.id;
    persistSave(save, storage);
    clearActiveRunBoundary();
    schedulePuterAutosave();
    submitState = { status: "idle", message: "" };
  };

  const handleTutorialComplete = (): void => {
    if (!run?.tutorial?.completed || tutorialCompletionHandled) return;
    tutorialCompletionHandled = true;
    tutorialBonusGranted = completeTutorial(save);
    persistSave(save, storage);
    schedulePuterAutosave();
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
    if (input.isCapturingRebind()) {
      input.cancelRebindCapture();
    }
    rebindingAction = null;
    rebindMessage = null;
    paused = false;
    leaderboardOpen = false;
    historyOpen = false;
    historySeedError = null;
    codexOpen = false;
    settingsOpen = false;
    cloudConflictOpen = false;
    deckView = null;
    hoveredCardSlot = null;
  };

  const clearTransientVfx = (): void => {
    if (backend !== "error") {
      renderer.clearVfx();
    }
  };

  const startSeededBuildRun = (spec: {
    seed: number;
    aspect?: AspectId;
    loadout?: AspectLoadoutId;
    ascension?: number;
  }): void => {
    audio.unlock();
    audio.playUiClick();
    lastRunMode = "standard";
    closeAllModals();
    clearTransientVfx();
    recordedCurrentSummary = false;
    tutorialCompletionHandled = false;
    tutorialBonusGranted = false;
    onboardingDismissed = false;
    forgeTab = "upgrade";
    submitState = { status: "idle", message: "" };
    lastCompletedHistoryEntry = null;
    input.clearAll();
    input.setSelectedSlot(null);

    run = createRun({
      mode: "standard",
      seed: spec.seed >>> 0,
      aspect: spec.aspect ?? save.selectedAspect,
      loadout: spec.loadout,
      ascension: spec.ascension ?? save.selectedAscension,
      save,
      startTimeMs: Date.now(),
    });
    screen = run.screen;
    saveActiveRunBoundary(run);
    ui.showToast(`Seeded run started (${spec.seed.toString(16).toUpperCase()}).`, "success");
    syncUi(true);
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
    saveActiveRunBoundary(run);
    syncUi(true);
  };

  const resumeSavedRun = (): void => {
    const savedRun = loadActiveRun(storage) ?? resumableRun;
    if (!savedRun || savedRun.mode === "tutorial") {
      ui.showToast("No resumable run found.", "amber");
      resumableRun = null;
      syncUi(true);
      return;
    }
    audio.unlock();
    audio.playUiClick();
    closeAllModals();
    clearTransientVfx();
    recordedCurrentSummary = false;
    tutorialCompletionHandled = false;
    tutorialBonusGranted = false;
    onboardingDismissed = false;
    forgeTab = "upgrade";
    submitState = { status: "idle", message: "" };
    lastRunMode = savedRun.mode;
    input.clearAll();
    input.setSelectedSlot(null);
    run = { ...savedRun, arena: null };
    screen = run.screen;
    ui.showToast(
      `Resumed Act ${run.act}${run.floor > 0 ? `-${run.floor}` : " · Start"}.`,
      "success",
    );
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
    onContinueRun: () => resumeSavedRun(),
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
      saveActiveRunBoundary(run);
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
      if (input.isCapturingRebind()) input.cancelRebindCapture();
      rebindingAction = null;
      rebindMessage = null;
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
      rebindMessage = null;
      input.clearAll();
      syncUi(true);
    },
    onCloseSettings: () => {
      audio.playUiClick();
      if (input.isCapturingRebind()) {
        input.cancelRebindCapture();
      }
      rebindingAction = null;
      rebindMessage = null;
      settingsOpen = false;
      syncUi(true);
    },
    onUpdateSettings: (patch: Partial<GameSettings>) => {
      updateSettings(save, patch);
      persistSave(save, storage);
      applyAllSettings();
      if (patch.showPerfHud === false) {
        perfText = "";
      }
      schedulePuterAutosave();
      syncUi(true);
    },
    onStartRebind: (action: ActionId) => {
      audio.unlock();
      audio.playUiClick();
      input.startRebindCapture(
        (code) => {
          const res = rebindAction(input.getBindings(), action, code);
          if (!res.ok) {
            rebindingAction = null;
            rebindMessage = res.reason;
            syncUi(true);
            return;
          }
          updateSettings(save, { keyBindings: res.bindings });
          persistSave(save, storage);
          input.setBindings(save.settings.keyBindings);
          schedulePuterAutosave();
          rebindingAction = null;
          rebindMessage = res.swappedWith
            ? `Bound ${ACTION_META[action].label} to ${formatKeyCodeLabel(code)} (swapped with ${ACTION_META[res.swappedWith].label}).`
            : `Bound ${ACTION_META[action].label} to ${formatKeyCodeLabel(code)}.`;
          audio.playUiClick();
          syncUi(true);
        },
        () => {
          if (rebindingAction === action) {
            rebindingAction = null;
            rebindMessage = null;
            syncUi(true);
          }
        },
      );
      rebindingAction = action;
      rebindMessage = "Press any key (ESC to cancel)…";
      syncUi(true);
    },
    onResetBindings: () => {
      audio.playUiClick();
      if (input.isCapturingRebind()) {
        input.cancelRebindCapture();
      }
      updateSettings(save, { keyBindings: undefined });
      persistSave(save, storage);
      input.setBindings(undefined);
      schedulePuterAutosave();
      rebindingAction = null;
      rebindMessage = "Controls reset to defaults.";
      syncUi(true);
    },
    onOpenDeck: (kind) => {
      if (!run) return;
      audio.unlock();
      audio.playUiClick();
      if (input.isCapturingRebind()) input.cancelRebindCapture();
      rebindingAction = null;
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
    onOpenHistory: () => {
      audio.unlock();
      audio.playUiClick();
      if (input.isCapturingRebind()) input.cancelRebindCapture();
      rebindingAction = null;
      rebindMessage = null;
      codexOpen = false;
      settingsOpen = false;
      deckView = null;
      leaderboardOpen = false;
      historySeedError = null;
      const list = save.runHistory ?? [];
      if (!selectedHistoryId || !list.some((h) => h.id === selectedHistoryId)) {
        selectedHistoryId = list[0]?.id ?? null;
      }
      historyOpen = true;
      input.clearAll();
      syncUi(true);
    },
    onCloseHistory: () => {
      audio.playUiClick();
      historyOpen = false;
      historySeedError = null;
      syncUi(true);
    },
    onSelectHistory: (id) => {
      audio.playUiClick();
      selectedHistoryId = id;
      historySeedError = null;
      syncUi(true);
    },
    onCopyBuildCard: () => {
      const list = save.runHistory ?? [];
      const entry = list.find((h) => h.id === selectedHistoryId) ?? list[0] ?? null;
      if (!entry) return;
      const text = formatBuildSummaryText(entry);
      audio.playUiClick();
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).catch(() => {});
      }
      ui.showToast("Build card copied!", "success");
    },
    onCopySummaryBuild: () => {
      const entry =
        lastCompletedHistoryEntry ??
        (run?.summary
          ? createRunHistoryEntry(run, run.summary, "summary", new Date().toISOString())
          : null);
      if (!entry) return;
      const text = formatBuildSummaryText(entry);
      audio.playUiClick();
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).catch(() => {});
      }
      ui.showToast("Build card copied!", "success");
    },
    onLaunchSeededBuild: (raw) => {
      const decoded = decodeBuildShareCode(raw);
      if (!decoded.ok) {
        historySeedError = decoded.error;
        audio.playUiClick();
        syncUi(true);
        return;
      }
      historySeedError = null;
      startSeededBuildRun({
        seed: decoded.seed,
        aspect: decoded.aspect,
        loadout: decoded.loadout,
        ascension: decoded.ascension,
      });
    },
    onReplayHistorySeed: () => {
      const list = save.runHistory ?? [];
      const entry = list.find((h) => h.id === selectedHistoryId) ?? list[0] ?? null;
      if (!entry) return;
      startSeededBuildRun({
        seed: entry.seed,
        aspect: entry.aspect,
        loadout: entry.loadout,
        ascension: entry.ascension,
      });
    },
    onInstallPwa: () => {
      audio.unlock();
      audio.playUiClick();
      if (!deferredInstallPrompt) return;
      const promptEv = deferredInstallPrompt;
      deferredInstallPrompt = null;
      pwaInstallAvailable = false;
      void promptEv
        .prompt()
        .then(() => promptEv.userChoice)
        .then((choice) => {
          if (choice.outcome === "accepted") {
            ui.showToast("CHRONOSHARD installed!", "success");
          }
        })
        .catch(() => {})
        .finally(() => syncUi(true));
      syncUi(true);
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
      clearActiveRunBoundary();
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
        saveActiveRunBoundary(run);
        syncUi(true);
      }
    },
    onReorderRelic: (from, to) => {
      if (!run) return;
      if (reorderRelic(run, from, to)) {
        audio.playUiClick();
        saveActiveRunBoundary(run);
        syncUi(true);
      }
    },
    onClaimRelic: (relicUid) => {
      if (!run) return;
      if (claimRelicReward(run, relicUid)) {
        audio.playRewardSelect();
        saveActiveRunBoundary(run);
        ui.showToast("Relic equipped to Prism Rack!", "amber");
        syncUi(true);
      }
    },
    onClaimCard: (cardUid) => {
      if (!run) return;
      if (claimCard(run, cardUid)) {
        audio.playRewardSelect();
        saveActiveRunBoundary(run);
        ui.showToast("Card added to your deck.", "success");
        syncUi(true);
      }
    },
    onSkipReward: () => {
      if (!run) return;
      audio.playUiClick();
      skipReward(run);
      screen = run.screen;
      if (screen === "summary") {
        handleSummaryArrival();
      } else {
        saveActiveRunBoundary(run);
      }
      syncUi(true);
    },
    onProceedToMap: () => {
      if (!run) return;
      audio.playUiClick();
      proceedToMap(run);
      screen = run.screen;
      if (screen === "summary") {
        handleSummaryArrival();
      } else {
        saveActiveRunBoundary(run);
      }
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
        saveActiveRunBoundary(run);
        ui.showToast("Card upgraded!", "amber");
        syncUi(true);
      }
    },
    onForgePurge: (cardUid) => {
      if (!run) return;
      if (forgePurgeCard(run, cardUid)) {
        audio.playUiClick();
        saveActiveRunBoundary(run);
        ui.showToast("Card purged from deck.");
        syncUi(true);
      }
    },
    onForgeReroll: (relicUid) => {
      if (!run) return;
      if (forgeRerollRelic(run, relicUid)) {
        audio.playRewardSelect();
        saveActiveRunBoundary(run);
        ui.showToast("Relic reforged!", "amber");
        syncUi(true);
      }
    },
    onClaimVaultRelic: (relicUid) => {
      if (!run) return;
      if (claimVaultRelic(run, relicUid)) {
        audio.playRewardSelect();
        screen = run.screen;
        saveActiveRunBoundary(run);
        ui.showToast("Vault Relic claimed!", "amber");
        syncUi(true);
      }
    },
    onChooseEvent: (choiceId) => {
      if (!run) return;
      if (chooseEventOption(run, choiceId)) {
        audio.playRewardSelect();
        screen = run.screen;
        saveActiveRunBoundary(run);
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
        schedulePuterAutosave();
        syncUi(true);
      }
    },
    onUnlockAspect: (aspect: AspectId) => {
      if (unlockAspect(save, aspect)) {
        audio.playRewardSelect();
        persistSave(save, storage);
        schedulePuterAutosave();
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
        schedulePuterAutosave();
        ui.showToast(`Equipped ${def.name} loadout.`, "success");
        syncUi(true);
      }
    },
    onUnlockLoadout: (aspect: AspectId, loadout: AspectLoadoutId) => {
      if (unlockAspectLoadout(save, aspect, loadout)) {
        const def = getAspectLoadoutDef(aspect, loadout);
        audio.playRewardSelect();
        persistSave(save, storage);
        schedulePuterAutosave();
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
        schedulePuterAutosave();
        syncUi(true);
      }
    },
    onBuyUpgrade: (id: SanctumUpgradeId) => {
      if (purchaseUpgrade(save, id)) {
        audio.playRewardSelect();
        persistSave(save, storage);
        schedulePuterAutosave();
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
      schedulePuterAutosave();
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
        input.setBindings(save.settings.keyBindings);
        applyAllSettings();
        schedulePuterAutosave();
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
          ui.showToast("D1 save synced!", "success");
        } else {
          ui.showToast(`D1 save failed: ${res.error}`, "danger");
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
          input.setBindings(save.settings.keyBindings);
          applyAllSettings();
          schedulePuterAutosave();
          ui.showToast("D1 save loaded!", "success");
          syncUi(true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to migrate cloud save";
          ui.showToast(msg, "danger");
        }
      });
    },
    onPuterSignIn: () => {
      audio.unlock();
      audio.playUiClick();
      void (async () => {
        cloudStatus = { ...cloudStatus, state: "loading", message: null };
        syncUi(true);
        const res = await signInWithPuter();
        if (!res.ok) {
          cloudStatus = {
            state: "error",
            username: null,
            lastSyncedAt: syncMeta.lastSyncedAt,
            revision: syncMeta.baseRevision,
            message: res.error,
          };
          ui.showToast(res.error, "danger");
          syncUi(true);
          return;
        }
        syncMeta = {
          ...syncMeta,
          provider: "puter",
          username: res.username,
          autoSyncOptIn: true,
        };
        persistSyncMeta(syncMeta, storage);
        cloudStatus = {
          ...cloudStatus,
          username: res.username,
          state: "syncing",
          message: null,
        };
        await reconcilePuterCloudSave(true);
      })();
    },
    onPuterSignOut: () => {
      audio.unlock();
      audio.playUiClick();
      void (async () => {
        if (autosaveTimer !== null) {
          window.clearTimeout(autosaveTimer);
          autosaveTimer = null;
        }
        await signOutFromPuter();
        pendingConflict = null;
        cloudConflictOpen = false;
        syncMeta = createDefaultSyncMeta();
        persistSyncMeta(syncMeta, storage);
        cloudStatus = {
          state: "guest",
          username: null,
          lastSyncedAt: null,
          revision: 0,
          message: null,
        };
        ui.showToast("Signed out of Puter. Playing with local save.", "amber");
        syncUi(true);
      })();
    },
    onPuterSyncNow: () => {
      audio.unlock();
      audio.playUiClick();
      if (cloudStatus.username) {
        void reconcilePuterCloudSave(true);
      }
    },
    onOpenConflict: () => {
      if (!pendingConflict) return;
      audio.unlock();
      audio.playUiClick();
      cloudConflictOpen = true;
      syncUi(true);
    },
    onResolveConflict: (choice) => {
      audio.unlock();
      audio.playUiClick();
      if (!pendingConflict) {
        cloudConflictOpen = false;
        syncUi(true);
        return;
      }
      if (choice === "cancel") {
        cloudConflictOpen = false;
        syncUi(true);
        return;
      }
      const conflict = pendingConflict;
      void (async () => {
        if (choice === "local") {
          const remoteRev = conflict.decision.remote.revision;
          pendingConflict = null;
          cloudConflictOpen = false;
          const upRes = await commitCloudUpload(save, Math.max(syncMeta.baseRevision, remoteRev));
          if (upRes.ok) {
            if (resumableRun) void writePuterActiveRun(resumableRun);
            ui.showToast("Kept local save and updated Puter Cloud.", "success");
          } else {
            ui.showToast(`Cloud overwrite failed: ${upRes.error}`, "danger");
          }
          syncUi(true);
          return;
        }
        if (choice === "cloud") {
          const remote = conflict.decision.remote;
          pendingConflict = null;
          cloudConflictOpen = false;
          applyDownloadedCloud(remote);
          const remoteRun = await readPuterActiveRun();
          if (remoteRun && persistActiveRun(remoteRun, storage)) {
            resumableRun = remoteRun;
          }
          ui.showToast("Loaded Puter Cloud save onto this device.", "success");
          syncUi(true);
          return;
        }
        // merge
        const remote = conflict.decision.remote;
        const merged = mergeSavesSmart(save, remote.save);
        ensureValidProfileId(merged);
        save = merged;
        persistSave(save, storage);
        input.setBindings(save.settings.keyBindings);
        applyAllSettings();
        pendingConflict = null;
        cloudConflictOpen = false;
        const upRes = await commitCloudUpload(
          save,
          Math.max(syncMeta.baseRevision, remote.revision),
        );
        if (upRes.ok) {
          if (resumableRun) void writePuterActiveRun(resumableRun);
          ui.showToast("Merged best progress and synced to Puter Cloud!", "success");
        } else {
          ui.showToast(`Merged locally; cloud upload failed: ${upRes.error}`, "amber");
        }
        syncUi(true);
      })();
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
      schedulePuterAutosave();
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

  touchControls = new TouchControlsOverlay(uiRoot, {
    onMove: (x, y) => input.setVirtualMove(x, y),
    onAim: (x, y, active) => input.setVirtualAim(x, y, active),
    onDash: () => {
      audio.unlock();
      input.triggerVirtualDash();
    },
    onFire: () => {
      audio.unlock();
      input.triggerVirtualFire();
    },
    onCycle: () => {
      audio.unlock();
      input.triggerVirtualCycle();
    },
  });
  touchControls.setMode(save.settings.touchControls ?? "auto");

  window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
  window.addEventListener("appinstalled", onAppInstalled);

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
    get conflictOpen() {
      return cloudConflictOpen;
    },
    get hasResumableRun() {
      return resumableRun !== null;
    },
    get cloudState() {
      return cloudStatus.state;
    },
    get cloudUsername() {
      return cloudStatus.username;
    },
    get inputDevice() {
      return inputDevice;
    },
    get dashBinding() {
      return resolveKeyBindings(save.settings.keyBindings).dash;
    },
    get showPerfHud() {
      return Boolean(save.settings.showPerfHud);
    },
    get postFxActive() {
      return backend === "error" ? false : renderer.isPostFxActive();
    },
    get touchControlsVisible() {
      return touchControls ? touchControls.isVisible() : false;
    },
    get historyOpen() {
      return historyOpen;
    },
    get historyCount() {
      return save.runHistory?.length ?? 0;
    },
    get audioAct() {
      return audio.getMusicState().act;
    },
    get audioBossPhase() {
      return audio.getMusicState().bossPhase;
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
      historyOpen,
      deckOpen: deckView !== null,
      conflictOpen: cloudConflictOpen,
      hasResumableRun: resumableRun !== null,
      cloudState: cloudStatus.state,
      dashBinding: resolveKeyBindings(save.settings.keyBindings).dash,
      postFxActive: backend === "error" ? false : renderer.isPostFxActive(),
      touchControlsVisible: touchControls ? touchControls.isVisible() : false,
      paused,
      errorCount: runtimeErrors.length,
    });

  // Initial render + async Daily Challenge load
  syncUi(true);

  try {
    const params = new URLSearchParams(window.location.search);
    const rawBuildOrSeed = params.get("build") ?? params.get("seed");
    if (rawBuildOrSeed && rawBuildOrSeed.trim().length > 0) {
      const decoded = decodeBuildShareCode(rawBuildOrSeed);
      if (decoded.ok) {
        startSeededBuildRun({
          seed: decoded.seed,
          aspect: decoded.aspect,
          loadout: decoded.loadout,
          ascension: decoded.ascension,
        });
        params.delete("build");
        params.delete("seed");
        const remaining = params.toString();
        const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ""}${window.location.hash}`;
        window.history.replaceState({}, "", cleanUrl);
      } else {
        ui.showToast(decoded.error, "amber", 4000);
      }
    }
  } catch {
    // Ignore malformed query/history access in restricted contexts
  }

  void fetchDailyChallenge().then((info) => {
    daily = info;
    if (screen === "title") {
      syncUi(true);
    }
  });

  // Silent opt-in Puter session check (never loads Puter SDK for guests!)
  if (syncMeta.provider === "puter" && syncMeta.autoSyncOptIn) {
    void (async () => {
      const sess = await checkExistingPuterSession();
      if (sess.signedIn) {
        const username = sess.username ?? syncMeta.username ?? "Puter Pilot";
        syncMeta = { ...syncMeta, username };
        persistSyncMeta(syncMeta, storage);
        cloudStatus = { ...cloudStatus, username, state: "syncing", message: null };
        await reconcilePuterCloudSave(false);
      } else {
        syncMeta = { ...syncMeta, autoSyncOptIn: false };
        persistSyncMeta(syncMeta, storage);
        cloudStatus = {
          state: "guest",
          username: null,
          lastSyncedAt: syncMeta.lastSyncedAt,
          revision: syncMeta.baseRevision,
          message: null,
        };
        syncUi(true);
      }
    })();
  }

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
          } else {
            saveActiveRunBoundary(run);
          }
          break;
        }
      }
    } else {
      accumulator = 0;
      if (paused) {
        input.sample();
      }
    }

    // Update adaptive music context
    if (screen === "combat" && run?.arena) {
      const boss = run.arena.enemies.find((e) => e.isBoss && e.hp > 0);
      audio.setMusicContext(
        run.mode === "tutorial" ? "tutorial" : boss ? "boss" : "combat",
        run.arena.player.comboCount,
        run.act,
        boss?.phase ?? 1,
      );
    } else if (screen === "map" || screen === "forge" || screen === "vault" || screen === "event") {
      audio.setMusicContext("map", 0, run?.act ?? 1, 1);
    } else {
      audio.setMusicContext("title", 0, 1, 1);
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
        run?.aspect ?? save.selectedAspect,
      );
    }

    // ~4Hz Performance HUD telemetry update when enabled in Settings
    if (save.settings.showPerfHud && backend !== "error") {
      if (now - lastPerfUpdateMs >= 250) {
        lastPerfUpdateMs = now;
        const snap = renderer.getPerfSnapshot(screen === "combat" && run?.arena ? run.arena : null);
        perfText = `${snap.fps} FPS · p95 ${snap.p95Ms.toFixed(1)}ms · E:${snap.enemies} P:${snap.projectiles} V:${snap.particles} · ${snap.backend.toUpperCase()}`;
      }
    } else if (perfText !== "") {
      perfText = "";
    }

    touchControls?.setCombatVisible(screen === "combat" && run?.arena != null && !isAnyModalOpen());
    syncUi(screenChanged);
    window.requestAnimationFrame(frame);
  };

  window.requestAnimationFrame(frame);

  window.addEventListener("beforeunload", () => {
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.removeEventListener("appinstalled", onAppInstalled);
    input.detach();
    touchControls?.destroy();
    ui.destroy();
    audio.destroy();
    if (backend !== "error") {
      renderer.destroy();
    }
  });
}

void bootstrap();
