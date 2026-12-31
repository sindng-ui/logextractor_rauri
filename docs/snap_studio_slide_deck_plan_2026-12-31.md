# 🎞️ Snap Studio "Slide Deck + F5 발표 뷰어 + Export Suite" 구현 계획서

- **작성일**: 2026-12-31
- **대상 앱**: Snap Studio (`components/ScreenshotAnnotator`) + Tauri Rust Native Core (`src-tauri/src/commands/file_io.rs`) + 전역 Focus/Fullscreen (`App.tsx`, `contexts/HappyToolContext.tsx`)
- **목표**: 기존 Snap Studio의 3초 컷 단일 어노테이션 워크플로우를 100% 보존하면서, 붙여넣기(`Ctrl+V`) / SDB 캡처(`Ctrl+Shift+D`) / 다중 파일 드롭만으로 PPT 스타일 시퀀스 슬라이드 덱을 구성하고, 드래그 순서 변경·특정 슬라이드 Replace·Before/After 커튼 비교·제목 저장·`F5` 풀스크린 발표 뷰어·4종 Export(단일 HTML / PDF / PNG 폴더 / `.snapdeck.json`)까지 한 번에 완결.

---

## 1. 핵심 설계 원칙 & 선제 리팩토링

1. **900줄 규칙 선제 대응**: 기존 850줄이던 `components/ScreenshotAnnotator/index.tsx`에서 `useAnnotatorMediaIO.ts`와 `useAnnotatorShortcuts.ts`를 분리해 ~450줄로 슬림화하고, `utils/annotatorCanvasRenderer.ts`(789줄)는 수정하지 않고 `utils/snapCompareRenderer.ts`로 분리.
2. **정규화 3계층 Dexie 스토리지 (`utils/snapDeckStorage.ts`)**:
   - `snap_studio_decks_index` (경량 덱 메타 + 커버 썸네일)
   - `snap_studio_deck_slides_<deckId>` (슬라이드 순서 + 240px JPEG 썸네일)
   - `snap_studio_slide_doc_<slideId>` (개별 슬라이드 풀 `AnnotatorDocument`)
   - 슬라이드 1장 편집 시 O(1) 쓰기, 순서 변경·제목 수정 시 이미지 바이트 I/O 0 bytes, 덱 삭제 시 고아 슬라이드 0건 보장.
3. **LRU 캐시 + ±1 백그라운드 프리페치 (`utils/snapSlideCache.ts`)**: 최대 6장 LRU 유지 및 인접 슬라이드 사전 `img.decode()`로 `F5` 전환 지연 0ms 달성.
4. **Zero-Blur & 0-리렌더 rAF**: 모든 신규 UI에서 `backdrop-blur` / CSS `blur()` 전면 배제. `F5` 뷰어의 레이저(`L`) · 임시 판서(`P`) · Before/After 커튼 드래그는 전용 Canvas rAF 루프로 60fps 무리렌더 처리.

---

## 2. 구현 모듈 요약

- **Phase 0**: `hooks/useAnnotatorMediaIO.ts`, `hooks/useAnnotatorShortcuts.ts`, `index.tsx` 슬림화
- **Phase 1**: `types/snapDeck.ts`, `types/screenshotAnnotator.ts` (`compare?: SlideCompareConfig`), `utils/snapDeckStorage.ts`, `utils/snapSlideCache.ts`, `utils/snapCompareRenderer.ts`
- **Phase 2**: `hooks/useAnnotatorState.ts` 브리지 메서드, `hooks/useSnapDeck.ts`
- **Phase 3**: `SnapSlideCard.tsx`, `SnapDeckPanel.tsx`, `SnapCompareControlBar.tsx`, `SnapDeckListDrawer.tsx`, `AnnotatorHistoryDrawer.tsx` (`History | Decks` 2-탭), `AnnotatorHeader.tsx`, `AnnotatorEmptyState.tsx`, `AnnotatorStitchModal.tsx`
- **Phase 4**: `HappyToolContext.tsx` (`setFocusMode`, `useOptionalHappyTool`), `App.tsx`, `SnapSlideOverviewGrid.tsx`, `SnapPresentationViewer.tsx`
- **Phase 5**: `src-tauri/src/commands/file_io.rs` (`pick_folder`), `src-tauri/src/lib.rs`, `utils/tauriBridge.ts`, `vite-env.d.ts`, `utils/snapDeckPackage.ts`, `utils/snapDeckPdfBuilder.ts`, `utils/snapDeckHtmlExporter.ts`, `utils/snapDeckMediaExporter.ts`, `SnapDeckExportModal.tsx`
- **Phase 6**: 단위·통합 회귀 테스트 4종 + `APP_MAP` 갱신 + `docs/` 7일 경과 파일 `docs/history/` 이관 + 최종 검증 게이트.
