# 🧪 HappyTool Tauri 베타 프리릴리즈 채널 & 정식 버전 승격 구현 계획서 (2026-12-28)

## 1. 배경 및 목표
`jjdr` 프로젝트에 구축된 **Prerelease 기반 베타 테스트 → 실사용 검증 → 정식 승격** 파이프라인을 확인하고, 이를 `happytool_tauri` (`sindng-ui/logextractor_rauri`, 현재 `v2.2.5`) 아키텍처에 맞게 최적화하여 적용합니다.

### 핵심 목표
1. **정식 사용자 100% 격리**: 기본 업데이트 채널은 `stable`이며, `vX.Y.Z-beta.N` 프리릴리즈를 배포해도 정식 채널 사용자에게는 전혀 노출되지 않습니다.
2. **베타 먼저 써보기 (`beta` 채널)**: 테스트 PC에서 `Beta` 채널을 켜면 Rate-Limit-Free CDN 피드(`beta-channel/beta.json`)로 베타 프리릴리즈를 1클릭 자동 업데이트 받아 실사용 검증할 수 있습니다.
3. **비상 1클릭 정식 복귀(Rollback)**: 베타 빌드 사용 중 치명적 문제가 생기면 설정에서 1클릭으로 최신 정식 버전으로 안전하게 다운그레이드 복귀하며, 채널도 자동으로 `stable`로 되돌립니다.
4. **간편한 정식 버전 승격**: 검증이 끝나면 로컬 1명령(`npm run version:promote`) 또는 GitHub 웹 1클릭(`Promote Beta to Stable`)으로 정식 버전(`vX.Y.Z`)을 빌드·배포합니다. 이때 베타 빌드 간 누적 커밋이 정식 릴리즈 노트에 자동 합산되며, 베타 채널 PC도 SemVer 비교(`2.2.6 > 2.2.6-beta.2`)로 정식 버전을 자동 수신합니다.

---

## 2. `jjdr` 베타 릴리즈 구조 분석 & `happytool_tauri` 맞춤 개선 제안

### 2.1 `jjdr` 분석 요약 (검증 완료된 핵심 패턴)
| 영역 | `jjdr` 구현 방식 | `happytool_tauri` 적용 및 보완 포인트 |
| :--- | :--- | :--- |
| **버전 규칙** | `0.9.0 → 0.9.1-beta.1 → 0.9.1-beta.2 → 0.9.1` | `2.2.5 → 2.2.6-beta.1 → 2.2.6-beta.2 → 2.2.6` 동일 적용 |
| **브랜치 정책** | `main`, `master`, `beta` push 지원 + `beta` 브랜치 정식 배포 CI 차단 | 동일 적용 (`happytool_tauri` 기본 브랜치 `main` + `beta` 대응) |
| **Windows 번들** | 베타는 `--bundles nsis` (`.exe` 전용), 정식은 `.exe` + `.msi` 전체 빌드 | **필수 적용**: WiX `.msi`는 `-beta.1` 프리릴리즈 문자열을 거부하거나 3자리로 잘라 업그레이드 충돌 유발 |
| **업데이트 피드** | `latest.json` & `beta-channel/beta.json` CDN(Rate Limit 0) + `tokio::join!` 병렬 비교 + `win_http.rs` 사내 프록시 폴백 | **핵심 보완**: 현재 `happytool_tauri`는 `api.github.com`만 직접 호출(60회/시간 제한). CDN 1순위 + 기존 `api.github.com` 폴백(기존 `v2.2.5` 하위 호환) + `win_http.rs` 사내 프록시 폴백까지 함께 적용 |
| **릴리즈 노트** | 정식 버전은 직전 **정식 태그**부터 전체 커밋 집계, `beta-channel` 비-SemVer 태그 무시 | 기존 `.github/scripts/generate-release-notes.mjs`의 단순 태그 정렬을 SemVer 기반 `selectPreviousReleaseTag`로 업그레이드 |
| **정식 승격** | 로컬 `scripts/bump-version.mjs` + GitHub 웹 `promote-stable.yml` (`workflow_call`, PAT 불필요) | 동일 적용 (`TARGET_VERSION` 환경변수 안전 전달 포함) |
| **감사 수정 6건 선반영** | ① `beta-channel` 비-SemVer 태그 필터링 ② 900줄 미만 모듈화 ③ Rollback 닫은 뒤 구형 업데이트 필 차단 ④ 단조 증가 `checkSeq` 레이스 가드 ⑤ Rollback 설치 직전 `stable` 자동 영속화 ⑥ `promote-stable.yml` env 안전 전달 | **1차 구현부터 6건 모두 기본 내장** |

### 2.2 구현 전 추가/개선 아이디어 제안
1. **`tauri.conf.json` 버전 SSOT 통합 (`"version": "../package.json"`)**
   - 현재 `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` 3곳에 버전이 분산되어 있고 `vite.config.ts` 폴백도 `'1.5.5'`로 오래되어 있습니다.
   - `jjdr`처럼 `tauri.conf.json`의 `version`을 `"../package.json"`으로 변경하고 `vite.config.ts`도 `package.json`을 직접 읽도록 하면, `npm run version:beta` 시 `package.json` 1곳만 바꿔도 로컬·CI·빌드 전체 버전이 일치하고 `Cargo.lock` 불필요한 변경 및 Rust 캐시 무효화도 방지됩니다.
2. **기존 `updater.rs`(768줄) 사전 모듈 분리 (900줄 규칙 준수)**
   - 현재 [updater.rs](file:///k:/Antigravity_Projects/gitbase/happytool_tauri/src-tauri/src/commands/updater.rs)가 이미 **768줄**이라 베타/CDN/롤백/프록시/테스트를 추가하면 즉시 900줄을 초과합니다.
   - 처음부터 `src-tauri/src/commands/updater/` 디렉터리(`mod.rs`, `semver.rs`, `feed.rs`, `win_http.rs`, `installer.rs`, `tests.rs`)로 분리해 모든 파일을 400줄 이하로 유지합니다.
3. **`AppsHomeView` + `SettingsModal` 연동 초경량 공유 스토어 (`stores/useAppUpdaterStore.ts`)**
   - 현재 `useAppUpdater`는 `AppsHomeView`에만 묶여 있어 `LogExtractor`/`JsonBeautify`/`SnapStudio` 작업 중 `Ctrl+,`로 설정을 열면 채널 변경이나 정식 복귀(Rollback)를 실행할 수 없습니다.
   - 이미 설치된 `zustand`로 초경량 `useAppUpdaterStore`를 두면 타 앱은 구독하지 않아 **성능/리렌더링 영향 0%**이며, `AppsHomeView`와 `SettingsModal` 어디서든 채널 전환·수동 확인·비상 정식 복귀·다운로드 진행률이 즉시 동기화됩니다.
4. **7일 경과 계획 문서 정리 (프로젝트 규칙 준수)**
   - `docs/sdb_live_clear_fix_plan.md`(2026-12-16 작성, 12일 경과)를 구현 시 `docs/history/`로 함께 이동 정리합니다.

---

## 3. 전체 아키텍처 흐름

```mermaid
flowchart LR
    Dev["집 PC: npm run version:beta"] --> Push["git push (main 또는 beta)"]
    Push --> BetaCI["release.yml (prerelease + NSIS .exe)"]
    BetaCI --> BetaRel["GitHub Prerelease v2.2.6-beta.1"]
    BetaCI --> BetaPtr["beta-channel/beta.json (CDN)"]
    BetaPtr --> TestPC["테스트 PC (Beta 채널 병렬 조회)"]
    TestPC -->|"문제 발생 시"| Rollback["1클릭 정식 복귀 (stable 자동 전환)"]
    TestPC -->|"검증 완료 시"| Promote["웹 1클릭 promote-stable.yml 또는 version:promote"]
    Promote --> StableCI["release.yml (정식 .exe/.msi + 누적 노트 + latest.json)"]
    StableCI --> AutoUp["정식 PC 및 Beta PC 모두 v2.2.6 자동 전환"]
```

---

## 4. 단계별 구현 목록

### Phase 1: 버전 SSOT & Rust 백엔드 모듈화 (`src-tauri/`)
- **`src-tauri/tauri.conf.json`**: `"version": "../package.json"`으로 단일 진실 공급원화.
- **`vite.config.ts`**: `package.json`의 `version`을 직접 읽어 `__APP_VERSION__`에 주입.
- **`src-tauri/src/commands/updater/`** (기존 768줄 `updater.rs`를 역할별 모듈로 분리):
  - `semver.rs` (~160줄): `SemVer`, `parse`, `compare_versions`, `is_newer_version`, `is_prerelease_version`, `normalize_version`.
  - `win_http.rs` (~260줄): Windows 사내 프록시(PAC/NTLM/Root CA) 폴백 HTTPS 텍스트 조회 & 취소 가능한 스트리밍 다운로드 (`CREATE_NO_WINDOW`, `kill_on_drop`).
  - `feed.rs` (~360줄):
    - `UpdateChannel` (`Stable` | `Beta`), `sindng-ui/logextractor_rauri` CDN/API URL 상수, 테스트 환경변수 오버라이드(`HAPPYTOOL_UPDATE_FEED_URL`, `HAPPYTOOL_UPDATE_BETA_FEED_URL`, `HAPPYTOOL_CURRENT_VERSION_OVERRIDE`, `HAPPYTOOL_UPDATE_DRY_RUN`).
    - **Stable 캐스케이드**: `latest.json` CDN → `api.github.com/releases/latest` (ETag 유지) → `/releases?per_page=10` (`!draft && !prerelease && SemVer::parse().is_some()`).
    - **Beta 캐스케이드**: `tokio::join!`으로 `beta-channel/beta.json` (폴백: `/releases?per_page=10`, 비-SemVer `beta-channel` 포인터 필터링) + Stable 캐스케이드 병렬 조회 후 `pick_higher_candidate`로 상위 SemVer 선택(동률 시 Stable 우선).
    - **Rollback (`check_stable_rollback_release`)**: Stable 캐스케이드 결과를 `is_rollback = true`, `is_prerelease = false`, `channel = "stable"`로 반환하며, 현재 prerelease 실행 중이고 정식 버전이 존재할 때만 `has_update = true`.
  - `installer.rs` (~260줄): 신뢰 URL 검증(기본 GitHub 도메인만 허용, 로컬 Mock 환경변수 또는 `debug_assertions` 시에만 `127.0.0.1`/`localhost` 허용), 스트리밍 다운로드 + `win_http` 폴백 + 80ms 스로틀 진행률 + 취소 플래그 + `expected_size` 검증 + `DRY_RUN`/DEV 가드 + Windows NSIS(`/P /UPDATE /R`) / MSI(`/passive`) 실행.
  - `mod.rs` (~220줄): `OnceLock<reqwest::Client>` 재사용, `UpdateCheckResult` 확장(`isPrerelease`, `channel`, `isRollback`, `camelCase`), 커맨드 `get_app_version`, `check_app_update(etag, channel)`, `check_stable_rollback()`, `download_and_install_update`, `cancel_app_update`, `cleanup_old_updates`.
  - `tests.rs` (~280줄): SemVer/prerelease + `TcpListener` Mock HTTP 통합 테스트(Stable 격리, Beta 업그레이드, Beta→Stable 자동 승격, `beta-channel` 태그 필터링, Rollback, 에셋 선별, URL 보안).
- **`src-tauri/src/lib.rs`**: `updater::check_stable_rollback` 커맨드 등록.

### Phase 2: 프론트엔드 스토어 · 브릿지 · Zero-Blur UI
- **`vite-env.d.ts`**: `AppUpdateChannel = 'stable' | 'beta'`, `AppUpdateCheckResult` (`isPrerelease`, `channel`, `isRollback`), `ElectronAPI` (`checkAppUpdate(etag?, channel?)`, `checkStableRollback()`).
- **`utils/appUpdater.ts`**: `UPDATE_CHANNEL_KEY`, `getUpdateChannel`, `setUpdateChannel`, `normalizeUpdateChannel`, `isPrereleaseVersion`, `clearUpdateCache`, `buildMockUpdateResult`, 채널별 캐시 격리 및 브라우저 폴백 `beta` 채널 대응.
- **`utils/tauriBridge.ts`**: `checkAppUpdate(etag, channel)` 채널 전달 및 `checkStableRollback()` IPC 연결.
- **`stores/useAppUpdaterStore.ts`** (신규, ~280줄) & **`hooks/useAppUpdater.ts`** (래퍼):
  - `appVersion` 1회 캐싱, 단조 증가 `checkSeq` 레이스 가드, Rollback 실패 시 기존 `updateInfo` 보호, Rollback 설치 직전 `stable` 채널 자동 영속화 + 캐시 초기화, 단일 다운로드 진행률 리스너 관리.
- **Zero-Blur UI (`backdrop-blur` / `filter: blur` 0건)**:
  - **`components/Apps/AppsHomeView.tsx`**: 좌상단 버전에 베타 실행 중 `BETA` 배지 표시, 우상단 헤더에 `Beta` 채널 표시/클릭 설정 이동 및 베타/정식 구분 상태 필(Rollback 닫기 후 stale 필 미노출 가드 포함).
  - **`components/Apps/AppUpdateCard.tsx`**: Stable / **Beta 프리릴리즈**(Amber 헤어라인 + `BETA` 배지 + 정식 자동 전환 안내 + `"Update to Beta"`) / **Stable 롤백**(Emerald 헤어라인 + `STABLE` 배지 + 채널 복귀 안내 + `"Install Stable"` + `Skip` 숨김) 3모드 지원.
  - **`components/Settings/UpdateSettingsSection.tsx`** (신규, ~240줄) & **`components/SettingsModal.tsx`**: `General` 탭에 `Stable / Beta` 채널 토글, 수동 확인, 인라인 업데이트/롤백/진행률 카드, 베타 실행 중 **최신 정식 버전으로 복귀** 버튼, Skip 해제, DEV Mock 미리보기 배치 + `About` 탭 런타임 버전/`BETA` 배지 동기화.

### Phase 3: CI/CD 워크플로우 & 릴리즈 스크립트
- **`scripts/bump-version.mjs`** (신규) & **`package.json`**: `version:beta` (`--minor`, `--major`, `--dry-run`), `version:promote` (`--version=X.Y.Z`, `--dry-run`), `test:update-mock`, `test:run`.
- **`scripts/generate-latest-manifest.mjs`** (신규): Windows `.exe`/`.msi` 수집 후 `latest.json` / `beta.json` CDN 매니페스트 생성.
- **`.github/scripts/generate-release-notes.mjs`** (업그레이드): SemVer 기반 `selectPreviousReleaseTag` (정식은 직전 **정식 태그**부터 누적 집계, 베타는 직전 태그부터 증분 집계, `beta-channel` 제외), `CUSTOM_NOTES` 지원, Beta 제목/푸터 구분, 테스트용 export + `isDirectExecution` 가드.
- **`scripts/mock-update-server.mjs`** (신규): `/latest`, `/beta`, `/beta.json`, `/assets/*` 로컬 Mock E2E 테스트 서버.
- **`.github/workflows/release.yml`** (업그레이드):
  - `push` (`main`, `master`, `beta`) + `workflow_dispatch` + `workflow_call` (`force_release`, `checkout_ref`, `release_notes`).
  - `beta` 브랜치에서 정식 버전 배포 시도 차단 가드.
  - `git show HEAD~1:package.json` + 원격 태그 확인으로 안전한 릴리즈 트리거.
  - 빌드 전 FE/Rust 업데이터 단위 테스트 및 `npm run build` 실행.
  - 베타 시 `prerelease: true`, `HappyTool vX.Y.Z (Beta)`, `--bundles nsis`, `beta.json` → `vX.Y.Z-beta.N` & `beta-channel` 업로드. 정식 시 `prerelease: false`, 전체 번들(`.exe` + `.msi`), `latest.json` 업로드.
- **`.github/workflows/promote-stable.yml`** (신규): GitHub 웹 1클릭 정식 승격(`source_branch: main|beta`, `target_version` env 안전 전달, `release_notes`, `beta → main` 머지, `bump-version.mjs promote` 커밋·푸시, `release.yml` `workflow_call`).

### Phase 4: 테스트, 문서 · APP_MAP 동기화 & 최종 감사
- **테스트 추가/보강**:
  - `test/utils/appUpdater.test.ts`
  - `test/utils/releaseScripts.test.ts` (신규)
  - `test/components/AppUpdateCard.test.tsx`
  - `test/components/UpdateSettingsSection.test.tsx` (신규)
- **문서 & APP_MAP 동기화**:
  - 7일 경과 `docs/sdb_live_clear_fix_plan.md` → `docs/history/sdb_live_clear_fix_plan.md` 이동.
  - 운영 가이드 `docs/beta_release_guide.md` 작성.
  - `APP_MAP.md`, `docs/maps/BACKEND_SERVICES.md`, `docs/maps/UI_COMPONENTS.md`, `important/APP_MAP.md` 업데이트.
- **검증 게이트 & 결과 기록 (`docs/beta_release_channel_test_results_2026-12-28.txt`)**:
  - `cargo test --manifest-path src-tauri/Cargo.toml`
  - `npx vitest run test/utils/appUpdater.test.ts test/utils/releaseScripts.test.ts test/components/AppUpdateCard.test.tsx test/components/UpdateSettingsSection.test.tsx test/components/AppsLauncher.test.tsx test/utils/tauriBridge.test.tsx`
  - `npx tsc --noEmit && npm run build`
  - CLI 스모크: `node scripts/bump-version.mjs beta --dry-run`, `node .github/scripts/generate-release-notes.mjs`
  - 모든 생성/수정 파일 **900줄 이하** · **Zero-Blur** (`backdrop-blur` / `filter: blur` 0건) · 성능 회귀 최종 점검.

---

## 5. 중단/재계획 기준 (Re-plan if)
- Tauri v2 (`@tauri-apps/cli 2.12.4` / `tauri-build 2`)에서 `tauri.conf.json`의 `"version": "../package.json"`이 `cargo test` 또는 빌드와 충돌할 경우 → `bump-version.mjs`와 `release.yml`이 `package.json`·`tauri.conf.json`을 동시 갱신하는 방식으로 전환.
- `reqwest 0.13` API 차이로 `win_http.rs` 또는 기존 테스트와 호환 문제가 생길 경우.
- 기존 `AppsLauncher.test.tsx` 등 타 테스트에서 예기치 않은 회귀 실패가 발생할 경우.

---

> [!IMPORTANT]
> **형님, 계획서를 확인하시고 진행해도 좋으시면 아래 `Proceed` 버튼을 눌러주세요!**
> 조정하고 싶은 부분(예: `SettingsModal`에서 `General` 탭 대신 별도 `Updates` 탭 분리 등)이 있으시면 먼저 말씀해 주세요.
