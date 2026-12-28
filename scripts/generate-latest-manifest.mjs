/**
 * Generate Rate-Limit-Free `latest.json` / `beta.json` release manifest from built Windows installers
 * or directly from GitHub Release asset metadata (`gh release view --json assets`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * GitHub Releases normalizes spaces in uploaded asset filenames to dots
 * (e.g., `HappyTool Tauri_2.3.0_x64-setup.exe` -> `HappyTool.Tauri_2.3.0_x64-setup.exe`).
 */
export function normalizeGithubAssetName(name) {
  return String(name || '')
    .trim()
    .replace(/\s+/g, '.');
}

function sortInstallerAssets(assets) {
  return [...assets].sort((a, b) => {
    const aExe = a.name.toLowerCase().endsWith('.exe') ? 0 : 1;
    const bExe = b.name.toLowerCase().endsWith('.exe') ? 0 : 1;
    if (aExe !== bExe) return aExe - bExe;
    return a.name.localeCompare(b.name);
  });
}

function isInstallerFilename(name) {
  const lower = String(name || '').toLowerCase();
  return (
    (lower.endsWith('.exe') || lower.endsWith('.msi')) &&
    !lower.endsWith('.sig') &&
    !lower.endsWith('.sha256')
  );
}

/**
 * Parse exact uploaded asset metadata from `gh release view <tag> --json assets`
 * (or GitHub REST API release assets JSON) so manifest URLs match GitHub 1:1.
 */
export function parseGithubReleaseAssetsJson(rawText) {
  if (!rawText || !String(rawText).trim()) return [];
  try {
    const parsed = JSON.parse(String(rawText));
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.assets)
      ? parsed.assets
      : [];

    const filtered = list
      .filter((a) => a && isInstallerFilename(a.name) && (a.browser_download_url || a.url))
      .map((a) => ({
        name: String(a.name).trim(),
        browser_download_url: String(a.browser_download_url || a.url).trim(),
        size: Number(a.size || 0),
      }));

    return sortInstallerAssets(filtered);
  } catch {
    return [];
  }
}

/**
 * Recursively collect Windows installer files (.exe / .msi) under a Tauri bundle directory.
 */
export function collectInstallerAssets(bundleDir, repo, tagName) {
  if (!bundleDir || !fs.existsSync(bundleDir)) return [];
  const results = [];

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (isInstallerFilename(entry.name)) {
        const stat = fs.statSync(full);
        const ghName = normalizeGithubAssetName(entry.name);
        results.push({
          name: ghName,
          browser_download_url: `https://github.com/${repo}/releases/download/${encodeURIComponent(
            tagName
          )}/${encodeURIComponent(ghName)}`,
          size: stat.size,
        });
      }
    }
  };

  walk(bundleDir);
  return sortInstallerAssets(results);
}

/**
 * Build a GitHubRelease-compatible static manifest (`latest.json` or `beta.json`) served from
 * GitHub Release Assets CDN with zero API rate limits.
 */
export function buildLatestManifest({
  version,
  repo = 'sindng-ui/logextractor_rauri',
  releaseNotes = '',
  assets = [],
  publishedAt = new Date().toISOString(),
  prerelease,
}) {
  const cleanVer = String(version || '')
    .trim()
    .replace(/^v/i, '');
  const tagName = `v${cleanVer}`;
  const isPrerelease =
    prerelease !== undefined ? Boolean(prerelease) : cleanVer.includes('-');
  return {
    tag_name: tagName,
    name: isPrerelease ? `HappyTool ${tagName} (Beta)` : `HappyTool ${tagName}`,
    body: String(releaseNotes || '').trim(),
    html_url: `https://github.com/${repo}/releases/tag/${tagName}`,
    published_at: publishedAt,
    draft: false,
    prerelease: isPrerelease,
    assets,
  };
}

function parseCliArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq === -1) {
      out[arg.slice(2)] = 'true';
    } else {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
    }
  }
  return out;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const version = args.version || '';
  const repo = args.repo || 'sindng-ui/logextractor_rauri';
  const bundleDir = args['bundle-dir'] || 'src-tauri/target/release/bundle';
  const assetsJsonPath = args['assets-json'] || '';
  const outPath = args.out || 'latest.json';

  if (!version) {
    console.error('Missing --version=<semver>');
    process.exit(1);
  }

  const tagName = `v${version.replace(/^v/i, '')}`;
  let notes = process.env.RELEASE_NOTES_BODY || '';
  if (!notes && args['notes-file'] && fs.existsSync(args['notes-file'])) {
    notes = fs.readFileSync(args['notes-file'], 'utf8');
  }

  const prereleaseArg = args.prerelease;
  const explicitPrerelease =
    prereleaseArg === 'true'
      ? true
      : prereleaseArg === 'false'
      ? false
      : undefined;

  let assets = [];
  if (assetsJsonPath && fs.existsSync(assetsJsonPath)) {
    assets = parseGithubReleaseAssetsJson(fs.readFileSync(assetsJsonPath, 'utf8'));
  }
  if (assets.length === 0) {
    assets = collectInstallerAssets(bundleDir, repo, tagName);
  }

  const manifest = buildLatestManifest({
    version,
    repo,
    releaseNotes: notes,
    assets,
    prerelease: explicitPrerelease,
  });

  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `Generated ${outPath} for ${manifest.tag_name} with ${assets.length} installer asset(s).`
  );
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
