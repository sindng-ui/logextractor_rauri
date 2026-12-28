# 🛠️ HappyTool Tauri v2.3.0 CI 복구 및 업데이터 사내망 안정화 구현 계획서 (2026-12-28)

## 1. 배경 및 원인 분석
- **회사 PC `v2.2.5` Rate Limit 원인**: 구버전 `v2.2.5`는 Rate-Limit-Free CDN(`latest.json`) 없이 비인증 `api.github.com/repos/.../releases/latest`를 직접 호출하며, 사내 공용 NAT/프록시 IP(시간당 60회 제한 공유)의 쿼터가 이미 소진된 상태에서 앱 실행 시 즉시 `HTTP 403 (x-ratelimit-remaining: 0)`이 발생해 `AppsHomeView` 헤더에 `'GitHub API rate limit exceed...'`로 노출됨.
- **`v2.3.0` CI 빌드 실패 원인**: `Release Tauri App` 워크플로우(Node 22 + Vitest 4)에서 `test/utils/releaseScripts.test.ts`가 `SyntaxError: Invalid or unexpected token`으로 실패하여 `v2.3.0` 릴리즈 및 `latest.json` 업로드가 차단됨. 원인은 `scripts/bump-version.mjs` 1번 줄의 `#!/usr/bin/env node` shebang을 Vite `ssrTransform`이 변환 모듈 최상단에 그대로 남겨두어 Node 22의 함수 래퍼에서 문법 에러가 발생한 것.

---

## 2. 단계별 구현 내용

### Step 1: Node 22 Vitest CI `SyntaxError` 수정
- `scripts/bump-version.mjs`, `scripts/mock-update-server.mjs`: 1번 줄 `#!/usr/bin/env node` 제거.
- `test/utils/releaseScripts.test.ts`: `scripts/*.mjs` 및 `.github/scripts/*.mjs`의 `#!` shebang 미포함 회귀 테스트 추가.

### Step 2: Rust 업데이터 비-404 장애 시 불필요한 `api.github.com` 폴백 차단
- `src-tauri/src/commands/updater/feed.rs`:
  - `ManifestFetchOutcome` (`Found` / `NotFound` / `Failed`) 및 `fetch_manifest_for_channel` 도입.
  - `check_stable_cascade_with_urls`, `check_beta_cascade_with_urls` 추출: CDN 매니페스트(`latest.json`, `beta-channel/beta.json`)가 **HTTP 404**일 때만 레거시 `api.github.com`으로 폴백하고, 네트워크·프록시·5xx·파싱 실패 등 비-404 장애에서는 `api.github.com`을 추가 호출하지 않고 즉시 실제 에러 반환.
- `src-tauri/src/commands/updater/tests.rs`:
  - 로컬 `TcpListener` + `AtomicUsize` 카운터 기반 `cascade_only_falls_back_to_api_on_http_404` 테스트 추가.

### Step 3: 프론트엔드 백그라운드 캐시 보존 & 컴팩트 에러 UX (Zero-Blur)
- `utils/appUpdater.ts`: `formatShortUpdaterError()` 추가 및 브라우저 폴백(`checkUpdateViaBrowserFetch`) rate-limit 감지 보강.
- `stores/useAppUpdaterStore.ts`: 백그라운드 자동 체크(`force === false`) 실패 시 동일 버전·채널의 직전 유효 캐시를 조용히 유지하고, 수동 체크(`force === true`) 또는 초기 무캐시 상태 실패 시에만 `status: 'error'` 노출 (`latestVersion: null` 정리로 다운로드 에러 카드 오노출 방지).
- `components/Apps/AppsHomeView.tsx`: Zero-Blur 유지, 차분한 amber 톤 컴팩트 에러 배지(`formatShortUpdaterError`) + 원문 `title` 툴팁 적용.
- `components/Settings/UpdateSettingsSection.tsx`: Action Strip에 체크 실패 요약 및 원문 `title` 툴팁 추가.
- `test/utils/appUpdater.test.ts`, `test/components/AppUpdateCard.test.tsx`: 포맷터, 컴팩트 배지/툴팁, 백그라운드 캐시 보존 vs 수동 체크 에러 노출 테스트 추가.

### Step 4: 문서 · `APP_MAP` 동기화 · 검증 & `v2.3.0` CI 배포
- `APP_MAP.md`, `docs/maps/BACKEND_SERVICES.md`, `docs/maps/UI_COMPONENTS.md`, `important/APP_MAP.md` 업데이트.
- Rust `cargo check` / `cargo test --no-run`, `npx tsc --noEmit`, Vitest 6개 스위트, `npm run build`, CLI 스모크, 900줄·Zero-Blur 점검 결과를 `docs/updater_ci_and_resilience_test_results_2026-12-28.txt`에 기록.
- `package.json` 버전(`2.3.0`) 유지 상태로 `main` 커밋·푸시하여 `v2.3.0` + `latest.json` 자동 배포 트리거 및 CI 실행 확인.
