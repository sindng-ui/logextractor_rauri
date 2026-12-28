export const GITHUB_REPO_OWNER = 'sindng-ui';
export const GITHUB_REPO_NAME = 'logextractor_rauri';
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;
const GITHUB_LATEST_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
const GITHUB_RELEASES_LIST_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases?per_page=10`;

export const UPDATE_CACHE_KEY = 'happytool_update_cache_v1';
export const SKIPPED_VERSION_KEY = 'happytool_skipped_update_version_v1';
export const UPDATE_CHANNEL_KEY = 'happytool_update_channel_v1';
export const UPDATE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

export interface CachedUpdateInfo {
  checkedAt: number;
  etag?: string | null;
  channel?: AppUpdateChannel;
  result: AppUpdateCheckResult;
}

interface ParsedSemVer {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
}

export function parseSemVer(raw: string): ParsedSemVer | null {
  const trimmed = raw.trim().replace(/^[vV]/, '');
  if (!trimmed) return null;
  const withoutBuild = trimmed.split('+')[0] ?? '';
  const dashIdx = withoutBuild.indexOf('-');
  const core = dashIdx >= 0 ? withoutBuild.slice(0, dashIdx) : withoutBuild;
  const preStr = dashIdx >= 0 ? withoutBuild.slice(dashIdx + 1) : '';

  const parts = core.split('.');
  if (parts.length < 2 || parts.length > 3) return null;

  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isFinite(n))) return null;

  if (dashIdx >= 0 && !preStr.trim()) return null;

  const pre = preStr
    ? preStr
        .split('.')
        .map((id) => id.trim())
        .filter(Boolean)
    : [];

  return {
    major: nums[0] ?? 0,
    minor: nums[1] ?? 0,
    patch: nums[2] ?? 0,
    pre,
  };
}

export function compareSemVer(aRaw: string, bRaw: string): number {
  const a = parseSemVer(aRaw);
  const b = parseSemVer(bRaw);
  if (!a || !b) return 0;

  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;

  if (a.pre.length === 0 && b.pre.length === 0) return 0;
  if (a.pre.length === 0) return 1;
  if (b.pre.length === 0) return -1;

  const len = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < len; i++) {
    const left = a.pre[i];
    const right = b.pre[i];
    const leftNum = /^\d+$/.test(left);
    const rightNum = /^\d+$/.test(right);
    if (leftNum && rightNum) {
      const diff = Number(left) - Number(right);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (leftNum !== rightNum) {
      return leftNum ? -1 : 1;
    } else if (left !== right) {
      return left > right ? 1 : -1;
    }
  }
  if (a.pre.length === b.pre.length) return 0;
  return a.pre.length > b.pre.length ? 1 : -1;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareSemVer(latest, current) > 0;
}

export function isPrereleaseVersion(raw?: string | null): boolean {
  if (!raw) return false;
  const parsed = parseSemVer(raw);
  return Boolean(parsed && parsed.pre.length > 0);
}

export function normalizeVersionLabel(version?: string | null): string {
  if (!version) return '';
  return version.trim().replace(/^[vV]/, '');
}

export function normalizeUpdateChannel(raw: unknown): AppUpdateChannel {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'beta'
    ? 'beta'
    : 'stable';
}

export function getUpdateChannel(): AppUpdateChannel {
  try {
    return normalizeUpdateChannel(localStorage.getItem(UPDATE_CHANNEL_KEY));
  } catch {
    return 'stable';
  }
}

export function setUpdateChannel(channel: AppUpdateChannel): void {
  try {
    localStorage.setItem(UPDATE_CHANNEL_KEY, normalizeUpdateChannel(channel));
  } catch {
    // ignore storage errors
  }
}

export function formatBytes(bytes?: number | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatReleaseDate(isoDate?: string | null): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 14) return `${diffDays}d ago`;
  return date.toISOString().slice(0, 10);
}

/**
 * Formats verbose network/proxy/GitHub updater errors into a short, non-truncating pill label.
 * Full diagnostic details remain available in tooltip `title` attributes and Settings toasts.
 */
export function formatShortUpdaterError(error?: string | null): string {
  const raw = (error ?? '').trim();
  if (!raw) return 'Check updates';
  if (/rate\s*limit|http\s*429|\b429\b/i.test(raw)) {
    return 'Rate limited';
  }
  if (/proxy|access\s*denied|http\s*40[37]|\b40[37]\b/i.test(raw)) {
    return 'Proxy / access blocked';
  }
  if (/network|timed?\s*out|timeout|dns|connect|offline|failed\s+to\s+fetch/i.test(raw)) {
    return 'Offline · Retry';
  }
  return 'Check failed · Retry';
}

/**
 * Extracts concise plain-text bullet points from a GitHub Release markdown body.
 */
export function parseReleaseNotesLines(body?: string | null, maxLines = 6): string[] {
  if (!body) return [];
  const lines = body
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .trim()
    )
    .filter((line) => line.length > 0 && !/^[-_=]{3,}$/.test(line));

  return lines.slice(0, maxLines);
}

export function readUpdateCache(): CachedUpdateInfo | null {
  try {
    const raw = localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUpdateInfo;
    if (!parsed || typeof parsed.checkedAt !== 'number' || !parsed.result) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeUpdateCache(info: CachedUpdateInfo): void {
  try {
    localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify(info));
  } catch {
    // ignore storage quota errors
  }
}

export function clearUpdateCache(): void {
  try {
    localStorage.removeItem(UPDATE_CACHE_KEY);
  } catch {
    // ignore
  }
}

export function getSkippedVersion(): string | null {
  try {
    const val = localStorage.getItem(SKIPPED_VERSION_KEY);
    return val ? normalizeVersionLabel(val) : null;
  } catch {
    return null;
  }
}

export function setSkippedVersion(version: string): void {
  try {
    localStorage.setItem(SKIPPED_VERSION_KEY, normalizeVersionLabel(version));
  } catch {
    // ignore
  }
}

export function clearSkippedVersion(): void {
  try {
    localStorage.removeItem(SKIPPED_VERSION_KEY);
  } catch {
    // ignore
  }
}

export function buildMockUpdateResult(
  currentVersion = '2.2.5',
  mode: 'stable' | 'beta' | 'rollback' = 'stable'
): AppUpdateCheckResult {
  const normCurrent = normalizeVersionLabel(currentVersion) || '2.2.5';
  const isRollback = mode === 'rollback';
  const isBeta = mode === 'beta';
  const latestVersion = isRollback ? '2.2.5' : isBeta ? '9.9.9-beta.1' : '9.9.9';
  const assetName = `HappyTool Tauri_${latestVersion}_x64-setup.exe`;

  return {
    status: 'available',
    hasUpdate: true,
    currentVersion: isRollback && !isPrereleaseVersion(normCurrent) ? '2.2.6-beta.1' : normCurrent,
    latestVersion,
    releaseName: isRollback
      ? `HappyTool v${latestVersion} (Stable Rollback Preview)`
      : isBeta
      ? `HappyTool v${latestVersion} (Beta Preview)`
      : `HappyTool v${latestVersion} (Preview)`,
    releaseNotes: isRollback
      ? [
          `## Stable Release v${latestVersion}`,
          '- Safely reverts from the current Beta prerelease to the latest verified Stable build.',
          '- Automatically switches your update channel back to Stable.',
        ].join('\n')
      : isBeta
      ? [
          `## HappyTool v${latestVersion} (Beta)`,
          '- Beta prerelease preview delivered via rate-limit-free `beta-channel/beta.json`.',
          '- Automatically upgrades to Stable once the official release is promoted.',
        ].join('\n')
      : [
          `## HappyTool v${latestVersion}`,
          '- Rate-limit-free GitHub Releases CDN manifest (`latest.json`) with corporate proxy fallback.',
          '- One-click NSIS silent installer download and relaunch.',
        ].join('\n'),
    publishedAt: new Date().toISOString(),
    htmlUrl: `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/tag/v${latestVersion}`,
    downloadUrl: `http://127.0.0.1:18420/assets/${encodeURIComponent(assetName)}`,
    assetName,
    assetSize: 24 * 1024 * 1024,
    etag: null,
    isDevMode: true,
    isPrerelease: isBeta,
    channel: isBeta ? 'beta' : 'stable',
    isRollback,
  };
}

interface RawGitHubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name: string; browser_download_url: string; size: number }[];
}

function mapRawReleaseToResult(
  data: RawGitHubRelease,
  currentVersion: string,
  channel: AppUpdateChannel,
  etag: string | null
): AppUpdateCheckResult {
  const latestVersion = normalizeVersionLabel(data.tag_name ?? '');
  const isPrerelease = Boolean(data.prerelease) || isPrereleaseVersion(latestVersion);
  const eligible = channel === 'beta' ? !data.draft : !data.draft && !isPrerelease;
  const hasUpdate = eligible && Boolean(latestVersion) && isNewerVersion(latestVersion, currentVersion);
  const assets = Array.isArray(data.assets) ? data.assets : [];
  const preferredAsset =
    assets.find((a) => a.name.toLowerCase().endsWith('.exe') && a.name.toLowerCase().includes('setup')) ||
    assets.find((a) => a.name.toLowerCase().endsWith('.exe')) ||
    assets.find((a) => a.name.toLowerCase().endsWith('.msi'));

  return {
    status: hasUpdate ? 'available' : 'up_to_date',
    hasUpdate,
    currentVersion,
    latestVersion: latestVersion || null,
    releaseName: data.name ?? null,
    releaseNotes: data.body ?? null,
    publishedAt: data.published_at ?? null,
    htmlUrl: data.html_url ?? GITHUB_RELEASES_PAGE_URL,
    downloadUrl: preferredAsset?.browser_download_url ?? null,
    assetName: preferredAsset?.name ?? null,
    assetSize: preferredAsset?.size ?? null,
    etag,
    isDevMode: true,
    isPrerelease,
    channel,
    isRollback: false,
  };
}

/**
 * Browser-only fallback check when running Vite without Tauri runtime.
 */
export async function checkUpdateViaBrowserFetch(
  currentVersion: string,
  etag?: string | null,
  channel: AppUpdateChannel = 'stable'
): Promise<AppUpdateCheckResult> {
  const normalizedChannel = normalizeUpdateChannel(channel);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };

  if (normalizedChannel === 'beta') {
    const res = await fetch(GITHUB_RELEASES_LIST_API_URL, { headers });
    if (res.status === 404) {
      return {
        status: 'up_to_date',
        hasUpdate: false,
        currentVersion,
        isDevMode: true,
        isPrerelease: false,
        channel: 'beta',
        isRollback: false,
      };
    }
    if (!res.ok) {
      if (
        (res.status === 403 || res.status === 429) &&
        res.headers.get('x-ratelimit-remaining') === '0'
      ) {
        throw new Error('GitHub API rate limit exceeded. Please try again later.');
      }
      throw new Error(`GitHub API returned HTTP ${res.status}`);
    }
    const list = (await res.json()) as RawGitHubRelease[];
    const valid = (Array.isArray(list) ? list : []).filter(
      (r) => !r.draft && Boolean(r.tag_name) && parseSemVer(r.tag_name!) !== null
    );
    valid.sort((a, b) => compareSemVer(b.tag_name ?? '', a.tag_name ?? ''));
    const best = valid[0];
    if (!best) {
      return {
        status: 'up_to_date',
        hasUpdate: false,
        currentVersion,
        isDevMode: true,
        isPrerelease: false,
        channel: 'beta',
        isRollback: false,
      };
    }
    return mapRawReleaseToResult(best, currentVersion, 'beta', null);
  }

  if (etag) {
    headers['If-None-Match'] = etag;
  }

  const res = await fetch(GITHUB_LATEST_API_URL, { headers });
  if (res.status === 304) {
    return {
      status: 'not_modified',
      hasUpdate: false,
      currentVersion,
      etag,
      isDevMode: true,
      isPrerelease: false,
      channel: 'stable',
      isRollback: false,
    };
  }
  if (res.status === 404) {
    return {
      status: 'up_to_date',
      hasUpdate: false,
      currentVersion,
      isDevMode: true,
      isPrerelease: false,
      channel: 'stable',
      isRollback: false,
    };
  }
  if (!res.ok) {
    if (
      (res.status === 403 || res.status === 429) &&
      res.headers.get('x-ratelimit-remaining') === '0'
    ) {
      throw new Error('GitHub API rate limit exceeded. Please try again later.');
    }
    throw new Error(`GitHub API returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as RawGitHubRelease;
  return mapRawReleaseToResult(data, currentVersion, 'stable', res.headers.get('etag'));
}
