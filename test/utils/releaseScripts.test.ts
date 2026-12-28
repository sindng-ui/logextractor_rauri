import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  computeNextBetaVersion,
  computePromotedStableVersion,
} from '../../scripts/bump-version.mjs';
import {
  buildLatestManifest,
  normalizeGithubAssetName,
  parseGithubReleaseAssetsJson,
} from '../../scripts/generate-latest-manifest.mjs';
import {
  buildReleaseNotes,
  compareSemverStrings,
  selectPreviousReleaseTag,
} from '../../.github/scripts/generate-release-notes.mjs';

describe('release automation scripts (beta channel & stable promotion)', () => {
  it('computes next beta versions and promoted stable versions accurately', () => {
    expect(computeNextBetaVersion('2.2.5')).toBe('2.2.6-beta.1');
    expect(computeNextBetaVersion('2.2.6-beta.1')).toBe('2.2.6-beta.2');
    expect(computeNextBetaVersion('2.2.6-beta.9')).toBe('2.2.6-beta.10');
    expect(computeNextBetaVersion('2.2.5', 'minor')).toBe('2.3.0-beta.1');
    expect(computeNextBetaVersion('2.2.5', 'major')).toBe('3.0.0-beta.1');

    expect(computePromotedStableVersion('2.2.6-beta.2')).toBe('2.2.6');
    expect(computePromotedStableVersion('2.2.6-beta.2', '2.3.0')).toBe('2.3.0');
    expect(() => computePromotedStableVersion('2.2.5')).toThrow(/already a stable version/i);
    expect(() => computePromotedStableVersion('2.2.6-beta.1', '2.2.6-beta.2')).toThrow(
      /Invalid target stable version/i
    );
  });

  it('selects strictly older stable tag for stable releases and incremental tag for beta releases', () => {
    const tags = [
      'beta-channel',
      'v2.2.4',
      'v2.2.5',
      'v2.2.6-beta.1',
      'v2.2.6-beta.2',
      'v2.2.6-beta.10',
    ];

    // Stable v2.2.6 must compare against v2.2.5 so all beta commits are included
    expect(selectPreviousReleaseTag('2.2.6', tags)).toBe('v2.2.5');
    // Beta v2.2.6-beta.11 compares against v2.2.6-beta.10 (numeric prerelease sort)
    expect(selectPreviousReleaseTag('2.2.6-beta.11', tags)).toBe('v2.2.6-beta.10');
    // First beta v2.2.6-beta.1 compares against v2.2.5
    expect(selectPreviousReleaseTag('2.2.6-beta.1', tags)).toBe('v2.2.5');

    expect(compareSemverStrings('v2.2.6-beta.10', 'v2.2.6-beta.2')).toBeGreaterThan(0);
    expect(compareSemverStrings('v2.2.6', 'v2.2.6-beta.10')).toBeGreaterThan(0);
  });

  it('builds GitHub release notes with Beta vs Stable headers and custom notes', () => {
    const betaNotes = buildReleaseNotes({
      version: '2.2.6-beta.1',
      repo: 'sindng-ui/logextractor_rauri',
      previousTag: 'v2.2.5',
      customNotes: 'Test highlight for Beta 1',
      commits: [
        {
          fullHash: 'abcdef1234567890',
          shortHash: 'abcdef1',
          subject: 'feat(updater): add beta prerelease channel',
          body: '',
        },
      ],
    });
    expect(betaNotes).toContain('## 🧪 HappyTool Tauri Edition v2.2.6-beta.1 (Beta)');
    expect(betaNotes).toContain('Test highlight for Beta 1');
    expect(betaNotes).toContain('v2.2.5...v2.2.6-beta.1');
    expect(betaNotes).toContain('Windows NSIS Installer');

    const stableNotes = buildReleaseNotes({
      version: '2.2.6',
      repo: 'sindng-ui/logextractor_rauri',
      previousTag: 'v2.2.5',
      commits: [
        {
          fullHash: '1234567890abcdef',
          shortHash: '1234567',
          subject: 'fix(updater): finalize stable promotion',
          body: '',
        },
      ],
    });
    expect(stableNotes).toContain('## 🎉 HappyTool Tauri Edition v2.2.6');
    expect(stableNotes).toContain('v2.2.5...v2.2.6');
    expect(stableNotes).toContain('.msi');
  });

  it('generates rate-limit-free CDN manifests for both Stable and Beta releases', () => {
    const betaManifest = buildLatestManifest({
      version: '2.2.6-beta.1',
      repo: 'sindng-ui/logextractor_rauri',
      releaseNotes: '- Beta notes',
      assets: [
        {
          name: 'HappyTool Tauri_2.2.6-beta.1_x64-setup.exe',
          browser_download_url:
            'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.2.6-beta.1/HappyTool%20Tauri_2.2.6-beta.1_x64-setup.exe',
          size: 1024,
        },
      ],
      publishedAt: '2026-12-28T00:00:00Z',
    });
    expect(betaManifest.tag_name).toBe('v2.2.6-beta.1');
    expect(betaManifest.name).toBe('HappyTool v2.2.6-beta.1 (Beta)');
    expect(betaManifest.prerelease).toBe(true);
    expect(betaManifest.draft).toBe(false);

    const stableManifest = buildLatestManifest({
      version: 'v2.2.6',
      repo: 'sindng-ui/logextractor_rauri',
      releaseNotes: '- Stable notes',
      assets: [],
      publishedAt: '2026-12-28T00:00:00Z',
      prerelease: false,
    });
    expect(stableManifest.tag_name).toBe('v2.2.6');
    expect(stableManifest.name).toBe('HappyTool v2.2.6');
    expect(stableManifest.prerelease).toBe(false);
  });

  it('normalizes spaces to dots for GitHub asset names and parses gh release assets JSON', () => {
    expect(normalizeGithubAssetName('HappyTool Tauri_2.3.0_x64-setup.exe')).toBe(
      'HappyTool.Tauri_2.3.0_x64-setup.exe'
    );

    const ghCliJson = JSON.stringify({
      assets: [
        {
          name: 'HappyTool.Tauri_2.3.0_x64_en-US.msi',
          url: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.3.0/HappyTool.Tauri_2.3.0_x64_en-US.msi',
          size: 6594560,
        },
        {
          name: 'HappyTool.Tauri_2.3.0_x64-setup.exe.sig',
          url: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.3.0/sig',
          size: 100,
        },
        {
          name: 'HappyTool.Tauri_2.3.0_x64-setup.exe',
          url: 'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.3.0/HappyTool.Tauri_2.3.0_x64-setup.exe',
          size: 4862662,
        },
      ],
    });

    const parsed = parseGithubReleaseAssetsJson(ghCliJson);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].name).toBe('HappyTool.Tauri_2.3.0_x64-setup.exe');
    expect(parsed[0].browser_download_url).toBe(
      'https://github.com/sindng-ui/logextractor_rauri/releases/download/v2.3.0/HappyTool.Tauri_2.3.0_x64-setup.exe'
    );
    expect(parsed[1].name).toBe('HappyTool.Tauri_2.3.0_x64_en-US.msi');
  });

  it('keeps ESM release scripts shebang-free for Node 22 Vitest SSR compatibility', () => {
    const scriptPaths = [
      'scripts/bump-version.mjs',
      'scripts/generate-latest-manifest.mjs',
      'scripts/mock-update-server.mjs',
      '.github/scripts/generate-release-notes.mjs',
    ];
    for (const relPath of scriptPaths) {
      const fullPath = path.resolve(process.cwd(), relPath);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content.startsWith('#!'), `${relPath} must not start with a shebang`).toBe(false);
    }
  });
});
