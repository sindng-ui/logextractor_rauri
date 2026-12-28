import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { FileText } from 'lucide-react';
import AppUpdateCard from '../../components/Apps/AppUpdateCard';
import AppsHomeView from '../../components/Apps/AppsHomeView';
import { AppUpdaterState } from '../../hooks/useAppUpdater';
import { useAppUpdaterStore } from '../../stores/useAppUpdaterStore';
import { getUpdateChannel, setUpdateChannel } from '../../utils/appUpdater';
import { AppLauncherEntry } from '../../plugins/appsRegistry';

const createBaseUpdaterState = (overrides?: Partial<AppUpdaterState>): AppUpdaterState => ({
  status: 'available',
  channel: 'stable',
  currentVersion: '2.2.2',
  latestVersion: '2.2.3',
  isPrerelease: false,
  isRollback: false,
  releaseName: 'HappyTool v2.2.3',
  releaseNotes: '- Faster Rust log filtering\n- One-click GitHub auto update',
  publishedAt: '2026-11-23T00:00:00Z',
  htmlUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.3',
  downloadUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.3/setup.exe',
  assetName: 'HappyTool Tauri_2.2.3_x64-setup.exe',
  assetSize: 25 * 1024 * 1024,
  progress: null,
  error: null,
  installerPath: null,
  isDevMode: false,
  isDismissed: false,
  skippedVersion: null,
  isCheckingRollback: false,
  ...overrides,
});

const createMockApps = (): AppLauncherEntry[] => [
  {
    id: 'LOG_EXTRACTOR',
    name: 'Log Extractor',
    subtitle: 'Log Analyzer',
    description: 'Log analyzer',
    quickHint: 'Drop .log',
    chips: ['1GB+ Rust'],
    icon: FileText,
    gradient: 'from-emerald-500 to-teal-500',
    accentBg: 'bg-emerald-600/85',
    accentText: 'text-emerald-200',
    radialGlow: 'rgba(16, 185, 129, 0.22)',
    dockShadow: '0 8px 20px rgba(16, 185, 129, 0.36)',
    sweepGradient: 'linear-gradient(90deg, transparent, white, transparent)',
    edgeBarClass: 'bg-emerald-400',
    activeRowClass: 'bg-emerald-500/15',
    chipClass: 'bg-emerald-500/15',
    ghostClass: 'text-emerald-300',
    preload: vi.fn().mockResolvedValue(undefined),
    component: React.lazy(async () => ({ default: () => null })),
  },
];

describe('AppUpdateCard & AppsHomeView Updater Integration', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppUpdaterStore.getState().resetState();
    vi.clearAllMocks();
    delete (window as any).electronAPI;
  });

  afterEach(() => {
    cleanup();
    useAppUpdaterStore.getState().resetState();
    delete (window as any).electronAPI;
    vi.restoreAllMocks();
  });

  it('renders available update details, expands release notes, and triggers callbacks', () => {
    const onUpdateClick = vi.fn();
    const onSkipVersionClick = vi.fn();
    const onDismissClick = vi.fn();

    const { getByText, queryByText, getByLabelText } = render(
      <AppUpdateCard
        state={createBaseUpdaterState()}
        onUpdateClick={onUpdateClick}
        onCancelClick={vi.fn()}
        onRetryClick={vi.fn()}
        onDismissClick={onDismissClick}
        onSkipVersionClick={onSkipVersionClick}
        onOpenReleasePage={vi.fn()}
      />
    );

    expect(getByText('Update Available')).toBeTruthy();
    expect(getByText('v2.2.2 → v2.2.3')).toBeTruthy();
    expect(getByText('25.0 MB')).toBeTruthy();
    expect(queryByText('Faster Rust log filtering')).toBeNull();

    fireEvent.click(getByText("What's new"));
    expect(getByText('Faster Rust log filtering')).toBeTruthy();
    expect(getByText('One-click GitHub auto update')).toBeTruthy();

    fireEvent.click(getByText('Update Now'));
    expect(onUpdateClick).toHaveBeenCalledTimes(1);

    fireEvent.click(getByText('Skip v2.2.3'));
    expect(onSkipVersionClick).toHaveBeenCalledWith('2.2.3');

    fireEvent.click(getByLabelText('Dismiss update notification'));
    expect(onDismissClick).toHaveBeenCalledTimes(1);
  });

  it('renders Beta prerelease and Stable Rollback card variants accurately', () => {
    const { getByText, queryByText, rerender } = render(
      <AppUpdateCard
        state={createBaseUpdaterState({
          channel: 'beta',
          currentVersion: '2.2.5',
          latestVersion: '2.2.6-beta.1',
          isPrerelease: true,
          isRollback: false,
        })}
        onUpdateClick={vi.fn()}
        onCancelClick={vi.fn()}
        onRetryClick={vi.fn()}
        onDismissClick={vi.fn()}
        onSkipVersionClick={vi.fn()}
        onOpenReleasePage={vi.fn()}
      />
    );

    expect(getByText('Beta Update Available')).toBeTruthy();
    expect(getByText('BETA')).toBeTruthy();
    expect(getByText('Update to Beta')).toBeTruthy();
    expect(getByText('Skip v2.2.6-beta.1')).toBeTruthy();

    rerender(
      <AppUpdateCard
        state={createBaseUpdaterState({
          channel: 'beta',
          currentVersion: '2.2.6-beta.1',
          latestVersion: '2.2.5',
          isPrerelease: false,
          isRollback: true,
        })}
        onUpdateClick={vi.fn()}
        onCancelClick={vi.fn()}
        onRetryClick={vi.fn()}
        onDismissClick={vi.fn()}
        onSkipVersionClick={vi.fn()}
        onOpenReleasePage={vi.fn()}
      />
    );

    expect(getByText('Rollback to Stable')).toBeTruthy();
    expect(getByText('STABLE')).toBeTruthy();
    expect(getByText('Install Stable')).toBeTruthy();
    // Skip button is hidden for Rollback mode
    expect(queryByText(/Skip v/)).toBeNull();
  });

  it('renders downloading progress and error recovery states accurately', () => {
    const onCancelClick = vi.fn();
    const onRetryClick = vi.fn();

    const { getByText, rerender } = render(
      <AppUpdateCard
        state={createBaseUpdaterState({
          status: 'downloading',
          progress: {
            downloadedBytes: 10 * 1024 * 1024,
            totalBytes: 25 * 1024 * 1024,
            percent: 40,
            speedBps: 5 * 1024 * 1024,
            stage: 'downloading',
          },
        })}
        onUpdateClick={vi.fn()}
        onCancelClick={onCancelClick}
        onRetryClick={onRetryClick}
        onDismissClick={vi.fn()}
        onSkipVersionClick={vi.fn()}
        onOpenReleasePage={vi.fn()}
      />
    );

    expect(getByText('Downloading HappyTool v2.2.3')).toBeTruthy();
    expect(getByText('40%')).toBeTruthy();
    expect(getByText('10.0 MB / 25.0 MB · 5.0 MB/s')).toBeTruthy();
    fireEvent.click(getByText('Cancel'));
    expect(onCancelClick).toHaveBeenCalledTimes(1);

    rerender(
      <AppUpdateCard
        state={createBaseUpdaterState({
          status: 'error',
          error: 'Connection timed out',
        })}
        onUpdateClick={vi.fn()}
        onCancelClick={vi.fn()}
        onRetryClick={onRetryClick}
        onDismissClick={vi.fn()}
        onSkipVersionClick={vi.fn()}
        onOpenReleasePage={vi.fn()}
      />
    );

    expect(getByText('Update Failed')).toBeTruthy();
    expect(getByText('Connection timed out')).toBeTruthy();
    fireEvent.click(getByText('Retry'));
    expect(onRetryClick).toHaveBeenCalledTimes(1);
  });

  it('AppsHomeView automatically checks GitHub release, renders one-click update, and streams progress', async () => {
    let progressListener: ((p: AppUpdateDownloadProgress) => void) | null = null;
    let resolveInstall: ((res: AppUpdateInstallResult) => void) | null = null;

    const checkAppUpdate = vi.fn().mockResolvedValue({
      status: 'available',
      hasUpdate: true,
      currentVersion: '2.2.2',
      latestVersion: '2.2.4',
      releaseName: 'HappyTool v2.2.4',
      releaseNotes: '- Critical performance boost',
      publishedAt: '2026-11-23T01:00:00Z',
      htmlUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.4',
      downloadUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.4/setup.exe',
      assetName: 'HappyTool Tauri_2.2.4_x64-setup.exe',
      assetSize: 20_000_000,
      etag: '"v224"',
      isDevMode: false,
      isPrerelease: false,
      channel: 'stable',
      isRollback: false,
    });

    const downloadAndInstallUpdate = vi.fn().mockImplementation(
      () =>
        new Promise<AppUpdateInstallResult>((resolve) => {
          resolveInstall = resolve;
        })
    );

    (window as any).electronAPI = {
      checkAppUpdate,
      downloadAndInstallUpdate,
      cancelAppUpdate: vi.fn().mockResolvedValue(undefined),
      onUpdateDownloadProgress: vi.fn((cb) => {
        progressListener = cb;
        return () => {
          progressListener = null;
        };
      }),
      openExternal: vi.fn().mockResolvedValue({ status: 'success' }),
    };

    const { getByText, queryByText } = render(
      <AppsHomeView
        apps={createMockApps()}
        onSelectApp={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(checkAppUpdate).toHaveBeenCalledTimes(1);
      expect(getByText('Update Available')).toBeTruthy();
      expect(getByText('v2.2.2 → v2.2.4')).toBeTruthy();
    });

    fireEvent.click(getByText('Update Now'));

    await waitFor(() => {
      expect(downloadAndInstallUpdate).toHaveBeenCalledWith({
        downloadUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.4/setup.exe',
        assetName: 'HappyTool Tauri_2.2.4_x64-setup.exe',
        expectedSize: 20_000_000,
      });
      expect(getByText('Downloading HappyTool v2.2.4')).toBeTruthy();
    });

    act(() => {
      progressListener?.({
        downloadedBytes: 10_000_000,
        totalBytes: 20_000_000,
        percent: 50,
        speedBps: 4_000_000,
        stage: 'downloading',
      });
    });

    expect(getByText('50%')).toBeTruthy();

    await act(async () => {
      resolveInstall?.({ status: 'installing', message: 'Installing...' });
    });

    expect(getByText('Installing & Restarting...')).toBeTruthy();
    expect(queryByText('Cancel')).toBeNull();
  });

  it('ignores stale localStorage cache and ETag when runtime app version changed', async () => {
    localStorage.setItem(
      'happytool_update_cache_v1',
      JSON.stringify({
        checkedAt: Date.now() - 1000 * 60 * 60, // expired TTL, has stale etag
        etag: '"stale-etag"',
        channel: 'stable',
        result: {
          status: 'up_to_date',
          hasUpdate: false,
          currentVersion: '2.2.2',
          isDevMode: true,
        },
      })
    );

    const checkAppUpdate = vi.fn().mockResolvedValue({
      status: 'available',
      hasUpdate: true,
      currentVersion: '1.0.0',
      latestVersion: '2.2.2',
      releaseName: 'HappyTool v2.2.2',
      releaseNotes: '- Release build',
      publishedAt: '2026-11-23T00:00:00Z',
      htmlUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.2',
      downloadUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.2/setup.exe',
      assetName: 'HappyTool Tauri_2.2.2_x64-setup.exe',
      assetSize: 15_000_000,
      etag: '"fresh-etag"',
      isDevMode: true,
      isPrerelease: false,
      channel: 'stable',
      isRollback: false,
    });

    (window as any).electronAPI = {
      getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
      checkAppUpdate,
      onUpdateDownloadProgress: vi.fn(() => () => {}),
    };

    const { getByText } = render(
      <AppsHomeView
        apps={createMockApps()}
        onSelectApp={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(checkAppUpdate).toHaveBeenCalledWith(null, 'stable');
      expect(getByText('v1.0.0')).toBeTruthy();
      expect(getByText('v1.0.0 → v2.2.2')).toBeTruthy();
    });
  });

  it('shows BETA badge on prerelease builds, persists stable channel on rollback install, and hides stale rollback pill on dismiss', async () => {
    setUpdateChannel('beta');
    useAppUpdaterStore.getState().resetState();

    const downloadAndInstallUpdate = vi.fn().mockResolvedValue({
      status: 'dev_downloaded',
      installerPath: 'C:\\Temp\\HappyTool_2.2.5-setup.exe',
    });

    (window as any).electronAPI = {
      getAppVersion: vi.fn().mockResolvedValue('2.2.6-beta.1'),
      checkAppUpdate: vi.fn().mockResolvedValue({
        status: 'up_to_date',
        hasUpdate: false,
        currentVersion: '2.2.6-beta.1',
        latestVersion: '2.2.6-beta.1',
        isDevMode: true,
        isPrerelease: true,
        channel: 'beta',
        isRollback: false,
      }),
      checkStableRollback: vi.fn().mockResolvedValue({
        status: 'available',
        hasUpdate: true,
        currentVersion: '2.2.6-beta.1',
        latestVersion: '2.2.5',
        releaseName: 'HappyTool v2.2.5',
        releaseNotes: '- Stable build',
        htmlUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.5',
        downloadUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.5/setup.exe',
        assetName: 'HappyTool Tauri_2.2.5_x64-setup.exe',
        assetSize: 15_000_000,
        isDevMode: true,
        isPrerelease: false,
        channel: 'stable',
        isRollback: true,
      }),
      downloadAndInstallUpdate,
      onUpdateDownloadProgress: vi.fn(() => () => {}),
    };

    const { getByTestId, getByText, queryByText, getByLabelText } = render(
      <AppsHomeView
        apps={createMockApps()}
        onSelectApp={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(getByTestId('apps-home-beta-badge')).toBeTruthy();
      expect(getByText('Beta Channel')).toBeTruthy();
    });

    await act(async () => {
      await useAppUpdaterStore.getState().checkStableRollback();
    });

    expect(getByText('Rollback to Stable')).toBeTruthy();

    // Dismissing a rollback card must NOT leave a stale "Update v2.2.5" pill in header
    fireEvent.click(getByLabelText('Dismiss update notification'));
    expect(queryByText('Update v2.2.5')).toBeNull();

    // Re-open rollback and start install -> must switch stored channel to 'stable' before download
    await act(async () => {
      await useAppUpdaterStore.getState().checkStableRollback();
    });
    fireEvent.click(getByText('Install Stable'));

    await waitFor(() => {
      expect(downloadAndInstallUpdate).toHaveBeenCalledTimes(1);
      expect(getUpdateChannel()).toBe('stable');
      expect(useAppUpdaterStore.getState().channel).toBe('stable');
    });
  });

  it('does not clobber active download state when checkForUpdates is invoked mid-download', async () => {
    const checkAppUpdate = vi.fn().mockResolvedValue({
      status: 'up_to_date',
      hasUpdate: false,
      currentVersion: '2.3.0',
      isDevMode: true,
    });
    (window as any).electronAPI = { checkAppUpdate };

    useAppUpdaterStore.setState({
      status: 'downloading',
      latestVersion: '2.3.1',
      progress: {
        downloadedBytes: 5_000_000,
        totalBytes: 10_000_000,
        percent: 50,
        speedBps: 2_000_000,
        stage: 'downloading',
      },
    });

    await act(async () => {
      await useAppUpdaterStore.getState().checkForUpdates(true);
    });

    expect(checkAppUpdate).not.toHaveBeenCalled();
    expect(useAppUpdaterStore.getState().status).toBe('downloading');
    expect(useAppUpdaterStore.getState().progress?.percent).toBe(50);
  });

  it('displays compact error pill with full diagnostic tooltip on uncached startup check failure', async () => {
    const rawError = 'GitHub API rate limit exceeded. Please try again later.';
    (window as any).electronAPI = {
      getAppVersion: vi.fn().mockResolvedValue('2.3.0'),
      checkAppUpdate: vi.fn().mockRejectedValue(new Error(rawError)),
      onUpdateDownloadProgress: vi.fn(() => () => {}),
    };

    const { getByText, queryByText } = render(
      <AppsHomeView
        apps={createMockApps()}
        onSelectApp={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    await waitFor(() => {
      const label = getByText('Rate limited');
      const button = label.closest('button');
      expect(button?.getAttribute('title')).toBe(`${rawError} (Click to retry)`);
    });
    expect(queryByText(rawError)).toBeNull();
  });

  it('retains cached up-to-date status on background check failure but surfaces error on manual retry', async () => {
    localStorage.setItem(
      'happytool_update_cache_v1',
      JSON.stringify({
        checkedAt: Date.now() - 1000 * 60 * 60, // expired TTL
        etag: '"etag-230"',
        channel: 'stable',
        result: {
          status: 'up_to_date',
          hasUpdate: false,
          currentVersion: '2.3.0',
          latestVersion: '2.3.0',
          isDevMode: false,
          isPrerelease: false,
          channel: 'stable',
          isRollback: false,
        },
      })
    );

    const checkAppUpdate = vi
      .fn()
      .mockRejectedValue(new Error('Network error while checking updates: connection timed out'));

    (window as any).electronAPI = {
      getAppVersion: vi.fn().mockResolvedValue('2.3.0'),
      checkAppUpdate,
      onUpdateDownloadProgress: vi.fn(() => () => {}),
    };

    const { getByText, getByLabelText, queryByText } = render(
      <AppsHomeView
        apps={createMockApps()}
        onSelectApp={vi.fn()}
        onOpenSettings={vi.fn()}
      />
    );

    // Background auto-check fails -> silently restores cached "Up to date" status
    await waitFor(() => {
      expect(checkAppUpdate).toHaveBeenCalledTimes(1);
      expect(getByText('Up to date')).toBeTruthy();
    });
    expect(queryByText('Offline · Retry')).toBeNull();

    // Explicit manual refresh -> surfaces compact error pill with full error in tooltip
    fireEvent.click(getByLabelText('Check for updates'));

    await waitFor(() => {
      expect(checkAppUpdate).toHaveBeenCalledTimes(2);
      expect(getByText('Offline · Retry')).toBeTruthy();
    });
  });
});
