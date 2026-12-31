# 🗺️ HappyTool Tauri Master Map (`APP_MAP.md`)

Welcome to the architectural map of **HappyTool Tauri** (Tauri 2.0 Standalone High-Performance Log Analyzer, 100% ported from `happytool_light`).

---

## 🏗️ 1. High-Level Architecture
- **Frontend**: React 19 + TypeScript + Tailwind CSS + Vite (`index.tsx` -> `utils/tauriBridge.ts` -> `App.tsx` -> `AppsHomeView` [startup] -> `LogExtractor` / `JsonBeautify` / `ScreenshotAnnotator` [all equal `React.lazy` apps via `APPS_REGISTRY`] / `CliApp.tsx`)
- **Apps Launcher**: Startup `AppsHomeView` & `Ctrl+Shift+P` Popover (`components/Apps/AppsHomeView.tsx`, `AppUpdateCard.tsx`, `AppsLauncherModal.tsx`, `AppsLauncherPanel.tsx`, `AppLauncherCard.tsx` + `plugins/appsRegistry.ts`, `stores/useAppUpdaterStore.ts`, `hooks/useAppUpdater.ts`, `utils/appUpdater.ts`, `components/Settings/UpdateSettingsSection.tsx`) — Dock-Rail Hybrid + `0.85s` Glass Clear Sweep, Zero-Blur 60fps, Zero-RAM JS chunk preload on hover (`Log Extractor`, `JSON Beautify`, `Snap Studio` all equal), and GitHub Release Stable/Beta channel one-click updater with emergency Stable rollback.
- **Workers & Engine**: Rust WebAssembly (`happy_filter_bg.wasm`) + 8 Dedicated Web Workers (`workers/`, including `JsonBeautify.worker.ts`) + `SharedArrayBuffer` (COOP/COEP + WebView2 `additionalBrowserArgs`)
- **Desktop Native Core (Tauri 2.0 Rust)**:
  - `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`
  - `src-tauri/src/commands/file_io.rs` (Zero-Copy `tauri::ipc::Response` 50MB Segment Reader with 15s File Handle Pooling, `save_binary_file`, and native `pick_folder`)
  - `src-tauri/src/commands/window_os.rs` (Window State Persistence, Native WebView2 Zoom, Clipboard, Opener, Frameless Controls)
  - `src-tauri/src/commands/settings_cli.rs` (Settings Sync, SDB Command Runner, Headless CLI Mode)
  - `src-tauri/src/commands/stream_engine.rs`, `stream_sdb.rs`, `stream_ssh.rs`, `stream_serial.rs` (Native Rust SDB/SSH/Serial live streaming with `LogBatchEmitter` 20ms batching, `clear_gen: AtomicU64` generation-based uninterrupted live screen clear, UTF-8 streaming decoder, and Socket.IO fallback spawner)
  - `src-tauri/src/commands/updater/` (`mod.rs`, `semver.rs`, `feed.rs`, `win_http.rs`, `installer.rs`, `tests.rs` — GitHub Release Stable/Beta SemVer Updater, Rate-Limit-Free `latest.json` & `beta-channel/beta.json` CDN Cascade with HTTP-404-only legacy `api.github.com` fallback and `tokio::join!` auto-promotion, Windows `.NET HttpClient` Corporate Proxy Fallback, Emergency Stable Rollback, and Windows NSIS/MSI Silent Install & Relaunch)
- **Platform Bridge & Streaming**:
  - `utils/tauriBridge.ts`: 1:1 `window.electronAPI` emulation, synchronous `getZoomFactor()`, `.title-drag` window dragging delegation, and local file path registry.
  - `utils/tauriSocket.ts`: `HybridTauriSocket` bridging port `3003` Socket.IO server (`server/index.cjs`) and Tauri Native IPC/Events.
  - `components/WindowTitleBarControls.tsx`: Top-right `138x32px` frameless window caption controls matching `#0f172a` / `#94a3b8`.
- **CI/CD Automation**:
  - `.github/workflows/release.yml`: GitHub Actions workflow (`main`/`master`/`beta` push + `workflow_dispatch` + `workflow_call`) supporting Stable & Beta Prerelease builds (`--bundles nsis` for beta, `.exe`/`.msi` for stable), SemVer-aware cumulative release notes (`.github/scripts/generate-release-notes.mjs`), and rate-limit-free CDN manifests (`scripts/generate-latest-manifest.mjs` -> `latest.json` & `beta-channel/beta.json`).
  - `.github/workflows/promote-stable.yml`: 1-click GitHub Web workflow to merge optional `beta` into `main`, promote `-beta.N` to Stable SemVer via `scripts/bump-version.mjs`, and trigger `release.yml` via `workflow_call`.
  - `scripts/bump-version.mjs`, `scripts/generate-latest-manifest.mjs`, `scripts/mock-update-server.mjs`: Shebang-free Node 22 Vitest-compatible local CLI helpers for beta bumps (`npm run version:beta`), stable promotion (`npm run version:promote`), CDN manifest generation, and local Mock Update E2E server (`npm run test:update-mock`).

---

## 📂 2. Detailed Sub-Maps

| Map File | Scope & Contents |
| :--- | :--- |
| [**UI_COMPONENTS.md**](./docs/maps/UI_COMPONENTS.md) | `LogExtractor`, `LogSession`, `WindowTitleBarControls`, `LogViewer` (52 files), `LogArchive` (20 files), Modals, Hooks, and Workers. |
| [**BACKEND_SERVICES.md**](./docs/maps/BACKEND_SERVICES.md) | Tauri 2.0 Rust Commands (`src-tauri/src/commands/*`), Frontend Bridge (`utils/tauriBridge.ts`, `utils/tauriSocket.ts`), and Socket.IO Server (`server/index.cjs`). |
| [**STANDARD_GUIDES.md**](./docs/maps/STANDARD_GUIDES.md) | Coding standards, performance rules, and references to `important/` specifications. |
