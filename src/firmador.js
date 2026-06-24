/**
 * Extracted logic from firmador_acta.html for testability.
 * Pure functions and state-management helpers used by the PDF-signing UI.
 */

const SCALE = 1.8;

/**
 * Trim transparent pixels from a canvas, returning a new canvas
 * with only the drawn content plus a small padding.
 *
 * @param {HTMLCanvasElement} src - source canvas
 * @param {number} [padding=8] - padding around the trimmed content
 * @returns {HTMLCanvasElement} trimmed canvas
 */
function trimCanvas(src, padding = 8) {
  const ctx = src.getContext('2d');
  const d = ctx.getImageData(0, 0, src.width, src.height);
  let x0 = src.width, y0 = src.height, x1 = 0, y1 = 0;

  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      if (d.data[(y * src.width + x) * 4 + 3] > 10) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
  }

  x0 = Math.max(0, x0 - padding);
  y0 = Math.max(0, y0 - padding);
  x1 = Math.min(src.width, x1 + padding);
  y1 = Math.min(src.height, y1 + padding);

  const w = x1 - x0 || 80;
  const h = y1 - y0 || 40;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(src, x0, y0, w, h, 0, 0, w, h);
  return out;
}

/**
 * Convert a mouse/touch event to canvas-local coordinates,
 * accounting for CSS scaling.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {MouseEvent|TouchEvent} e
 * @returns {{ x: number, y: number }}
 */
function getSigPos(canvas, e) {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width;
  const sy = canvas.height / rect.height;
  const src = e.touches ? e.touches[0] : e;
  return {
    x: (src.clientX - rect.left) * sx,
    y: (src.clientY - rect.top) * sy,
  };
}

/**
 * Compute the placement coordinates (in PDF points) for a signature
 * centered on the click position.
 *
 * @param {number} canvasX - click x in canvas pixels
 * @param {number} canvasY - click y in canvas pixels
 * @param {number} naturalW - natural width of the signature image
 * @param {number} naturalH - natural height of the signature image
 * @param {number} [scale=SCALE]
 * @returns {{ pdfX: number, pdfY: number, sigW: number, sigH: number }}
 */
function computePlacement(canvasX, canvasY, naturalW, naturalH, scale = SCALE) {
  const sigW = 100;
  const ratio = naturalH / naturalW;
  const sigH = Math.min(sigW * ratio, 22);

  const pdfX = canvasX / scale - sigW / 2;
  const pdfY = canvasY / scale - sigH / 2;

  return { pdfX, pdfY, sigW, sigH };
}

/**
 * Build the signature-chip summary text.
 *
 * @param {Array<{ page: number }>} signatures
 * @returns {string}
 */
function buildSigSummary(signatures) {
  if (signatures.length === 0) return '';
  const pages = [...new Set(signatures.map(s => s.page))];
  return `${signatures.length} firma(s) en ${pages.length} página(s). Listo para descargar.`;
}

/**
 * Determine step-bar class names for each of the 4 steps.
 *
 * @param {number} activeStep - 1-based active step
 * @returns {Array<{ step: number, classes: string[] }>}
 */
function computeStepStates(activeStep) {
  return [1, 2, 3, 4].map(i => {
    const classes = [];
    if (i < activeStep) classes.push('done');
    if (i === activeStep) classes.push('active');
    return { step: i, classes };
  });
}

/**
 * Determine whether navigation buttons should be disabled.
 *
 * @param {number} current - current page number (1-based)
 * @param {number} total - total pages
 * @returns {{ prevDisabled: boolean, nextDisabled: boolean }}
 */
function pageNavState(current, total) {
  return {
    prevDisabled: current <= 1,
    nextDisabled: current >= total,
  };
}

/**
 * Build an array of chip descriptors from the signatures list.
 *
 * @param {Array<{ page: number }>} signatures
 * @returns {Array<{ label: string, index: number }>}
 */
function buildChips(signatures) {
  return signatures.map((s, i) => ({
    label: `✓ Firma en p.${s.page}`,
    index: i,
  }));
}

/**
 * Remove a signature by index (immutably).
 *
 * @param {Array<object>} signatures
 * @param {number} index
 * @returns {Array<object>}
 */
function removeSignature(signatures, index) {
  return signatures.filter((_, i) => i !== index);
}

/**
 * Filter signatures belonging to a specific page.
 *
 * @param {Array<{ page: number }>} signatures
 * @param {number} page
 * @returns {Array<object>}
 */
function signaturesForPage(signatures, page) {
  return signatures.filter(s => s.page === page);
}

/**
 * Apply drawing-context style to a canvas 2D context.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} color - CSS color
 * @param {number} lineWidth
 */
function applyCtxStyle(ctx, color, lineWidth) {
  if (!ctx) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

/**
 * Validate that a File object is a PDF.
 *
 * @param {File} file
 * @returns {boolean}
 */
function isPdfFile(file) {
  if (!file) return false;
  return file.type === 'application/pdf';
}

module.exports = {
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
};
