import { describe, it, expect, vi } from 'vitest';
import {
  AnnotatorDocument,
  DEFAULT_FRAME_CONFIG,
  DEFAULT_SPOTLIGHT_CONFIG,
} from '../types/screenshotAnnotator';
import { SnapSlideCache } from '../utils/snapSlideCache';

function makeDoc(id: string): AnnotatorDocument {
  return {
    baseDataUrl: `data:image/png;base64,${id}`,
    width: 800,
    height: 600,
    annotations: [],
    cutouts: [],
    cropRect: null,
    frameConfig: { ...DEFAULT_FRAME_CONFIG },
    spotlightConfig: { ...DEFAULT_SPOTLIGHT_CONFIG },
    nextStepNumber: 1,
  };
}

describe('SnapSlideCache', () => {
  it('evicts least-recently-used entries beyond maxEntries', () => {
    const cache = new SnapSlideCache(3);
    cache.putDoc('s1', makeDoc('1'));
    cache.putDoc('s2', makeDoc('2'));
    cache.putDoc('s3', makeDoc('3'));

    // Touch s1 so s2 becomes least recently used
    expect(cache.getDoc('s1')?.baseDataUrl).toContain('1');

    cache.putDoc('s4', makeDoc('4'));
    expect(cache.size).toBe(3);
    expect(cache.has('s2')).toBe(false);
    expect(cache.has('s1')).toBe(true);
    expect(cache.has('s3')).toBe(true);
    expect(cache.has('s4')).toBe(true);
  });

  it('loads via fallback loader on cache miss and serves subsequent hits from memory', async () => {
    const cache = new SnapSlideCache(4);
    const loader = vi.fn(async (id: string) => makeDoc(id));

    const first = await cache.getOrLoadDoc('s1', loader);
    const second = await cache.getOrLoadDoc('s1', loader);
    expect(first?.baseDataUrl).toContain('s1');
    expect(second).toBe(first);
    expect(loader).toHaveBeenCalledTimes(1);

    // Invalidation forces fresh reload (e.g. after Replace)
    cache.invalidate('s1');
    await cache.getOrLoadDoc('s1', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('prefetches adjacent ±1 slides asynchronously', async () => {
    const cache = new SnapSlideCache(6);
    const loader = vi.fn(async (id: string) => makeDoc(id));
    cache.prefetchAdjacent(['s0', 's1', 's2', 's3'], 1, loader, false);

    await new Promise((r) => setTimeout(r, 20));
    expect(loader).toHaveBeenCalledWith('s2');
    expect(loader).toHaveBeenCalledWith('s0');
    expect(loader).not.toHaveBeenCalledWith('s3');
    expect(cache.has('s0')).toBe(true);
    expect(cache.has('s2')).toBe(true);
  });

  it('ignores stale in-flight load resolution if invalidate() was called while loading', async () => {
    const cache = new SnapSlideCache(4);
    let resolveStale!: (doc: AnnotatorDocument | null) => void;
    const staleLoader = vi.fn(
      () =>
        new Promise<AnnotatorDocument | null>((resolve) => {
          resolveStale = resolve;
        })
    );

    const pending = cache.getOrLoadDoc('s1', staleLoader);
    // Simulate Replace/Delete invalidating the slide while the old read is still in-flight
    cache.invalidate('s1');
    resolveStale(makeDoc('STALE'));
    await pending;

    // Stale document must NOT repopulate the invalidated cache slot
    expect(cache.has('s1')).toBe(false);
    expect(cache.getDoc('s1')).toBeNull();
  });
});
