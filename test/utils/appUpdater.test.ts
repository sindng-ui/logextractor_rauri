import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildMockUpdateResult,
  checkUpdateViaBrowserFetch,
  clearSkippedVersion,
  clearUpdateCache,
  compareSemVer,
  formatBytes,
  formatReleaseDate,
  formatShortUpdaterError,
  getSkippedVersion,
  getUpdateChannel,
  isNewerVersion,
  isPrereleaseVersion,
  normalizeUpdateChannel,
  normalizeVersionLabel,
  parseReleaseNotesLines,
  parseSemVer,
  readUpdateCache,
  setSkippedVersion,
  setUpdateChannel,
  writeUpdateCache,
} from '../../utils/appUpdater';

describe('appUpdater utilities', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses and compares SemVer strings and prerelease markers accurately', () => {
    expect(parseSemVer('v2.2.3')).toEqual({ major: 2, minor: 2, patch: 3, pre: [] });
    expect(parseSemVer('2.3.0-beta.1+build42')).toEqual({
      major: 2,
      minor: 3,
      patch: 0,
      pre: ['beta', '1'],
    });
    expect(parseSemVer('invalid')).toBeNull();
    expect(parseSemVer('beta-channel')).toBeNull();
    expect(parseSemVer('2.2.6-')).toBeNull();

    expect(isNewerVersion('v2.2.3', '2.2.2')).toBe(true);
    expect(isNewerVersion('2.3.0', 'v2.2.9')).toBe(true);
    expect(isNewerVersion('3.0.0', '2.99.99')).toBe(true);
    expect(isNewerVersion('v2.2.2', '2.2.2')).toBe(false);
    expect(isNewerVersion('v2.2.1', '2.2.2')).toBe(false);
    expect(compareSemVer('v2.2.3', 'v2.2.3-rc.1')).toBe(1);
    expect(compareSemVer('v2.2.3-beta.2', 'v2.2.3-beta.1')).toBe(1);
    expect(compareSemVer('v2.2.6', 'v2.2.6-beta.2')).toBe(1);
    expect(normalizeVersionLabel(' V2.4.0 ')).toBe('2.4.0');

    expect(isPrereleaseVersion('2.2.6-beta.1')).toBe(true);
    expect(isPrereleaseVersion('v2.2.6-beta.2')).toBe(true);
    expect(isPrereleaseVersion('2.2.6')).toBe(false);
    expect(isPrereleaseVersion('beta-channel')).toBe(false);
    expect(isPrereleaseVersion(null)).toBe(false);
  });

  it('normalizes and persists update channel preferences cleanly', () => {
    expect(normalizeUpdateChannel(undefined)).toBe('stable');
    expect(normalizeUpdateChannel('BETA')).toBe('beta');
    expect(normalizeUpdateChannel('unknown')).toBe('stable');

    expect(getUpdateChannel()).toBe('stable');
    setUpdateChannel('beta');
    expect(getUpdateChannel()).toBe('beta');
    setUpdateChannel('stable');
    expect(getUpdateChannel()).toBe('stable');
  });

  it('formats byte sizes, release dates, and markdown bullet lines', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10.0 MB');

    expect(formatReleaseDate('2025-01-15T10:00:00Z')).toBe('2025-01-15');
    expect(formatReleaseDate('not-a-date')).toBe('');

    const notes = `
      ## 🎉 HappyTool Tauri Edition v2.2.3
      - **Fast** One-click updater in \`AppsHomeView\`
      * Added \`ETag\` caching
      ---
      - Fixed memory leak
    `;
    expect(parseReleaseNotesLines(notes, 4)).toEqual([
      '🎉 HappyTool Tauri Edition v2.2.3',
      'Fast One-click updater in AppsHomeView',
      'Added ETag caching',
      'Fixed memory leak',
    ]);

    expect(formatShortUpdaterError('GitHub API rate limit exceeded. Please try again later.')).toBe(
      'Rate limited'
    );
    expect(formatShortUpdaterError('Access denied by server or corporate proxy (HTTP 403).')).toBe(
      'Proxy / access blocked'
    );
    expect(formatShortUpdaterError('Network error while checking updates: connection timed out')).toBe(
      'Offline · Retry'
    );
    expect(formatShortUpdaterError('Unexpected JSON parse error')).toBe('Check failed · Retry');
    expect(formatShortUpdaterError('')).toBe('Check updates');
    expect(formatShortUpdaterError(null)).toBe('Check updates');
  });

  it('reads, writes, and clears update cache and skipped version in localStorage', () => {
    expect(readUpdateCache()).toBeNull();
    writeUpdateCache({
      checkedAt: 123456789,
      etag: '"abc"',
      channel: 'beta',
      result: {
        status: 'available',
        hasUpdate: true,
        currentVersion: '2.2.5',
        latestVersion: '2.2.6-beta.1',
        isDevMode: false,
        isPrerelease: true,
        channel: 'beta',
        isRollback: false,
      },
    });
    const cached = readUpdateCache();
    expect(cached?.etag).toBe('"abc"');
    expect(cached?.channel).toBe('beta');
    expect(cached?.result.latestVersion).toBe('2.2.6-beta.1');

    clearUpdateCache();
    expect(readUpdateCache()).toBeNull();

    expect(getSkippedVersion()).toBeNull();
    setSkippedVersion('v2.2.6-beta.1');
    expect(getSkippedVersion()).toBe('2.2.6-beta.1');
    clearSkippedVersion();
    expect(getSkippedVersion()).toBeNull();
  });

  it('builds mock update results for stable, beta, and rollback modes', () => {
    const stableMock = buildMockUpdateResult('2.2.5', 'stable');
    expect(stableMock.isPrerelease).toBe(false);
    expect(stableMock.isRollback).toBe(false);
    expect(stableMock.latestVersion).toBe('9.9.9');

    const betaMock = buildMockUpdateResult('2.2.5', 'beta');
    expect(betaMock.isPrerelease).toBe(true);
    expect(betaMock.isRollback).toBe(false);
    expect(betaMock.latestVersion).toBe('9.9.9-beta.1');

    const rollbackMock = buildMockUpdateResult('2.2.6-beta.1', 'rollback');
    expect(rollbackMock.isPrerelease).toBe(false);
    expect(rollbackMock.isRollback).toBe(true);
    expect(rollbackMock.latestVersion).toBe('2.2.5');
  });

  it('handles browser fallback GitHub API check for stable (200/304/404) and beta list', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ etag: '"etag-1"' }),
      json: async () => ({
        tag_name: 'v2.3.0',
        name: 'HappyTool v2.3.0',
        body: '- New updater',
        html_url: 'https://github.com/sindng-ui/logextractor_rauri/releases/tag/v2.3.0',
        published_at: '2026-11-23T00:00:00Z',
        assets: [
          {
            name: 'HappyTool Tauri_2.3.0_x64_en-US.msi',
            browser_download_url: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.3.0/app.msi',
            size: 1000,
          },
          {
            name: 'HappyTool Tauri_2.3.0_x64-setup.exe',
            browser_download_url: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.3.0/setup.exe',
            size: 2000,
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res1 = await checkUpdateViaBrowserFetch('2.2.2');
    expect(res1.status).toBe('available');
    expect(res1.hasUpdate).toBe(true);
    expect(res1.latestVersion).toBe('2.3.0');
    expect(res1.assetName).toBe('HappyTool Tauri_2.3.0_x64-setup.exe');
    expect(res1.etag).toBe('"etag-1"');
    expect(res1.isPrerelease).toBe(false);

    fetchMock.mockResolvedValueOnce({ ok: false, status: 304, headers: new Headers() });
    const res304 = await checkUpdateViaBrowserFetch('2.2.2', '"etag-1"');
    expect(res304.status).toBe('not_modified');

    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, headers: new Headers() });
    const res404 = await checkUpdateViaBrowserFetch('2.2.2');
    expect(res404.status).toBe('up_to_date');
    expect(res404.hasUpdate).toBe(false);

    // Beta channel list check ignores non-SemVer `beta-channel` pointer and drafts
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => [
        { tag_name: 'beta-channel', draft: false, prerelease: true, assets: [] },
        { tag_name: 'v2.3.0-beta.5', draft: true, prerelease: true, assets: [] },
        {
          tag_name: 'v2.2.6-beta.2',
          name: 'HappyTool v2.2.6-beta.2 (Beta)',
          draft: false,
          prerelease: true,
          assets: [
            {
              name: 'HappyTool Tauri_2.2.6-beta.2_x64-setup.exe',
              browser_download_url:
                'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.6-beta.2/setup.exe',
              size: 5000,
            },
          ],
        },
        { tag_name: 'v2.2.5', draft: false, prerelease: false, assets: [] },
      ],
    });
    const betaRes = await checkUpdateViaBrowserFetch('2.2.5', null, 'beta');
    expect(betaRes.status).toBe('available');
    expect(betaRes.hasUpdate).toBe(true);
    expect(betaRes.latestVersion).toBe('2.2.6-beta.2');
    expect(betaRes.isPrerelease).toBe(true);
    expect(betaRes.channel).toBe('beta');

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: new Headers({ 'x-ratelimit-remaining': '0' }),
    });
    await expect(checkUpdateViaBrowserFetch('2.2.5')).rejects.toThrow(
      /GitHub API rate limit exceeded/i
    );
  });
});
