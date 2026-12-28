import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ToastProvider } from '../../contexts/ToastContext';
import { UpdateSettingsSection } from '../../components/Settings/UpdateSettingsSection';
import { useAppUpdaterStore } from '../../stores/useAppUpdaterStore';
import { getUpdateChannel, setSkippedVersion } from '../../utils/appUpdater';

const renderSection = () =>
  render(
    <ToastProvider>
      <UpdateSettingsSection />
    </ToastProvider>
  );

describe('UpdateSettingsSection', () => {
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

  it('switches between Stable and Beta channels, persists preference, and checks updates', async () => {
    const checkAppUpdate = vi.fn().mockResolvedValue({
      status: 'available',
      hasUpdate: true,
      currentVersion: '2.2.5',
      latestVersion: '2.2.6-beta.1',
      releaseName: 'HappyTool v2.2.6-beta.1 (Beta)',
      releaseNotes: '- New beta feature',
      htmlUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.6-beta.1',
      downloadUrl:
        'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.6-beta.1/setup.exe',
      assetName: 'HappyTool Tauri_2.2.6-beta.1_x64-setup.exe',
      assetSize: 18_000_000,
      isDevMode: true,
      isPrerelease: true,
      channel: 'beta',
      isRollback: false,
    });

    (window as any).electronAPI = {
      getAppVersion: vi.fn().mockResolvedValue('2.2.5'),
      checkAppUpdate,
      onUpdateDownloadProgress: vi.fn(() => () => {}),
    };

    const { getByText, queryByText } = renderSection();

    // Not running beta -> Rollback button hidden
    expect(queryByText('Rollback to Stable')).toBeNull();

    fireEvent.click(getByText('Beta'));

    await waitFor(() => {
      expect(getUpdateChannel()).toBe('beta');
      expect(checkAppUpdate).toHaveBeenCalledWith(null, 'beta');
      expect(getByText('Beta Update Available')).toBeTruthy();
      expect(getByText('Update to Beta')).toBeTruthy();
    });
  });

  it('shows Rollback to Stable button when running a Beta prerelease and triggers rollback check', async () => {
    const checkStableRollback = vi.fn().mockResolvedValue({
      status: 'available',
      hasUpdate: true,
      currentVersion: '2.2.6-beta.1',
      latestVersion: '2.2.5',
      releaseName: 'HappyTool v2.2.5',
      releaseNotes: '- Verified stable release',
      htmlUrl: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.2.5',
      downloadUrl:
        'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.5/setup.exe',
      assetName: 'HappyTool Tauri_2.2.5_x64-setup.exe',
      assetSize: 16_000_000,
      isDevMode: true,
      isPrerelease: false,
      channel: 'stable',
      isRollback: true,
    });

    (window as any).electronAPI = {
      getAppVersion: vi.fn().mockResolvedValue('2.2.6-beta.1'),
      checkStableRollback,
      onUpdateDownloadProgress: vi.fn(() => () => {}),
    };

    useAppUpdaterStore.setState({
      currentVersion: '2.2.6-beta.1',
      channel: 'beta',
    });

    const { getByTestId, getByText, getAllByText } = renderSection();

    expect(getByTestId('settings-beta-badge')).toBeTruthy();
    fireEvent.click(getByText('Rollback to Stable'));

    await waitFor(() => {
      expect(checkStableRollback).toHaveBeenCalledTimes(1);
      expect(getAllByText('Rollback to Stable').length).toBeGreaterThanOrEqual(2);
      expect(getByText('Install Stable')).toBeTruthy();
    });
  });

  it('clears skipped version when Clear Skip is clicked', () => {
    setSkippedVersion('2.2.6-beta.1');
    useAppUpdaterStore.setState({
      skippedVersion: '2.2.6-beta.1',
      isDismissed: true,
    });

    const { getByText, queryByText } = renderSection();
    expect(getByText('Clear Skip')).toBeTruthy();

    fireEvent.click(getByText('Clear Skip'));
    expect(queryByText('Clear Skip')).toBeNull();
    expect(useAppUpdaterStore.getState().skippedVersion).toBeNull();
  });
});
