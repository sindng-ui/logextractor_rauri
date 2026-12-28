# 🧪 HappyTool Tauri 베타 프리릴리즈 & 정식 승격 운영 가이드

형님! 집 PC에서 베타 프리릴리즈(`vX.Y.Z-beta.N`)를 먼저 배포해 회사 PC에서 실사용 테스트한 뒤, 검증이 끝나면 정식 버전(`vX.Y.Z`)으로 안전하게 전환하는 운영 매뉴얼입니다.

---

## 1. 베타 버전 배포하기 (집 PC — `main` 또는 `beta` 브랜치 모두 지원)

```bash
# 패치 베타 범프 (예: 2.2.5 -> 2.2.6-beta.1, 이후 2.2.6-beta.1 -> 2.2.6-beta.2)
npm run version:beta

# 마이너 / 메이저 베타가 필요할 때
npm run version:beta -- --minor
npm run version:beta -- --major

# 수정 전 미리보기
npm run version:beta -- --dry-run

# 커밋 & 푸시 -> GitHub Actions 자동 빌드 & Prerelease 배포
git add package.json
git commit -m "chore(release): v2.2.6-beta.1"
git push
```

- `.github/workflows/release.yml`이 `-beta.N`을 자동 감지해:
  1. 프론트엔드 업데이터/릴리즈 스크립트 테스트 + Rust 테스트 컴파일 + 프로덕션 빌드를 검증합니다.
  2. WiX `.msi` 충돌을 피하기 위해 `--bundles nsis` (`.exe` 전용)로 빌드합니다.
  3. GitHub Release를 **`prerelease: true`**로 생성합니다. (정식 채널 사용자에게 전혀 노출되지 않음!)
  4. Rate-Limit-Free CDN 피드(`beta-channel/beta.json`)를 자동 갱신합니다.
- 안전장치: `beta` 브랜치에서 하이픈 없는 정식 버전을 배포하려 하면 CI가 자동으로 차단합니다.

---

## 2. 테스트 PC(회사 PC)에서 베타 받아보기 & 비상 정식 복귀

### 베타 채널 활성화
1. HappyTool 실행 → **`Settings` (`Ctrl + ,`) → `General` → `App Updates & Channel`**
2. **Release Channel**을 **`Beta`**로 전환합니다.
3. 즉시 `beta-channel/beta.json`과 `latest.json`을 병렬 조회(`tokio::join!`)해 새 베타 업데이트 카드(`BETA` 배지)가 표시됩니다.
4. **`Update to Beta`** 클릭 시 1클릭 다운로드 → NSIS 무인 설치(`/P /UPDATE /R`) → 자동 재실행됩니다.
5. 베타 빌드 실행 중에는 `AppsHomeView` 좌상단 버전 옆과 `Settings`에 **`BETA`** 배지가 표시됩니다.

### 비상 1클릭 정식 복귀 (Rollback)
- 베타 빌드 사용 중 치명적인 문제가 발생하면:
  1. **`Settings` (`Ctrl + ,`) → `General` → `App Updates & Channel`**에서 **`Rollback to Stable`** 버튼 클릭.
  2. 최신 정식 버전 카드가 나타나면 **`Install Stable`** 클릭.
  3. 설치 시작 직전 업데이트 채널이 자동으로 **`Stable`**로 되돌아가므로, 정식 버전 재실행 후 문제 있던 베타가 다시 뜨지 않습니다.

---

## 3. 테스트 완료 후 정식 버전 승격 (2가지 중 선택)

### 방법 A — GitHub 웹 1클릭 승격 (회사에서도 즉시 가능, 추천)
1. GitHub 저장소(`sindng-ui/logextractor_rauri`) → **Actions** → **`Promote Beta to Stable`** → **Run workflow**
2. `source_branch`(`main` 또는 `beta`) 선택 (`target_version`을 비워두면 `-beta.N` 자동 제거)
3. 필요 시 `beta → main` 머지 + `package.json` 승격 커밋/푸시 + `release.yml` 자동 실행(직전 **정식 태그**부터 베타 누적 커밋을 모두 합산한 릴리즈 노트 + `.exe`/`.msi` + `latest.json` 배포)까지 한 번에 완료됩니다.

### 방법 B — 로컬 CLI 1명령
```bash
npm run version:promote
git add package.json
git commit -m "chore(release): promote to v2.2.6"
git push origin main
```

- 정식 `v2.2.6`이 배포되면 Beta 채널 PC에서도 SemVer 비교(`2.2.6 > 2.2.6-beta.2`)로 **자동 정식 전환**됩니다.

---

## 4. 로컬 Mock 서버로 E2E 사전 검증하기

### 터미널 1: 로컬 Mock 서버 기동
```bash
node scripts/mock-update-server.mjs --version=9.9.9-beta.1 --prerelease --stable-version=2.2.5
```

### 터미널 2: 환경변수를 지정해 앱 실행 (PowerShell)
```powershell
# 1) Beta 채널 업데이트 테스트 (다운로드 후 설치 생략하는 DRY_RUN 모드)
$env:HAPPYTOOL_UPDATE_FEED_URL="http://127.0.0.1:18420/latest"
$env:HAPPYTOOL_UPDATE_BETA_FEED_URL="http://127.0.0.1:18420/beta"
$env:HAPPYTOOL_UPDATE_DRY_RUN="1"
npm run tauri:dev

# 2) Beta 실행 중 정식 버전 Rollback 테스트
$env:HAPPYTOOL_CURRENT_VERSION_OVERRIDE="9.9.9-beta.1"
$env:HAPPYTOOL_UPDATE_FEED_URL="http://127.0.0.1:18420/latest"
$env:HAPPYTOOL_UPDATE_DRY_RUN="1"
npm run tauri:dev
```
