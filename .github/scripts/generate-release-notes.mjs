import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';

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

function findPreviousTag(currentTag) {
  const rawTags = runGit(['tag', '--sort=-v:refname']);
  if (!rawTags) return '';

  const tags = rawTags
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter((t) => /^v?\d+\.\d+\.\d+/.test(t));

  return tags.find((tag) => tag !== currentTag) || '';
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

function buildReleaseNotes() {
  const version = (process.env.RELEASE_VERSION || getPackageVersion() || '0.0.0').replace(/^v/, '');
  const currentTag = `v${version}`;
  const repoSlug = getRepoSlug();

  const prevTag = findPreviousTag(currentTag);
  const rangeSpec = prevTag ? `${prevTag}..HEAD` : '';

  let commits = parseCommits(rangeSpec);
  if (commits.length === 0 && prevTag) {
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

  const lines = [`## 🎉 HappyTool Tauri Edition v${version}`, ''];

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

  if (!hasSection) {
    lines.push('### 📝 Changes');
    lines.push('- Maintenance and build updates.');
    lines.push('');
  }

  lines.push('---');
  if (prevTag && repoSlug) {
    lines.push(`**Full Changelog**: [\`${prevTag}...${currentTag}\`](https://github.com/${repoSlug}/compare/${prevTag}...${currentTag})`);
  }

  const diffStat = prevTag ? runGit(['diff', '--shortstat', `${prevTag}..HEAD`]) : '';
  if (diffStat) {
    lines.push(`**Diff Stat**: ${diffStat}`);
  }

  lines.push('> Automated Build by GitHub Actions · High-Performance Log Analyzer (Tauri 2.0) · Windows Standalone Installer (`.msi` / `.exe`)');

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

main();
