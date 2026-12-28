import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function normalizeVersion(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/^[vV]/, '')
    .trim();
}

function parseSemverForSort(raw) {
  const norm = normalizeVersion(raw);
  if (!norm) return null;
  const withoutBuild = norm.split('+')[0] || '';
  const dashIdx = withoutBuild.indexOf('-');
  const coreStr = dashIdx === -1 ? withoutBuild : withoutBuild.slice(0, dashIdx);
  const preStr = dashIdx === -1 ? '' : withoutBuild.slice(dashIdx + 1);
  const nums = coreStr.split('.');
  if (nums.length < 2 || nums.length > 3) return null;
  const major = Number(nums[0]);
  const minor = Number(nums[1]);
  const patch = nums.length === 3 ? Number(nums[2]) : 0;
  if (![major, minor, patch].every((n) => Number.isInteger(n) && n >= 0)) {
    return null;
  }
  if (dashIdx !== -1 && !preStr.trim()) return null;
  const prerelease = preStr
    ? preStr.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    : [];
  return { major, minor, patch, prerelease };
}

export function compareSemverStrings(a, b) {
  const pa = parseSemverForSort(a);
  const pb = parseSemverForSort(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    if (i >= aPre.length) return -1;
    if (i >= bPre.length) return 1;
    const x = aPre[i];
    const y = bPre[i];
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return String(x).localeCompare(String(y));
  }
  return 0;
}

/**
 * Pick the comparison base tag for release notes:
 * - Stable releases compare against the latest strictly older *stable* tag so all
 *   beta iteration commits are included in the final release notes.
 * - Prerelease builds compare against the latest strictly older tag (stable or beta).
 * - Non-SemVer pointer tags (e.g. `beta-channel`) are ignored.
 */
export function selectPreviousReleaseTag(currentVersion, tags = []) {
  const currentNorm = normalizeVersion(currentVersion);
  const currentTag = `v${currentNorm}`;
  const currentIsPrerelease = currentNorm.includes('-');

  const candidates = tags
    .map((t) => String(t || '').trim())
    .filter((t) => {
      if (!t || t === currentTag) return false;
      const norm = normalizeVersion(t);
      if (!parseSemverForSort(norm)) return false;
      if (!currentIsPrerelease && norm.includes('-')) return false;
      return compareSemverStrings(norm, currentNorm) < 0;
    });

  candidates.sort((a, b) => compareSemverStrings(b, a));
  return candidates[0] ?? '';
}

function runGit(args) {
  try {
    return execFileSync('git', ['-c', 'i18n.logOutputEncoding=utf-8', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return '';
  }
}

function getPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf8'));
    return String(pkg.version || '').trim();
  } catch {
    return '';
  }
}

function getRepoSlug() {
  if (process.env.GITHUB_REPOSITORY) {
    return process.env.GITHUB_REPOSITORY.trim();
  }
  const remote = runGit(['remote', 'get-url', 'origin']);
  const match = remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  return match ? match[1] : 'sindng-ui/logextractor_rauri';
}

function findPreviousTag(currentVersion) {
  const rawTags = runGit(['tag', '--list', 'v*']);
  if (!rawTags) return '';

  const tags = rawTags
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);

  return selectPreviousReleaseTag(currentVersion, tags);
}

function parseCommits(rangeSpec) {
  const args = [
    'log',
    ...(rangeSpec ? [rangeSpec] : ['-n', '15']),
    '--no-merges',
    '--format=%H%x1f%h%x1f%s%x1f%b%x1e',
  ];
  const raw = runGit(args);
  if (!raw) return [];

  return raw
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [fullHash = '', shortHash = '', subject = '', body = ''] = entry.split('\x1f');
      return {
        fullHash: fullHash.trim(),
        shortHash: shortHash.trim(),
        subject: subject.trim(),
        body: body.trim(),
      };
    })
    .filter((c) => c.subject.length > 0);
}

function cleanBodyLines(body) {
  if (!body) return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^(Co-authored-by|Signed-off-by|Reviewed-by):/i.test(line)
    )
    .slice(0, 3)
    .map((line) => line.replace(/^[-*+]\s+/, ''));
}

function classifyCommit(subject) {
  const lower = subject.toLowerCase();
  if (/^(feat|add)(\([^)]*\))?[:!]/.test(lower) || /\badd\b/.test(lower)) {
    return 'features';
  }
  if (/^(fix|bug|hotfix)(\([^)]*\))?[:!]/.test(lower) || /\b(fix|issue|bug)\b/.test(lower)) {
    return 'fixes';
  }
  if (/^(perf|refactor|style|opt)(\([^)]*\))?[:!]/.test(lower) || /\b(refactor|perf|optimiz)\b/.test(lower)) {
    return 'improvements';
  }
  return 'changes';
}

function formatCommitLine(commit, repoSlug) {
  const link = repoSlug
    ? `([${commit.shortHash}](https://github.com/${repoSlug}/commit/${commit.fullHash}))`
    : `(${commit.shortHash})`;
  const lines = [`- ${commit.subject} ${link}`];

  const details = cleanBodyLines(commit.body);
  for (const detail of details) {
    lines.push(`  - ${detail}`);
  }
  return lines.join('\n');
}

export function buildReleaseNotes(options = {}) {
  const version = normalizeVersion(
    options.version || process.env.RELEASE_VERSION || getPackageVersion() || '0.0.0'
  );
  const currentTag = `v${version}`;
  const isPrerelease = version.includes('-');
  const repoSlug = options.repo || getRepoSlug();
  const customNotes = String(options.customNotes ?? process.env.CUSTOM_NOTES ?? '').trim();

  const prevTag =
    options.previousTag !== undefined ? options.previousTag : findPreviousTag(version);
  const rangeSpec = prevTag ? `${prevTag}..HEAD` : '';

  let commits = options.commits ?? parseCommits(rangeSpec);
  if (commits.length === 0 && prevTag && !options.commits) {
    commits = parseCommits('');
  }

  const buckets = {
    features: [],
    fixes: [],
    improvements: [],
    changes: [],
  };

  for (const commit of commits) {
    const bucket = classifyCommit(commit.subject);
    buckets[bucket].push(formatCommitLine(commit, repoSlug));
  }

  const sections = [
    { key: 'features', title: '### ✨ Features' },
    { key: 'fixes', title: '### 🐛 Bug Fixes' },
    { key: 'improvements', title: '### ⚡ Performance & Refactoring' },
    { key: 'changes', title: '### 📝 Changes' },
  ];

  const lines = [
    isPrerelease
      ? `## 🧪 HappyTool Tauri Edition v${version} (Beta)`
      : `## 🎉 HappyTool Tauri Edition v${version}`,
    '',
  ];

  if (customNotes) {
    lines.push(customNotes);
    lines.push('');
  }

  let hasSection = false;
  for (const section of sections) {
    const items = buckets[section.key];
    if (items.length > 0) {
      hasSection = true;
      lines.push(section.title);
      lines.push(...items);
      lines.push('');
    }
  }

  if (!hasSection && !customNotes) {
    lines.push('### 📝 Changes');
    lines.push('- Maintenance and build updates.');
    lines.push('');
  }

  lines.push('---');
  if (prevTag && repoSlug) {
    lines.push(
      `**Full Changelog**: [\`${prevTag}...${currentTag}\`](https://github.com/${repoSlug}/compare/${prevTag}...${currentTag})`
    );
  }

  const diffStat =
    options.commits === undefined && prevTag ? runGit(['diff', '--shortstat', `${prevTag}..HEAD`]) : '';
  if (diffStat) {
    lines.push(`**Diff Stat**: ${diffStat}`);
  }

  lines.push(
    isPrerelease
      ? '> Automated Beta Prerelease Build by GitHub Actions · HappyTool Tauri 2.0 · Windows NSIS Installer (`.exe`)'
      : '> Automated Build by GitHub Actions · High-Performance Log Analyzer (Tauri 2.0) · Windows Standalone Installer (`.msi` / `.exe`)'
  );

  return lines.join('\n');
}

function main() {
  const releaseNotes = buildReleaseNotes();

  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    const delimiter = `RELEASE_NOTES_${crypto.randomBytes(8).toString('hex')}`;
    const payload = `body<<${delimiter}\n${releaseNotes}\n${delimiter}\n`;
    fs.appendFileSync(outputPath, payload, 'utf8');
  }

  console.log(releaseNotes);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
