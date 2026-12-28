import { create } from 'zustand';
import {
  buildMockUpdateResult,
  checkUpdateViaBrowserFetch,
  clearSkippedVersion,
  clearUpdateCache,
  getSkippedVersion,
  getUpdateChannel,
  GITHUB_RELEASES_PAGE_URL,
  isNewerVersion,
  isPrereleaseVersion,
  normalizeUpdateChannel,
  normalizeVersionLabel,
  readUpdateCache,
  setSkippedVersion,
  setUpdateChannel,
  UPDATE_CACHE_TTL_MS,
  writeUpdateCache,
} from '../utils/appUpdater';

export type AppUpdaterStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'dev-downloaded'
  | 'error';

export interface AppUpdaterState {
  status: AppUpdaterStatus;
  channel: AppUpdateChannel;
  currentVersion: string;
  latestVersion: string | null;
  isPrerelease: boolean;
  isRollback: boolean;
  releaseName: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  htmlUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number | null;
  progress: AppUpdateDownloadProgress | null;
  error: string | null;
  installerPath: string | null;
  isDevMode: boolean;
  isDismissed: boolean;
  skippedVersion: string | null;
  isCheckingRollback: boolean;
}

interface AppUpdaterActions {
  ensureCurrentVersion: () => Promise<void>;
  checkForUpdates: (force?: boolean, channelOverride?: AppUpdateChannel) => Promise<void>;
  setChannelAndCheck: (nextChannel: AppUpdateChannel) => Promise<void>;
  checkStableRollback: () => Promise<AppUpdateCheckResult | null>;
  startOneClickUpdate: () => Promise<void>;
  cancelUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  skipVersion: (version: string) => void;
  clearSkipped: () => void;
  revealDismissedUpdate: () => void;
  openReleasePage: () => Promise<void>;
  previewMockUpdate: (mode: 'stable' | 'beta' | 'rollback') => void;
  resetState: () => void;
}

export type AppUpdaterStore = AppUpdaterState & AppUpdaterActions;

const FALLBACK_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.2.5';

let activeCheckSeq = 0;
let versionFetched = false;
let progressUnsub: (() => void) | null = null;
let progressRefCount = 0;

function createInitialState(): AppUpdaterState {
  return {
    status: 'idle',
    channel: getUpdateChannel(),
    currentVersion: normalizeVersionLabel(FALLBACK_VERSION),
    latestVersion: null,
    isPrerelease: false,
    isRollback: false,
    releaseName: null,
    releaseNotes: null,
    publishedAt: null,
    htmlUrl: GITHUB_RELEASES_PAGE_URL,
    downloadUrl: null,
    assetName: null,
    assetSize: null,
    progress: null,
    error: null,
    installerPath: null,
    isDevMode: false,
    isDismissed: false,
    skippedVersion: getSkippedVersion(),
    isCheckingRollback: false,
  };
}

function applyCheckResultToState(
  prev: AppUpdaterState,
  res: AppUpdateCheckResult,
  effectiveChannel: AppUpdateChannel,
  options?: { respectSkipped?: boolean }
): AppUpdaterState {
  const currentVer = normalizeVersionLabel(res.currentVersion || prev.currentVersion || FALLBACK_VERSION);
  const latestVer = res.latestVersion ? normalizeVersionLabel(res.latestVersion) : null;
  const isRollback = Boolean(res.isRollback);
  const isPrerelease = !isRollback && (Boolean(res.isPrerelease) || isPrereleaseVersion(latestVer));

  const hasNewer = isRollback
    ? Boolean(res.hasUpdate) &&
      Boolean(latestVer) &&
      isPrereleaseVersion(currentVer) &&
      latestVer !== currentVer
    : Boolean(res.hasUpdate) &&
      Boolean(latestVer) &&
      isNewerVersion(latestVer!, currentVer);

  const skipped = getSkippedVersion();
  const isVersionSkipped =
    !isRollback &&
    Boolean(options?.respectSkipped) &&
    Boolean(latestVer) &&
    Boolean(skipped) &&
    latestVer === skipped;

  return {
    ...prev,
    status: hasNewer ? 'available' : 'up-to-date',
    channel: effectiveChannel,
    currentVersion: currentVer,
    latestVersion: latestVer,
    isPrerelease,
    isRollback,
    releaseName: res.releaseName ?? null,
    releaseNotes: res.releaseNotes ?? null,
    publishedAt: res.publishedAt ?? null,
    htmlUrl: res.htmlUrl || GITHUB_RELEASES_PAGE_URL,
    downloadUrl: res.downloadUrl ?? null,
    assetName: res.assetName ?? null,
    assetSize: res.assetSize ?? null,
    progress: null,
    error: null,
    installerPath: null,
    isDevMode: Boolean(res.isDevMode),
    isDismissed: isVersionSkipped ? true : false,
    skippedVersion: skipped,
    isCheckingRollback: false,
  };
}

async function resolveRuntimeVersion(currentCached: string): Promise<string> {
  if (versionFetched && currentCached) {
    return currentCached;
  }
  let runtimeCurrent = normalizeVersionLabel(FALLBACK_VERSION);
  if (window.electronAPI?.getAppVersion) {
    try {
      const nativeVer = await window.electronAPI.getAppVersion();
      if (nativeVer) {
        runtimeCurrent = normalizeVersionLabel(nativeVer);
        versionFetched = true;
      }
    } catch {
      // keep fallback version
    }
  }
  return runtimeCurrent;
}

export function retainUpdateProgressListener(): () => void {
  progressRefCount += 1;
  if (!progressUnsub && window.electronAPI?.onUpdateDownloadProgress) {
    progressUnsub = window.electronAPI.onUpdateDownloadProgress((prog) => {
      useAppUpdaterStore.setState((prev) => {
        if (prev.status !== 'downloading' && prev.status !== 'installing') return prev;
        return {
          ...prev,
          status: prog.stage === 'installing' ? 'installing' : 'downloading',
          progress: prog,
        };
      });
    });
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    progressRefCount = Math.max(0, progressRefCount - 1);
    if (progressRefCount === 0 && progressUnsub) {
      progressUnsub();
      progressUnsub = null;
    }
  };
}

export const useAppUpdaterStore = create<AppUpdaterStore>((set, get) => ({
  ...createInitialState(),

  ensureCurrentVersion: async () => {
    if (versionFetched) return;
    const runtimeCurrent = await resolveRuntimeVersion(get().currentVersion);
    if (runtimeCurrent && runtimeCurrent !== get().currentVersion) {
      set((prev) => ({ ...prev, currentVersion: runtimeCurrent }));
    }
  },

  checkForUpdates: async (force = false, channelOverride?: AppUpdateChannel) => {
    const curStatus = get().status;
    if (curStatus === 'downloading' || curStatus === 'installing') return;

    const seq = ++activeCheckSeq;
    const effectiveChannel = normalizeUpdateChannel(channelOverride ?? get().channel ?? getUpdateChannel());
    const runtimeCurrent = await resolveRuntimeVersion(get().currentVersion);
    if (seq !== activeCheckSeq) return;
    if (get().status === 'downloading' || get().status === 'installing') return;

    set((prev) => ({
      ...prev,
      channel: effectiveChannel,
      currentVersion: runtimeCurrent,
      skippedVersion: getSkippedVersion(),
    }));

    const cached = readUpdateCache();
    const cacheMatchesVersion =
      Boolean(cached) &&
      normalizeVersionLabel(cached?.result.currentVersion) === runtimeCurrent &&
      normalizeUpdateChannel(cached?.channel ?? cached?.result.channel) === effectiveChannel &&
      !cached?.result.isRollback;
    const now = Date.now();

    if (!force && cacheMatchesVersion && cached && now - cached.checkedAt < UPDATE_CACHE_TTL_MS) {
      set((prev) =>
        prev.status === 'downloading' || prev.status === 'installing'
          ? prev
          : applyCheckResultToState(prev, cached.result, effectiveChannel, { respectSkipped: true })
      );
      return;
    }

    set((prev) => ({
      ...prev,
      currentVersion: runtimeCurrent,
      channel: effectiveChannel,
      status: prev.status === 'downloading' || prev.status === 'installing' ? prev.status : 'checking',
      error: null,
    }));

    try {
      const etag =
        effectiveChannel === 'stable' && !force && cacheMatchesVersion
          ? cached?.etag ?? null
          : null;
      const result = window.electronAPI?.checkAppUpdate
        ? await window.electronAPI.checkAppUpdate(etag, effectiveChannel)
        : await checkUpdateViaBrowserFetch(runtimeCurrent, etag, effectiveChannel);

      if (seq !== activeCheckSeq) return;

      if (result.status === 'not_modified' && cacheMatchesVersion && cached?.result) {
        const refreshedResult: AppUpdateCheckResult = {
          ...cached.result,
          currentVersion: runtimeCurrent,
          channel: effectiveChannel,
        };
        writeUpdateCache({
          ...cached,
          checkedAt: Date.now(),
          channel: effectiveChannel,
          result: refreshedResult,
        });
        set((prev) =>
          prev.status === 'downloading' || prev.status === 'installing'
            ? prev
            : applyCheckResultToState(prev, refreshedResult, effectiveChannel, {
                respectSkipped: !force,
              })
        );
        return;
      }

      if (!result.isRollback) {
        writeUpdateCache({
          checkedAt: Date.now(),
          etag: effectiveChannel === 'stable' ? result.etag ?? cached?.etag ?? null : null,
          channel: effectiveChannel,
          result,
        });
      }

      set((prev) =>
        prev.status === 'downloading' || prev.status === 'installing'
          ? prev
          : applyCheckResultToState(prev, result, effectiveChannel, { respectSkipped: !force })
      );
    } catch (err) {
      if (seq !== activeCheckSeq) return;
      if (!force && cacheMatchesVersion && cached?.result) {
        set((prev) =>
          prev.status === 'downloading' || prev.status === 'installing'
            ? prev
            : applyCheckResultToState(prev, cached.result, effectiveChannel, {
                respectSkipped: true,
              })
        );
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      set((prev) =>
        prev.status === 'downloading' || prev.status === 'installing'
          ? prev
          : {
              ...prev,
              status: 'error',
              latestVersion: null,
              error: message,
            }
      );
    }
  },

  setChannelAndCheck: async (nextChannel: AppUpdateChannel) => {
    const curStatus = get().status;
    if (curStatus === 'downloading' || curStatus === 'installing') return;
    const normalized = normalizeUpdateChannel(nextChannel);
    setUpdateChannel(normalized);
    clearSkippedVersion();
    clearUpdateCache();
    set((prev) => ({
      ...prev,
      channel: normalized,
      skippedVersion: null,
      isRollback: false,
      error: null,
    }));
    await get().checkForUpdates(true, normalized);
  },

  checkStableRollback: async () => {
    const curStatus = get().status;
    if (curStatus === 'downloading' || curStatus === 'installing') return null;
    const seq = ++activeCheckSeq;
    const runtimeCurrent = await resolveRuntimeVersion(get().currentVersion);
    if (seq !== activeCheckSeq) return null;

    set((prev) => ({
      ...prev,
      currentVersion: runtimeCurrent,
      isCheckingRollback: true,
      error: null,
    }));

    try {
      const result = window.electronAPI?.checkStableRollback
        ? await window.electronAPI.checkStableRollback()
        : await (async () => {
            const stableRes = await checkUpdateViaBrowserFetch(runtimeCurrent, null, 'stable');
            const latest = normalizeVersionLabel(stableRes.latestVersion);
            const canRollback =
              isPrereleaseVersion(runtimeCurrent) && Boolean(latest) && latest !== runtimeCurrent;
            return {
              ...stableRes,
              status: (canRollback ? 'available' : 'up_to_date') as AppUpdateCheckResult['status'],
              hasUpdate: canRollback,
              isPrerelease: false,
              channel: 'stable' as AppUpdateChannel,
              isRollback: true,
            };
          })();

      if (seq !== activeCheckSeq) return null;

      if (result.hasUpdate) {
        set((prev) =>
          applyCheckResultToState(prev, { ...result, isRollback: true }, prev.channel, {
            respectSkipped: false,
          })
        );
      } else {
        // Do not clobber existing update info when rollback is unavailable
        set((prev) => ({ ...prev, isCheckingRollback: false }));
      }
      return result;
    } catch (err) {
      if (seq !== activeCheckSeq) return null;
      const message = err instanceof Error ? err.message : String(err);
      set((prev) => ({
        ...prev,
        isCheckingRollback: false,
        error: message,
      }));
      return null;
    }
  },

  openReleasePage: async () => {
    const targetUrl = get().htmlUrl || GITHUB_RELEASES_PAGE_URL;
    if (window.electronAPI?.openExternal) {
      await window.electronAPI.openExternal(targetUrl);
    } else if (typeof window !== 'undefined') {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  },

  startOneClickUpdate: async () => {
    const snap = get();
    if (snap.status === 'downloading' || snap.status === 'installing') {
      return;
    }
    if (!snap.downloadUrl || !snap.assetName || !window.electronAPI?.downloadAndInstallUpdate) {
      await get().openReleasePage();
      return;
    }

    // Critical safety: switch back to Stable channel BEFORE starting a rollback install
    // so relaunching the downgraded Stable app never re-prompts the broken Beta build.
    if (snap.isRollback) {
      setUpdateChannel('stable');
      clearUpdateCache();
      clearSkippedVersion();
      set((prev) => ({
        ...prev,
        channel: 'stable',
        skippedVersion: null,
      }));
    }

    const releaseProgress = retainUpdateProgressListener();

    set((prev) => ({
      ...prev,
      status: 'downloading',
      error: null,
      installerPath: null,
      progress: {
        downloadedBytes: 0,
        totalBytes: prev.assetSize ?? null,
        percent: 0,
        speedBps: 0,
        stage: 'downloading',
      },
    }));

    try {
      const res = await window.electronAPI.downloadAndInstallUpdate({
        downloadUrl: snap.downloadUrl,
        assetName: snap.assetName,
        expectedSize: snap.assetSize ?? null,
      });

      if (res.status === 'cancelled' || res.status === 'browser_opened') {
        set((prev) => ({
          ...prev,
          status: 'available',
          progress: null,
          error: null,
        }));
      } else if (res.status === 'dev_downloaded') {
        set((prev) => ({
          ...prev,
          status: 'dev-downloaded',
          installerPath: res.installerPath ?? null,
          progress: prev.progress ? { ...prev.progress, percent: 100, stage: 'installing' } : null,
        }));
      } else {
        set((prev) => ({
          ...prev,
          status: 'installing',
        }));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set((prev) => ({
        ...prev,
        status: 'error',
        progress: null,
        error: message,
      }));
    } finally {
      releaseProgress();
    }
  },

  cancelUpdate: async () => {
    try {
      await window.electronAPI?.cancelAppUpdate?.();
    } catch {
      // ignore cancel errors
    }
  },

  dismissUpdate: () => {
    set((prev) => ({ ...prev, isDismissed: true }));
  },

  skipVersion: (version: string) => {
    const clean = normalizeVersionLabel(version);
    setSkippedVersion(clean);
    set((prev) => ({
      ...prev,
      isDismissed: true,
      skippedVersion: clean,
    }));
  },

  clearSkipped: () => {
    clearSkippedVersion();
    set((prev) => ({
      ...prev,
      skippedVersion: null,
      isDismissed: false,
    }));
  },

  revealDismissedUpdate: () => {
    clearSkippedVersion();
    set((prev) => ({
      ...prev,
      isDismissed: false,
      skippedVersion: null,
    }));
  },

  previewMockUpdate: (mode: 'stable' | 'beta' | 'rollback') => {
    const mock = buildMockUpdateResult(get().currentVersion, mode);
    const channel = mode === 'beta' ? 'beta' : get().channel;
    set((prev) => applyCheckResultToState(prev, mock, channel, { respectSkipped: false }));
  },

  resetState: () => {
    activeCheckSeq += 1;
    versionFetched = false;
    if (progressUnsub) {
      progressUnsub();
      progressUnsub = null;
    }
    progressRefCount = 0;
    set(createInitialState());
  },
}));
