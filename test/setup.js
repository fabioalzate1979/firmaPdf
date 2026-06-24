/**
 * Jest setup: mock the Canvas 2D context for jsdom.
 *
 * jsdom does not implement HTMLCanvasElement.prototype.getContext
 * without the native `canvas` npm package. We provide a lightweight
 * mock so that our pure-logic tests can exercise trimCanvas, applyCtxStyle, etc.
 */

function createMockContext2D() {
  return {
    // Drawing state
    strokeStyle: '#000000',
    fillStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,

    // Path
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    closePath: jest.fn(),
    stroke: jest.fn(),
    fill: jest.fn(),
    arc: jest.fn(),
    rect: jest.fn(),

    // Rect
    clearRect: jest.fn(),
    fillRect: jest.fn(),
    strokeRect: jest.fn(),

    // Image
    drawImage: jest.fn(),

    // Pixel manipulation — returns transparent by default
    _imageData: null,
    getImageData(sx, sy, sw, sh) {
      if (this._imageData) return this._imageData;
      return {
        data: new Uint8ClampedArray(sw * sh * 4),
        width: sw,
        height: sh,
      };
    },
    putImageData: jest.fn(),
    createImageData(w, h) {
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },

    // Text
    measureText: jest.fn(() => ({ width: 0 })),
    fillText: jest.fn(),
    strokeText: jest.fn(),

    // Transform
    save: jest.fn(),
    restore: jest.fn(),
    translate: jest.fn(),
    rotate: jest.fn(),
    scale: jest.fn(),
    setTransform: jest.fn(),
    resetTransform: jest.fn(),
  };
}

// Patch HTMLCanvasElement.prototype.getContext to return our mock
const originalGetContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (type) {
  if (type === '2d') {
    if (!this._mockCtx) {
      this._mockCtx = createMockContext2D();
    }
    return this._mockCtx;
  }
  return originalGetContext.call(this, type);
};

// Patch toDataURL
HTMLCanvasElement.prototype.toDataURL = function () {
  return 'data:image/png;base64,MOCK';
};
