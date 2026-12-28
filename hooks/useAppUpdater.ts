import { useEffect, useMemo } from 'react';
import {
  AppUpdaterState,
  AppUpdaterStatus,
  retainUpdateProgressListener,
  useAppUpdaterStore,
} from '../stores/useAppUpdaterStore';

export type { AppUpdaterState, AppUpdaterStatus };

export function useAppUpdater() {
  const status = useAppUpdaterStore((s) => s.status);
  const channel = useAppUpdaterStore((s) => s.channel);
  const currentVersion = useAppUpdaterStore((s) => s.currentVersion);
  const latestVersion = useAppUpdaterStore((s) => s.latestVersion);
  const isPrerelease = useAppUpdaterStore((s) => s.isPrerelease);
  const isRollback = useAppUpdaterStore((s) => s.isRollback);
  const releaseName = useAppUpdaterStore((s) => s.releaseName);
  const releaseNotes = useAppUpdaterStore((s) => s.releaseNotes);
  const publishedAt = useAppUpdaterStore((s) => s.publishedAt);
  const htmlUrl = useAppUpdaterStore((s) => s.htmlUrl);
  const downloadUrl = useAppUpdaterStore((s) => s.downloadUrl);
  const assetName = useAppUpdaterStore((s) => s.assetName);
  const assetSize = useAppUpdaterStore((s) => s.assetSize);
  const progress = useAppUpdaterStore((s) => s.progress);
  const error = useAppUpdaterStore((s) => s.error);
  const installerPath = useAppUpdaterStore((s) => s.installerPath);
  const isDevMode = useAppUpdaterStore((s) => s.isDevMode);
  const isDismissed = useAppUpdaterStore((s) => s.isDismissed);
  const skippedVersion = useAppUpdaterStore((s) => s.skippedVersion);
  const isCheckingRollback = useAppUpdaterStore((s) => s.isCheckingRollback);

  const checkForUpdates = useAppUpdaterStore((s) => s.checkForUpdates);
  const setChannelAndCheck = useAppUpdaterStore((s) => s.setChannelAndCheck);
  const checkStableRollback = useAppUpdaterStore((s) => s.checkStableRollback);
  const startOneClickUpdate = useAppUpdaterStore((s) => s.startOneClickUpdate);
  const cancelUpdate = useAppUpdaterStore((s) => s.cancelUpdate);
  const dismissUpdate = useAppUpdaterStore((s) => s.dismissUpdate);
  const skipVersion = useAppUpdaterStore((s) => s.skipVersion);
  const clearSkipped = useAppUpdaterStore((s) => s.clearSkipped);
  const revealDismissedUpdate = useAppUpdaterStore((s) => s.revealDismissedUpdate);
  const openReleasePage = useAppUpdaterStore((s) => s.openReleasePage);
  const previewMockUpdate = useAppUpdaterStore((s) => s.previewMockUpdate);

  // Automatic initial check on AppsHomeView mount
  useEffect(() => {
    const isTestEnv =
      typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: { MODE?: string } }).env?.MODE === 'test';
    if (isTestEnv && !window.electronAPI?.checkAppUpdate) {
      return;
    }
    void checkForUpdates(false);
  }, [checkForUpdates]);

  // Subscribe to Tauri download progress events while mounted
  useEffect(() => {
    return retainUpdateProgressListener();
  }, []);

  const state: AppUpdaterState = useMemo(
    () => ({
      status,
      channel,
      currentVersion,
      latestVersion,
      isPrerelease,
      isRollback,
      releaseName,
      releaseNotes,
      publishedAt,
      htmlUrl,
      downloadUrl,
      assetName,
      assetSize,
      progress,
      error,
      installerPath,
      isDevMode,
      isDismissed,
      skippedVersion,
      isCheckingRollback,
    }),
    [
      status,
      channel,
      currentVersion,
      latestVersion,
      isPrerelease,
      isRollback,
      releaseName,
      releaseNotes,
      publishedAt,
      htmlUrl,
      downloadUrl,
      assetName,
      assetSize,
      progress,
      error,
      installerPath,
      isDevMode,
      isDismissed,
      skippedVersion,
      isCheckingRollback,
    ]
  );

  return {
    state,
    checkForUpdates,
    setChannelAndCheck,
    checkStableRollback,
    startOneClickUpdate,
    cancelUpdate,
    dismissUpdate,
    skipVersion,
    clearSkipped,
    revealDismissedUpdate,
    openReleasePage,
    previewMockUpdate,
  };
}
