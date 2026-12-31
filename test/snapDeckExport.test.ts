import { describe, it, expect } from 'vitest';
import { buildPdfFromJpegPages } from '../utils/snapDeckPdfBuilder';
import {
  escapeHtml,
  generateStandaloneSlideshowHtml,
  safeJsonForScript,
} from '../utils/snapDeckHtmlExporter';
import { validateSnapDeckPackage } from '../utils/snapDeckPackage';
import { clampSplitRatio, computeAspectFitRect } from '../utils/snapCompareRenderer';
import { DEFAULT_FRAME_CONFIG, DEFAULT_SPOTLIGHT_CONFIG } from '../types/screenshotAnnotator';

describe('snapDeckExport utilities', () => {
  it('builds a valid multi-page PDF 1.4 binary with exact byte xref offsets', () => {
    const fakeJpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0xff, 0xd9]);
    const fakeJpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33, 0xff, 0xd9]);

    const pdf = buildPdfFromJpegPages([
      { jpegBytes: fakeJpeg1, widthPx: 1920, heightPx: 1080 },
      { jpegBytes: fakeJpeg2, widthPx: 800, heightPx: 1200 },
    ]);

    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text).toContain('/Type /Pages /Kids [ 5 0 R 8 0 R ] /Count 2');
    expect(text).toContain('/Filter /DCTDecode /Length 10');
    expect(text).toContain('/Filter /DCTDecode /Length 9');
    expect(text).toContain('xref\n0 9\n');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

    // Verify startxref actually points to "xref\n" byte offset in binary output
    const match = text.match(/startxref\n(\d+)\n%%EOF/);
    expect(match).not.toBeNull();
    const xrefOffset = Number(match![1]);
    const atOffset = new TextDecoder('latin1').decode(pdf.subarray(xrefOffset, xrefOffset + 4));
    expect(atOffset).toBe('xref');
  });

  it('generates XSS-safe, Zero-Blur standalone HTML slideshow with Before/After compare metadata', () => {
    const html = generateStandaloneSlideshowHtml('Demo </script><img src=x onerror=alert(1)>', [
      {
        title: 'Slide 1 </script>',
        afterDataUrl: 'data:image/png;base64,AAA',
        beforeDataUrl: 'data:image/png;base64,BBB',
        beforeLabel: 'OLD',
        afterLabel: 'NEW',
        initialSplit: 0.4,
        width: 1280,
        height: 720,
      },
    ]);

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    // Title in <title> and header must be HTML-escaped
    expect(html).toContain('&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;');
    // Inline script JSON must escape </script> so script tag cannot terminate prematurely
    expect(html).not.toContain('"Slide 1 </script>"');
    expect(html).toContain('<\\/script>');
    expect(html).toContain('"beforeLabel":"OLD"');
    expect(html).toContain('"afterLabel":"NEW"');
    // Zero-Blur guarantee
    expect(html).not.toContain('backdrop-filter');
    expect(html).not.toContain('backdrop-blur');
  });

  it('escapes HTML and script JSON helper strings properly', () => {
    expect(escapeHtml(`<a href="x">'&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;');
    expect(safeJsonForScript({ s: '</script>' })).toBe('{"s":"<\\/script>"}');
  });

  it('validates .snapdeck.json packages strictly and rejects unsafe image URLs', () => {
    const valid = {
      format: 'happytool-snap-deck',
      version: 1,
      exportedAt: Date.now(),
      deck: { title: 'Valid Deck' },
      slides: [
        {
          title: 'Slide 1',
          document: {
            baseDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            width: 800,
            height: 600,
            annotations: [],
            cutouts: [],
            cropRect: null,
            frameConfig: { ...DEFAULT_FRAME_CONFIG },
            spotlightConfig: { ...DEFAULT_SPOTLIGHT_CONFIG },
            nextStepNumber: 1,
          },
        },
      ],
    };
    expect(validateSnapDeckPackage(valid).ok).toBe(true);

    const malicious = {
      ...valid,
      slides: [
        {
          ...valid.slides[0],
          document: {
            ...valid.slides[0].document,
            baseDataUrl: 'javascript:alert(1)',
          },
        },
      ],
    };
    const res = validateSnapDeckPackage(malicious);
    expect(res.ok).toBe(false);
  });

  it('clamps compare split ratio and computes aspect-preserving fit rects', () => {
    expect(clampSplitRatio(-0.5)).toBe(0.05);
    expect(clampSplitRatio(1.4)).toBe(0.95);
    expect(clampSplitRatio(Number.NaN)).toBe(0.5);
    expect(clampSplitRatio(0.62)).toBe(0.62);

    const fit = computeAspectFitRect(400, 200, 800, 800);
    expect(fit).toEqual({ x: 0, y: 200, w: 800, h: 400 });
  });
});
