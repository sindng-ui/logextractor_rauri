#!/usr/bin/env node
/**
 * Local Mock GitHub Releases Server for E2E testing of HappyTool Tauri auto-updater
 * (Stable + Beta + Rollback).
 *
 * Usage:
 *   npm run test:update-mock
 *   node scripts/mock-update-server.mjs --port=18420 --version=9.9.9 --size-mb=3
 *   node scripts/mock-update-server.mjs --version=9.9.9-beta.1 --prerelease --stable-version=2.2.5
 *   node scripts/mock-update-server.mjs --version=2.2.5              # Test "already up-to-date"
 *   node scripts/mock-update-server.mjs --fail-download              # Test download failure
 *   node scripts/mock-update-server.mjs --status=404                 # Test API error handling
 */

import http from 'node:http';

const args = new Map();
for (const raw of process.argv.slice(2)) {
  if (raw.startsWith('--')) {
    const [k, v] = raw.slice(2).split('=');
    args.set(k, v ?? 'true');
  }
}

const port = Number(args.get('port') ?? 18420);
const rawVersion = (args.get('version') ?? '9.9.9').replace(/^v/i, '');
const isBetaMode = args.get('prerelease') === 'true' || rawVersion.includes('-');
const betaVersion = isBetaMode ? rawVersion : `${rawVersion}-beta.1`;
const stableVersion = (
  args.get('stable-version') ?? (isBetaMode ? '2.2.5' : rawVersion)
).replace(/^v/i, '');
const sizeMb = Math.max(0.2, Number(args.get('size-mb') ?? 3));
const failDownload = args.get('fail-download') === 'true';
const apiStatus = Number(args.get('status') ?? 200);
const totalBytes = Math.round(sizeMb * 1024 * 1024);

function buildPayload(ver, prerelease) {
  const assetName = `HappyTool Tauri_${ver}_x64-setup.exe`;
  return {
    tag_name: `v${ver}`,
    name: prerelease
      ? `HappyTool v${ver} (Beta Mock Release)`
      : `HappyTool v${ver} (Local Mock Release)`,
    published_at: new Date().toISOString(),
    html_url: prerelease
      ? `https://github.com/sindng-ui/logextractor_rauri/releases/tag/v${ver}`
      : 'https://github.com/sindng-ui/logextractor_rauri/releases/latest',
    draft: false,
    prerelease,
    body: [
      `## HappyTool Tauri Edition v${ver}${prerelease ? ' (Beta)' : ''}`,
      '',
      prerelease
        ? '- **Beta Prerelease**: Verify new features before promoting to Stable.'
        : '- **Stable Release**: Official verified release with rate-limit-free CDN manifest.',
      '- **One-Click Updater**: Streams installer with progress and NSIS silent relaunch.',
      '- **Emergency Rollback**: Beta builds can revert to latest Stable in 1 click.',
    ].join('\n'),
    assets: [
      {
        name: assetName,
        browser_download_url: `http://127.0.0.1:${port}/assets/${encodeURIComponent(assetName)}`,
        size: totalBytes,
      },
    ],
  };
}

const stablePayload = buildPayload(stableVersion, false);
const betaPayload = buildPayload(betaVersion, true);

const server = http.createServer((req, res) => {
  const url = req.url ?? '/';
  console.log(`[mock-update] ${req.method} ${url}`);

  if (
    url === '/latest' ||
    url === '/latest.json' ||
    url === '/releases/latest' ||
    url === '/beta' ||
    url === '/beta.json'
  ) {
    if (apiStatus !== 200) {
      res.writeHead(apiStatus, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `Simulated HTTP ${apiStatus}` }));
      return;
    }
    const payload = url === '/beta' || url === '/beta.json' ? betaPayload : stablePayload;
    const body = JSON.stringify(payload, null, 2);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
    return;
  }

  if (url.startsWith('/assets/')) {
    if (failDownload) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Simulated download failure');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': totalBytes,
    });

    const slices = 25;
    const chunkSize = Math.ceil(totalBytes / slices);
    let sent = 0;

    const timer = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(timer);
        return;
      }
      const remaining = totalBytes - sent;
      if (remaining <= 0) {
        clearInterval(timer);
        res.end();
        console.log(`[mock-update] Completed streaming ${totalBytes} bytes`);
        return;
      }
      const size = Math.min(chunkSize, remaining);
      const buf = Buffer.alloc(size, 0x48);
      res.write(buf);
      sent += size;
    }, 70);

    req.on('close', () => clearInterval(timer));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found. Try GET /latest or GET /beta');
});

server.listen(port, '127.0.0.1', () => {
  console.log('==========================================================');
  console.log(` HappyTool Mock Update Server on http://127.0.0.1:${port}`);
  console.log(` Stable Feed  : http://127.0.0.1:${port}/latest (v${stableVersion})`);
  console.log(` Beta Feed    : http://127.0.0.1:${port}/beta   (v${betaVersion})`);
  console.log(` Asset Stream : ${sizeMb} MB, API status=${apiStatus}, fail=${failDownload}`);
  console.log('==========================================================');
  console.log('PowerShell — Stable test:');
  console.log(
    `  $env:HAPPYTOOL_UPDATE_FEED_URL="http://127.0.0.1:${port}/latest"; $env:HAPPYTOOL_UPDATE_DRY_RUN="1"; npm run tauri:dev`
  );
  console.log('PowerShell — Beta channel test:');
  console.log(
    `  $env:HAPPYTOOL_UPDATE_FEED_URL="http://127.0.0.1:${port}/latest"; $env:HAPPYTOOL_UPDATE_BETA_FEED_URL="http://127.0.0.1:${port}/beta"; $env:HAPPYTOOL_UPDATE_DRY_RUN="1"; npm run tauri:dev`
  );
  console.log('PowerShell — Beta rollback to Stable test:');
  console.log(
    `  $env:HAPPYTOOL_CURRENT_VERSION_OVERRIDE="${betaVersion}"; $env:HAPPYTOOL_UPDATE_FEED_URL="http://127.0.0.1:${port}/latest"; $env:HAPPYTOOL_UPDATE_DRY_RUN="1"; npm run tauri:dev`
  );
});
