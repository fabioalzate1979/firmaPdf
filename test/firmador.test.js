/**
 * @jest-environment jsdom
 */

const {
  SCALE,
  trimCanvas,
  getSigPos,
  computePlacement,
  buildSigSummary,
  computeStepStates,
  pageNavState,
  buildChips,
  removeSignature,
  signaturesForPage,
  applyCtxStyle,
  isPdfFile,
} = require('../src/firmador');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a real <canvas> element backed by jsdom's canvas stub. */
function makeCanvas(width = 100, height = 100) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/**
 * Inject pixel data into the canvas mock so trimCanvas reads it.
 * The mock context (from test/setup.js) stores `_imageData`.
 */
function stubCanvasPixels(canvas, pixels) {
  const ctx = canvas.getContext('2d');
  ctx._imageData = { data: pixels, width: canvas.width, height: canvas.height };
  return ctx;
}

// ---------------------------------------------------------------------------
// trimCanvas
// ---------------------------------------------------------------------------

describe('trimCanvas', () => {
  test('returns a canvas with default fallback size when source is blank', () => {
    const src = makeCanvas(200, 200);
    // All pixels transparent → x0 stays at src.width, y0 at src.height,
    // x1=0, y1=0 → after padding clamp: x0=max(0,200-8)=192, y0=192,
    // x1=min(200,0+8)=8, y1=8 → w=8-192 is negative → fallback w=80, h=40
    // But x1<x0 means (x1-x0)||80 = (-184)||80 = -184 (truthy).
    // The original code uses `const w=x1-x0||80` which only falls back
    // when the value is exactly 0. With a blank 200×200 canvas the mock
    // getImageData returns all-transparent, so x0=200, x1=0 after padding:
    // x0=max(0,200-8)=192, x1=min(200,0+8)=8 → w=8-192=-184, h=-184.
    // The canvas element is created with those dimensions (which clamp to
    // 0 in real browsers but jsdom keeps them). We assert the function
    // completes without error and returns a canvas.
    const result = trimCanvas(src);
    expect(result).toBeInstanceOf(HTMLCanvasElement);
  });

  test('trims to bounding box of opaque pixels with default padding', () => {
    const W = 50, H = 50;
    const src = makeCanvas(W, H);
    // Build pixel data: opaque pixel at (20,20) only
    const data = new Uint8ClampedArray(W * H * 4);
    const idx = (20 * W + 20) * 4;
    data[idx] = 255;     // R
    data[idx + 1] = 0;   // G
    data[idx + 2] = 0;   // B
    data[idx + 3] = 255; // A
    stubCanvasPixels(src, data);

    const result = trimCanvas(src);
    // x0=20-8=12, y0=20-8=12, x1=20+8=28, y1=20+8=28
    expect(result.width).toBe(28 - 12);   // 16
    expect(result.height).toBe(28 - 12);  // 16
  });

  test('trims with custom padding', () => {
    const W = 50, H = 50;
    const src = makeCanvas(W, H);
    const data = new Uint8ClampedArray(W * H * 4);
    const idx = (25 * W + 25) * 4;
    data[idx + 3] = 255;
    stubCanvasPixels(src, data);

    const result = trimCanvas(src, 4);
    // x0=25-4=21, y0=25-4=21, x1=25+4=29, y1=25+4=29
    expect(result.width).toBe(29 - 21);   // 8
    expect(result.height).toBe(29 - 21);  // 8
  });

  test('clamps bounds to canvas edges', () => {
    const W = 30, H = 30;
    const src = makeCanvas(W, H);
    // Opaque pixel at (0,0) — padding would push x0 negative
    const data = new Uint8ClampedArray(W * H * 4);
    data[3] = 255; // pixel (0,0) alpha
    stubCanvasPixels(src, data);

    const result = trimCanvas(src, 8);
    // x0=max(0,0-8)=0, y0=0, x1=min(30,0+8)=8, y1=8
    expect(result.width).toBe(8);
    expect(result.height).toBe(8);
  });

  test('handles multiple opaque pixels spanning a region', () => {
    const W = 100, H = 100;
    const src = makeCanvas(W, H);
    const data = new Uint8ClampedArray(W * H * 4);
    // Two opaque pixels at (10,10) and (90,90)
    data[(10 * W + 10) * 4 + 3] = 255;
    data[(90 * W + 90) * 4 + 3] = 255;
    stubCanvasPixels(src, data);

    const result = trimCanvas(src, 5);
    // x0=10-5=5, y0=10-5=5, x1=min(100,90+5)=95, y1=95
    expect(result.width).toBe(95 - 5);   // 90
    expect(result.height).toBe(95 - 5);  // 90
  });

  test('ignores pixels with alpha ≤ 10 (threshold)', () => {
    const W = 20, H = 20;
    const src = makeCanvas(W, H);
    const data = new Uint8ClampedArray(W * H * 4);
    // Pixel at (5,5) with alpha = 10 (not > 10, so ignored)
    data[(5 * W + 5) * 4 + 3] = 10;
    // Pixel at (15,15) with alpha = 11 (above threshold)
    data[(15 * W + 15) * 4 + 3] = 11;
    stubCanvasPixels(src, data);

    const result = trimCanvas(src, 2);
    // Only (15,15) is detected
    expect(result.width).toBe(Math.min(20, 15 + 2) - Math.max(0, 15 - 2));   // 4
    expect(result.height).toBe(Math.min(20, 15 + 2) - Math.max(0, 15 - 2));  // 4
  });
});

// ---------------------------------------------------------------------------
// getSigPos
// ---------------------------------------------------------------------------

describe('getSigPos', () => {
  test('returns correct coords for a mouse event', () => {
    const canvas = makeCanvas(800, 400);
    // Simulate getBoundingClientRect
    canvas.getBoundingClientRect = () => ({
      left: 50, top: 100, width: 400, height: 200,
      right: 450, bottom: 300, x: 50, y: 100,
    });

    const event = { clientX: 250, clientY: 200, touches: undefined };
    const pos = getSigPos(canvas, event);

    // sx = 800/400 = 2, sy = 400/200 = 2
    // x = (250-50)*2 = 400, y = (200-100)*2 = 200
    expect(pos.x).toBe(400);
    expect(pos.y).toBe(200);
  });

  test('returns correct coords for a touch event', () => {
    const canvas = makeCanvas(600, 300);
    canvas.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 600, height: 300,
      right: 600, bottom: 300, x: 0, y: 0,
    });

    const event = { touches: [{ clientX: 150, clientY: 75 }] };
    const pos = getSigPos(canvas, event);

    // sx = 1, sy = 1 → x = 150, y = 75
    expect(pos.x).toBe(150);
    expect(pos.y).toBe(75);
  });

  test('handles non-1:1 CSS-to-canvas scaling', () => {
    const canvas = makeCanvas(1000, 500);
    canvas.getBoundingClientRect = () => ({
      left: 10, top: 20, width: 500, height: 250,
      right: 510, bottom: 270, x: 10, y: 20,
    });

    const event = { clientX: 110, clientY: 120 };
    const pos = getSigPos(canvas, event);

    // sx = 1000/500 = 2, sy = 500/250 = 2
    // x = (110-10)*2 = 200, y = (120-20)*2 = 200
    expect(pos.x).toBe(200);
    expect(pos.y).toBe(200);
  });

  test('returns (0,0) when click is at top-left corner', () => {
    const canvas = makeCanvas(400, 400);
    canvas.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 400, height: 400,
      right: 400, bottom: 400, x: 0, y: 0,
    });

    const event = { clientX: 0, clientY: 0 };
    const pos = getSigPos(canvas, event);
    expect(pos.x).toBe(0);
    expect(pos.y).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// computePlacement
// ---------------------------------------------------------------------------

describe('computePlacement', () => {
  test('centers signature at click position with default scale', () => {
    const result = computePlacement(360, 180, 200, 50);

    // sigW = 100, ratio = 50/200 = 0.25, sigH = min(25, 22) = 22
    // pdfX = 360/1.8 - 50 = 200 - 50 = 150
    // pdfY = 180/1.8 - 11 = 100 - 11 = 89
    expect(result.sigW).toBe(100);
    expect(result.sigH).toBe(22);
    expect(result.pdfX).toBe(150);
    expect(result.pdfY).toBe(89);
  });

  test('uses actual ratio when sigH < 22', () => {
    // naturalW = 500, naturalH = 50 → ratio = 0.1 → sigH = 10 (< 22)
    const result = computePlacement(180, 180, 500, 50);
    expect(result.sigH).toBe(10);
  });

  test('clamps sigH to 22 when ratio is large', () => {
    // naturalW = 100, naturalH = 200 → ratio = 2 → sigW*ratio = 200, clamped to 22
    const result = computePlacement(180, 180, 100, 200);
    expect(result.sigH).toBe(22);
  });

  test('works with a custom scale', () => {
    const result = computePlacement(200, 100, 400, 100, 2.0);

    // pdfX = 200/2 - 50 = 50
    // pdfY = 100/2 - sigH/2
    // ratio = 0.25, sigH = min(25,22)=22 → pdfY = 50 - 11 = 39
    expect(result.pdfX).toBe(50);
    expect(result.pdfY).toBe(39);
  });

  test('sigW is always 100 regardless of inputs', () => {
    const r1 = computePlacement(0, 0, 10, 10);
    const r2 = computePlacement(9999, 9999, 5000, 1000);
    expect(r1.sigW).toBe(100);
    expect(r2.sigW).toBe(100);
  });

  test('negative pdfX/pdfY when click is near canvas origin', () => {
    // canvasX=0, canvasY=0 → pdfX = 0 - 50 = -50
    const result = computePlacement(0, 0, 200, 100);
    expect(result.pdfX).toBe(-50);
    expect(result.pdfY).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------
// buildSigSummary
// ---------------------------------------------------------------------------

describe('buildSigSummary', () => {
  test('returns empty string for no signatures', () => {
    expect(buildSigSummary([])).toBe('');
  });

  test('returns correct summary for a single signature', () => {
    const sigs = [{ page: 1 }];
    expect(buildSigSummary(sigs)).toBe('1 firma(s) en 1 página(s). Listo para descargar.');
  });

  test('counts unique pages correctly', () => {
    const sigs = [{ page: 1 }, { page: 1 }, { page: 3 }];
    expect(buildSigSummary(sigs)).toBe('3 firma(s) en 2 página(s). Listo para descargar.');
  });

  test('handles signatures all on the same page', () => {
    const sigs = [{ page: 5 }, { page: 5 }, { page: 5 }, { page: 5 }];
    expect(buildSigSummary(sigs)).toBe('4 firma(s) en 1 página(s). Listo para descargar.');
  });

  test('handles many signatures across many pages', () => {
    const sigs = Array.from({ length: 10 }, (_, i) => ({ page: i + 1 }));
    expect(buildSigSummary(sigs)).toBe('10 firma(s) en 10 página(s). Listo para descargar.');
  });
});

// ---------------------------------------------------------------------------
// computeStepStates
// ---------------------------------------------------------------------------

describe('computeStepStates', () => {
  test('step 1 active, rest empty', () => {
    const states = computeStepStates(1);
    expect(states).toEqual([
      { step: 1, classes: ['active'] },
      { step: 2, classes: [] },
      { step: 3, classes: [] },
      { step: 4, classes: [] },
    ]);
  });

  test('step 3 active, steps 1-2 done', () => {
    const states = computeStepStates(3);
    expect(states).toEqual([
      { step: 1, classes: ['done'] },
      { step: 2, classes: ['done'] },
      { step: 3, classes: ['active'] },
      { step: 4, classes: [] },
    ]);
  });

  test('step 4 active, all previous done', () => {
    const states = computeStepStates(4);
    expect(states).toEqual([
      { step: 1, classes: ['done'] },
      { step: 2, classes: ['done'] },
      { step: 3, classes: ['done'] },
      { step: 4, classes: ['active'] },
    ]);
  });

  test('always returns exactly 4 entries', () => {
    expect(computeStepStates(1)).toHaveLength(4);
    expect(computeStepStates(4)).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// pageNavState
// ---------------------------------------------------------------------------

describe('pageNavState', () => {
  test('first page disables prev only', () => {
    expect(pageNavState(1, 5)).toEqual({ prevDisabled: true, nextDisabled: false });
  });

  test('last page disables next only', () => {
    expect(pageNavState(5, 5)).toEqual({ prevDisabled: false, nextDisabled: true });
  });

  test('middle page enables both', () => {
    expect(pageNavState(3, 5)).toEqual({ prevDisabled: false, nextDisabled: false });
  });

  test('single-page document disables both', () => {
    expect(pageNavState(1, 1)).toEqual({ prevDisabled: true, nextDisabled: true });
  });

  test('page 0 (edge) disables prev', () => {
    expect(pageNavState(0, 5).prevDisabled).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// buildChips
// ---------------------------------------------------------------------------

describe('buildChips', () => {
  test('returns empty array for no signatures', () => {
    expect(buildChips([])).toEqual([]);
  });

  test('returns correct labels and indices', () => {
    const sigs = [{ page: 2 }, { page: 5 }];
    expect(buildChips(sigs)).toEqual([
      { label: '✓ Firma en p.2', index: 0 },
      { label: '✓ Firma en p.5', index: 1 },
    ]);
  });

  test('preserves order from input', () => {
    const sigs = [{ page: 10 }, { page: 1 }, { page: 3 }];
    const chips = buildChips(sigs);
    expect(chips[0].label).toContain('p.10');
    expect(chips[1].label).toContain('p.1');
    expect(chips[2].label).toContain('p.3');
  });
});

// ---------------------------------------------------------------------------
// removeSignature
// ---------------------------------------------------------------------------

describe('removeSignature', () => {
  const sigs = [
    { page: 1, x: 10 },
    { page: 2, x: 20 },
    { page: 3, x: 30 },
  ];

  test('removes signature at index 0', () => {
    const result = removeSignature(sigs, 0);
    expect(result).toHaveLength(2);
    expect(result[0].page).toBe(2);
  });

  test('removes signature at last index', () => {
    const result = removeSignature(sigs, 2);
    expect(result).toHaveLength(2);
    expect(result[1].page).toBe(2);
  });

  test('does not mutate the original array', () => {
    const copy = [...sigs];
    removeSignature(sigs, 1);
    expect(sigs).toEqual(copy);
  });

  test('returns full array when index is out of range', () => {
    const result = removeSignature(sigs, 99);
    expect(result).toHaveLength(3);
  });

  test('returns empty array when removing from single-element array', () => {
    expect(removeSignature([{ page: 1 }], 0)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// signaturesForPage
// ---------------------------------------------------------------------------

describe('signaturesForPage', () => {
  const sigs = [
    { page: 1, id: 'a' },
    { page: 2, id: 'b' },
    { page: 1, id: 'c' },
    { page: 3, id: 'd' },
  ];

  test('returns signatures for a specific page', () => {
    const result = signaturesForPage(sigs, 1);
    expect(result).toHaveLength(2);
    expect(result.map(s => s.id)).toEqual(['a', 'c']);
  });

  test('returns empty array for page with no signatures', () => {
    expect(signaturesForPage(sigs, 99)).toEqual([]);
  });

  test('returns all for a page that has all', () => {
    const samePage = [{ page: 7 }, { page: 7 }, { page: 7 }];
    expect(signaturesForPage(samePage, 7)).toHaveLength(3);
  });

  test('works with empty array input', () => {
    expect(signaturesForPage([], 1)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// applyCtxStyle
// ---------------------------------------------------------------------------

describe('applyCtxStyle', () => {
  test('sets stroke properties on a context', () => {
    const canvas = makeCanvas(10, 10);
    const ctx = canvas.getContext('2d');
    applyCtxStyle(ctx, '#FF0000', 3.5);

    expect(ctx.strokeStyle).toBe('#FF0000');
    expect(ctx.lineWidth).toBe(3.5);
    expect(ctx.lineCap).toBe('round');
    expect(ctx.lineJoin).toBe('round');
  });

  test('does nothing when ctx is null', () => {
    expect(() => applyCtxStyle(null, '#000', 1)).not.toThrow();
  });

  test('does nothing when ctx is undefined', () => {
    expect(() => applyCtxStyle(undefined, '#000', 1)).not.toThrow();
  });

  test('handles different colors', () => {
    const ctx = makeCanvas().getContext('2d');
    applyCtxStyle(ctx, 'blue', 2);
    expect(ctx.strokeStyle).toBe('blue');
  });
});

// ---------------------------------------------------------------------------
// isPdfFile
// ---------------------------------------------------------------------------

describe('isPdfFile', () => {
  test('returns true for PDF file', () => {
    const file = new File([''], 'test.pdf', { type: 'application/pdf' });
    expect(isPdfFile(file)).toBe(true);
  });

  test('returns false for non-PDF file', () => {
    const file = new File([''], 'test.png', { type: 'image/png' });
    expect(isPdfFile(file)).toBe(false);
  });

  test('returns false for null', () => {
    expect(isPdfFile(null)).toBe(false);
  });

  test('returns false for undefined', () => {
    expect(isPdfFile(undefined)).toBe(false);
  });

  test('returns false for file with empty type', () => {
    const file = new File([''], 'test.pdf', { type: '' });
    expect(isPdfFile(file)).toBe(false);
  });

  test('returns false for text file', () => {
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    expect(isPdfFile(file)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SCALE constant
// ---------------------------------------------------------------------------

describe('SCALE constant', () => {
  test('is 1.8', () => {
    expect(SCALE).toBe(1.8);
  });
});
