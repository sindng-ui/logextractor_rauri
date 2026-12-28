import React, { useCallback, useEffect, useMemo } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  DownloadCloud,
  Eye,
  FlaskConical,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  AppUpdaterState,
  retainUpdateProgressListener,
  useAppUpdaterStore,
} from '../../stores/useAppUpdaterStore';
import { formatShortUpdaterError, isPrereleaseVersion } from '../../utils/appUpdater';
import { useToast } from '../../contexts/ToastContext';
import AppUpdateCard from '../Apps/AppUpdateCard';

/**
 * Zero-Blur Release Channel, Update Check, and Emergency Stable Rollback section
 * rendered inside SettingsModal (General tab). Shares state atomically with AppsHomeView.
 */
export const UpdateSettingsSection: React.FC = React.memo(() => {
  const { addToast } = useToast();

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

  const ensureCurrentVersion = useAppUpdaterStore((s) => s.ensureCurrentVersion);
  const checkForUpdates = useAppUpdaterStore((s) => s.checkForUpdates);
  const setChannelAndCheck = useAppUpdaterStore((s) => s.setChannelAndCheck);
  const checkStableRollback = useAppUpdaterStore((s) => s.checkStableRollback);
  const startOneClickUpdate = useAppUpdaterStore((s) => s.startOneClickUpdate);
  const cancelUpdate = useAppUpdaterStore((s) => s.cancelUpdate);
  const dismissUpdate = useAppUpdaterStore((s) => s.dismissUpdate);
  const skipVersion = useAppUpdaterStore((s) => s.skipVersion);
  const clearSkipped = useAppUpdaterStore((s) => s.clearSkipped);
  const openReleasePage = useAppUpdaterStore((s) => s.openReleasePage);
  const previewMockUpdate = useAppUpdaterStore((s) => s.previewMockUpdate);

  useEffect(() => {
    void ensureCurrentVersion();
    return retainUpdateProgressListener();
  }, [ensureCurrentVersion]);

  const handleUpdateClick = useCallback(() => {
    void startOneClickUpdate();
  }, [startOneClickUpdate]);

  const handleCancelClick = useCallback(() => {
    void cancelUpdate();
  }, [cancelUpdate]);

  const handleOpenReleasePage = useCallback(() => {
    void openReleasePage();
  }, [openReleasePage]);

  const updaterState: AppUpdaterState = useMemo(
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

  const runningBeta = isPrereleaseVersion(currentVersion);
  const busy =
    status === 'checking' ||
    status === 'downloading' ||
    status === 'installing' ||
    isCheckingRollback;

  const handleSelectChannel = async (next: AppUpdateChannel) => {
    if (busy || next === channel) return;
    await setChannelAndCheck(next);
    const after = useAppUpdaterStore.getState();
    if (after.status === 'up-to-date') {
      addToast(
        `Switched to ${next === 'beta' ? 'Beta' : 'Stable'} channel (up to date: v${after.currentVersion})`,
        'success'
      );
    } else if (after.status === 'error' && after.error) {
      addToast(`Channel saved, but check failed: ${after.error}`, 'error');
    }
  };

  const handleCheckNow = async () => {
    if (busy) return;
    await checkForUpdates(true, channel);
    const after = useAppUpdaterStore.getState();
    if (after.status === 'up-to-date') {
      addToast(
        `You are on the latest version (v${after.currentVersion} · ${
          channel === 'beta' ? 'Beta' : 'Stable'
        })`,
        'success'
      );
    } else if (after.status === 'error' && after.error) {
      addToast(`Update check failed: ${after.error}`, 'error');
    }
  };

  const handleRollbackCheck = async () => {
    if (busy) return;
    const res = await checkStableRollback();
    if (res && !res.hasUpdate) {
      addToast('Already on a Stable build or no Stable release available to restore.', 'info');
    } else if (!res) {
      const errMsg = useAppUpdaterStore.getState().error;
      if (errMsg) addToast(`Failed to query Stable release: ${errMsg}`, 'error');
    }
  };

  const showInlineCard =
    (status === 'available' && !isDismissed) ||
    status === 'downloading' ||
    status === 'installing' ||
    status === 'dev-downloaded' ||
    (status === 'error' && Boolean(latestVersion) && !isDismissed);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-lg font-semibold flex items-center gap-2 text-slate-700 dark:text-slate-300">
          <DownloadCloud size={18} className="text-indigo-400" /> App Updates &amp; Channel
        </h3>
        <div className="flex items-center gap-1.5">
          {runningBeta && (
            <span
              data-testid="settings-beta-badge"
              className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300"
            >
              BETA
            </span>
          )}
          <span className="px-2.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-600 dark:text-slate-300">
            v{currentVersion}
          </span>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-white/5 space-y-4">
        {/* Release Channel Switcher */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Release Channel
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {channel === 'beta'
                ? 'Receive Beta prereleases early. Auto-upgrades when the Stable release ships.'
                : 'Receive verified Stable releases only. (Default)'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Update channel"
            className="inline-flex items-center rounded-xl p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shrink-0"
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSelectChannel('stable')}
              aria-pressed={channel === 'stable'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                channel === 'stable'
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <ShieldCheck size={13} />
              <span>Stable</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSelectChannel('beta')}
              aria-pressed={channel === 'beta'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${
                channel === 'beta'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <FlaskConical size={13} />
              <span>Beta</span>
            </button>
          </div>
        </div>

        {/* Action Strip */}
        <div className="pt-3 border-t border-slate-200 dark:border-white/5 flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            {status === 'up-to-date' ? (
              <>
                <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                <span>
                  Up to date ({channel === 'beta' ? 'Beta' : 'Stable'} channel)
                </span>
              </>
            ) : status === 'error' && error ? (
              <span
                className="inline-flex items-center gap-1.5 text-amber-500 dark:text-amber-300/90 max-w-[300px]"
                title={error}
              >
                <AlertCircle size={13} className="shrink-0" />
                <span className="truncate">{formatShortUpdaterError(error)}</span>
              </span>
            ) : skippedVersion ? (
              <span>Skipped v{skippedVersion} (will notify on newer releases)</span>
            ) : (
              <span>Checks GitHub Releases automatically on startup.</span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {runningBeta && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRollbackCheck()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-xs font-semibold text-emerald-300 transition-colors disabled:opacity-50"
                title="Safely downgrade from this Beta build to the latest Stable release"
              >
                {isCheckingRollback ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <History size={12} />
                )}
                <span>{isCheckingRollback ? 'Checking Stable...' : 'Rollback to Stable'}</span>
              </button>
            )}

            {skippedVersion && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearSkipped();
                  addToast('Cleared skipped version record.', 'info');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-50"
              >
                <RotateCcw size={12} />
                <span>Clear Skip</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckNow()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/35 text-xs font-semibold text-indigo-300 transition-colors disabled:opacity-50"
            >
              {status === 'checking' ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <DownloadCloud size={12} />
              )}
              <span>{status === 'checking' ? 'Checking...' : 'Check Now'}</span>
            </button>
          </div>
        </div>

        {/* DEV Mode Quick UI Previews */}
        {import.meta.env.DEV && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-white/5 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-mono text-slate-500">DEV Preview</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => previewMockUpdate('stable')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[11px] text-slate-300 transition-colors"
              >
                <Eye size={11} />
                <span>Mock Stable</span>
              </button>
              <button
                type="button"
                onClick={() => previewMockUpdate('beta')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-[11px] text-amber-300 transition-colors"
              >
                <FlaskConical size={11} />
                <span>Mock Beta</span>
              </button>
              <button
                type="button"
                onClick={() => previewMockUpdate('rollback')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/30 text-[11px] text-emerald-300 transition-colors"
              >
                <History size={11} />
                <span>Mock Rollback</span>
              </button>
            </div>
          </div>
        )}

        {/* Inline Update / Rollback Action Card */}
        {showInlineCard && (
          <div className="pt-1">
            <AppUpdateCard
              state={updaterState}
              onUpdateClick={handleUpdateClick}
              onCancelClick={handleCancelClick}
              onRetryClick={handleUpdateClick}
              onDismissClick={dismissUpdate}
              onSkipVersionClick={skipVersion}
              onOpenReleasePage={handleOpenReleasePage}
            />
          </div>
        )}
      </div>
    </div>
  );
});

UpdateSettingsSection.displayName = 'UpdateSettingsSection';
export default UpdateSettingsSection;
