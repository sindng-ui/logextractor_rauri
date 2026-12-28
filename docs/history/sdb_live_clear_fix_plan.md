# 🛠️ Log Extractor SDB/SSH 실시간 로깅 화면 클리어 후 로그 미출력 버그 수정 계획서

- **작성일**: 2026-12-16
- **증상**: Log Extractor의 SDB 실시간 로깅 중 우측 하단 지우개 버튼 또는 `Ctrl+Shift+X`로 화면을 클리어하면 연결과 로그 명령(`dlogutil`)이 살아있는데도 이후 로그가 화면에 표시되지 않으며, Logging Stop → Start를 다시 수행해야만 로그가 재개됨.

---

## 1. 근본 원인 분석

1. **1차 핵심 원인 — Rust & Node 백엔드 `ignore_logs` 영구 차단 버그**
   - `src-tauri/src/commands/stream_engine.rs`의 `LogBatchEmitter::clear()`가 `self.ignore_logs.store(true, Ordering::Release)`를 설정하여 `push_bytes()`에서 신규 수신 바이트를 모두 드랍함.
   - `resume()`(`ignore_logs = false`)은 `sdb_write` / `ssh_write` / `serial_write` 호출 시에만 실행되어, 별도 명령 전송 전까지 영구 차단 상태가 유지됨.
   - `server/index.cjs`의 `sdb_clear`, `ssh_clear`에도 동일한 `ignoreLogs = true` 버그 존재.
2. **2차 연쇄/성능 이슈**
   - `hooks/useTizenConnection.ts`: `handleClearLogs()` 시 `tizenBufferTimeout.current` 미정리 및 `INIT_STREAM` 페이로드(`{ isLive: true, isClear: true }`) 미명시.
   - `workers/LogProcessor.worker.ts`: `initStream()`이 클리어 시마다 160MB `Float64Array(MAX_LINES)`를 재할당하고 `STATUS_UPDATE: loading`으로 `HyperLogRenderer` 언마운트/깜빡임 유발, 100MB 초과 확장 후 SAB 재부착 누락, 실시간 `processChunk()` 32ms 쓰로틀 trailing flush 부재.
   - `components/LogViewer/HyperLogRenderer.tsx`: `clearCacheTick` 시 `pendingIndices.current.clear()`, `cachedLinesRef.current` 즉시 초기화, IPC 응답 세대 가드(`cacheEpochRef`), `scrollTopRef` 범위 클램프 누락.
   - `components/LogViewer/hooks/useLogViewerScroll.ts`: 실시간 스트림 클리어(`totalMatches === 0`) 시 `atBottom` / `isAutoScrollPaused` 미복구.
   - `components/LogSession.tsx`: `Ctrl+Shift+X` 한글 IME(`e.code === 'KeyX'`) 미지원 및 지우개 버튼 툴팁 단축키 표기 부재.

---

## 2. 수정 설계

1. **Rust Native (`stream_engine.rs`, `stream_sdb.rs`, `stream_ssh.rs`, `stream_serial.rs`)**
   - `ignore_logs: AtomicBool` 제거 → 단조 증가 세대 번호 `clear_gen: Arc<AtomicU64>` 도입.
   - `BatchEvent::Data { gen, bytes }`, `BatchEvent::Clear { gen }`으로 확장하여 구 세대 버퍼/타이머만 0ms 폐기(`save_file` 기록 유지)하고 클리어 직후 신규 로그는 `resume` 없이 즉시 방출.
   - 단위 테스트 가능하도록 `LogBatchEmitter::with_emit_fn(...)` 분리 및 `#[tokio::test]` 추가.
2. **Node 폴백 서버 (`server/index.cjs`)**
   - `ignoreLogs` 제거 및 `clearLogBuffer()`(버퍼·`StringDecoder`·타이머 초기화) 도입으로 클리어 직후 지속 스트리밍 보장.
3. **프론트엔드·워커·렌더러 안정화**
   - `useTizenConnection.ts`, `LogProcessor.worker.ts`, `HyperLogRenderer.tsx`, `useLogViewerScroll.ts`, `LogSession.tsx` 수정 (지우개 버튼 툴팁 `"Clear Logs (Ctrl+Shift+X)"` 보강, Toast 생략).

---

## 3. 900줄 초과 파일 알림 및 별도 리팩토링 로드맵

이번 작업에서는 Zero Regression 원칙에 따라 최소 범위만 수정하며, 아래 900줄 초과 파일은 후속 리팩토링 대상으로 기록함:
- `components/LogSession.tsx` (1,454줄) → 단축키 훅(`useLogSessionShortcuts.ts`) 및 하단 Shell 입력바(`LogShellInputBar.tsx`) 분리.
- `workers/LogProcessor.worker.ts` (1,292줄) → 실시간 스트림 저장/청크 모듈(`workerStreamStore.ts`) 분리.
- `components/LogViewer/HyperLogRenderer.tsx` (1,196줄) → 캔버스 드로우 유틸(`hyperCanvasDraw.ts`) 및 기존 `useHyperLog*` 훅 통합.

---

## 4. 검증 계획

- `cargo check --manifest-path src-tauri/Cargo.toml`
- `cargo test --manifest-path src-tauri/Cargo.toml --no-run`
- `npx tsc --noEmit`
- Vitest 회귀 테스트 (`tauriSocket`, `sdb_connection`, `connector_integration`, `useLogExtractorLogic`, `useLogViewerScroll`, `useHyperLogData`, `useLogViewerDataSync`)
- `npm run build`
