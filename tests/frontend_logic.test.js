'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC_DIR = path.resolve(__dirname, '..', 'src');
const INDEX_PATH = path.join(SRC_DIR, 'Index.html');
const STYLES_PATH = path.join(SRC_DIR, 'Styles.html');
const SCRIPTS_PATH = path.join(SRC_DIR, 'Scripts.html');

function extractScriptBlocks(htmlContent) {
  const blocks = [];
  const regex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(htmlContent)) !== null) {
    blocks.push(match[1]);
  }
  return blocks;
}

function loadFrontendScripts(extraGlobals = {}) {
  const rawHtml = fs.readFileSync(SCRIPTS_PATH, 'utf8');
  const blocks = extractScriptBlocks(rawHtml);
  assert.ok(blocks.length >= 1, 'Scripts.html must contain at least one <script> block');

  const context = vm.createContext({
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Date,
    RegExp,
    Error,
    URL,
    Promise,
    setTimeout,
    clearTimeout,
    Map,
    Set,
    encodeURIComponent,
    decodeURIComponent,
    ...extraGlobals
  });

  blocks.forEach((code, idx) => {
    const script = new vm.Script(code, { filename: `Scripts.html#${idx}` });
    script.runInContext(context);
  });

  return { context, blocks, rawHtml };
}

test('T1: Scripts.html compiles in node:vm without document/window and has zero Node-isms', () => {
  const { context, blocks } = loadFrontendScripts();
  const fullCode = blocks.join('\n');

  assert.equal(/\brequire\s*\(/.test(fullCode), false, 'Scripts.html must not call require()');
  assert.equal(/\bmodule\.exports\b/.test(fullCode), false, 'Scripts.html must not use module.exports');
  assert.equal(/^\s*(import|export)\s+/m.test(fullCode), false, 'Scripts.html must not use ES module import/export');

  assert.ok(context.MiniErpHelpers, 'MiniErpHelpers must be exposed');
  assert.equal(typeof context.calculateOrderEstimate, 'function');
  assert.equal(typeof context.computeResizeDimensions, 'function');
  assert.equal(typeof context.encodeCanvasWithFallback, 'function');
  assert.equal(typeof context.compressImageFile, 'function');
  assert.equal(typeof context.escapeHtml, 'function');
  assert.equal(typeof context.sanitizeHttpUrl, 'function');
  assert.equal(typeof context.normalizePhone, 'function');
  assert.equal(typeof context.normalizePhoneVN, 'function');
  assert.equal(typeof context.shouldHideNavForKeyboard, 'function');
});

test('T2: calculateOrderEstimate handles Admin profit, RBAC NhanVien omission, and DoanhThuThuan <= 0 guards', () => {
  const { context } = loadFrontendScripts();
  const calc = context.calculateOrderEstimate;

  // Admin normal profitable sale: (300000 - 20000 - 150000) * 2 = 260000; revenue = 560000; margin = 46.43%
  const adminRes = calc({
    soLuong: 2,
    giaBanThucTe: 300000,
    giamGiaPhiSan: 20000,
    giaVonBinhQuan: 150000,
    isAdmin: true
  });
  assert.equal(adminRes.valid, true);
  assert.equal(adminRes.tongTienHang, 600000);
  assert.equal(adminRes.tongGiamGia, 40000);
  assert.equal(adminRes.donGiaSauGiam, 280000);
  assert.equal(adminRes.doanhThuThuan, 560000);
  assert.equal(adminRes.thanhTien, 560000);
  assert.equal(adminRes.giaVonUocTinh, 300000);
  assert.equal(adminRes.loiNhuan, 260000);
  assert.equal(adminRes.bienLoiNhuan, 46.43);
  assert.equal(adminRes.isNonPositiveRevenue, false);

  // 100% voucher (DoanhThuThuan === 0) -> no NaN/Infinity
  const zeroRev = calc({
    soLuong: 1,
    giaBanThucTe: 200000,
    giamGiaPhiSan: 200000,
    giaVonBinhQuan: 100000
  }, true);
  assert.equal(zeroRev.doanhThuThuan, 0);
  assert.equal(zeroRev.loiNhuan, -100000);
  assert.equal(zeroRev.bienLoiNhuan, 0);
  assert.equal(Number.isFinite(zeroRev.bienLoiNhuan), true);
  assert.equal(zeroRev.isNonPositiveRevenue, true);

  // Discount exceeds price (DoanhThuThuan < 0) -> no positive margin sign inversion
  const negRev = calc({
    soLuong: 1,
    giaBanThucTe: 200000,
    giamGiaPhiSan: 220000,
    giaVonBinhQuan: 100000
  }, true);
  assert.equal(negRev.doanhThuThuan, -20000);
  assert.equal(negRev.loiNhuan, -120000);
  assert.equal(negRev.bienLoiNhuan, 0);
  assert.equal(negRev.isNonPositiveRevenue, true);

  // NhanVien (isAdmin: false) -> COGS/profit/margin strictly null
  const staffRes = calc({
    soLuong: 2,
    giaBanThucTe: 300000,
    giamGiaPhiSan: 20000,
    giaVonBinhQuan: 150000,
    isAdmin: false
  });
  assert.equal(staffRes.valid, true);
  assert.equal(staffRes.doanhThuThuan, 560000);
  assert.equal(staffRes.giaVonUocTinh, null);
  assert.equal(staffRes.giaVonThamKhao, null);
  assert.equal(staffRes.loiNhuan, null);
  assert.equal(staffRes.bienLoiNhuan, null);
  assert.equal(staffRes.bienLoiNhuanPct, null);

  // Invalid qty (0 / -1)
  assert.equal(calc({ soLuong: 0, giaBanThucTe: 100000, isAdmin: true }).valid, false);
  assert.equal(calc({ soLuong: -2, giaBanThucTe: 100000, isAdmin: true }).valid, false);
});

test('T3: computeResizeDimensions scales down >1000px and never upscales small images', () => {
  const { context } = loadFrontendScripts();
  const resize = context.computeResizeDimensions;

  const down = resize(2400, 1800, 1000);
  assert.equal(down.width, 1000);
  assert.equal(down.height, 750);
  assert.equal(down.resized, true);

  const same = resize(800, 600, 1000);
  assert.equal(same.width, 800);
  assert.equal(same.height, 600);
  assert.equal(same.resized, false);

  assert.throws(() => resize(0, 500, 1000));
  assert.throws(() => resize(500, -10, 1000));
});

test('T4: encodeCanvasWithFallback encodes WebP when supported and falls back to JPEG 0.82 on iOS Safari PNG return', () => {
  const { context } = loadFrontendScripts();
  const encode = context.encodeCanvasWithFallback;

  // WebP-capable browser (Android Chrome / Desktop)
  const webpCalls = [];
  const webpCanvas = {
    toDataURL(mime, q) {
      webpCalls.push({ mime, q });
      return 'data:image/webp;base64,UklGRh4AAABXRUJQ';
    }
  };
  const webpRes = encode(webpCanvas, 0.82);
  assert.equal(webpRes.mimeType, 'image/webp');
  assert.equal(webpRes.usedFallback, false);
  assert.equal(webpRes.base64Data, 'UklGRh4AAABXRUJQ');
  assert.deepEqual(webpCalls, [{ mime: 'image/webp', q: 0.82 }]);

  // iOS Safari silently returning data:image/png for WebP
  const safariCalls = [];
  const safariCanvas = {
    toDataURL(mime, q) {
      safariCalls.push({ mime, q });
      if (mime === 'image/webp') {
        return 'data:image/png;base64,iVBORw0KGgo=';
      }
      return 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    }
  };
  const safariRes = encode(safariCanvas, 0.82);
  assert.equal(safariRes.mimeType, 'image/jpeg');
  assert.equal(safariRes.usedFallback, true);
  assert.equal(safariRes.base64Data, '/9j/4AAQSkZJRg==');
  assert.deepEqual(safariCalls, [
    { mime: 'image/webp', q: 0.82 },
    { mime: 'image/jpeg', q: 0.82 }
  ]);
});

test('T5: compressImageFile handles createImageBitmap, OOM cleanup on success/failure, Image() fallback, and HEIC errors', async () => {
  const { context } = loadFrontendScripts();
  const compress = context.compressImageFile;

  // 5a: Bitmap path with alpha:false, white fill, bitmap.close(), and canvas 0x0 cleanup
  let closed = false;
  let drawCalls = [];
  let ctxOpts = null;
  let canvasRef = null;
  let bitmapArgs = null;

  const res = await compress(
    { name: 'photo.jpg', type: 'image/jpeg' },
    {
      createImageBitmap: async (file, opts) => {
        bitmapArgs = { file, opts };
        return {
          width: 4000,
          height: 3000,
          close() {
            closed = true;
          }
        };
      },
      createCanvas: () => {
        canvasRef = {
          width: 0,
          height: 0,
          getContext(kind, opts) {
            ctxOpts = { kind, opts };
            return {
              fillStyle: '',
              fillRect(x, y, w, h) {
                drawCalls.push(['fillRect', this.fillStyle, x, y, w, h]);
              },
              drawImage(_src, x, y, w, h) {
                drawCalls.push(['drawImage', x, y, w, h]);
              }
            };
          },
          toDataURL(mime) {
            return mime === 'image/webp'
              ? 'data:image/webp;base64,AAAA'
              : 'data:image/jpeg;base64,BBBB';
          }
        };
        return canvasRef;
      }
    }
  );

  assert.equal(bitmapArgs.opts.resizeWidth, 1000);
  assert.equal(bitmapArgs.opts.resizeQuality, 'medium');
  assert.equal(ctxOpts.kind, '2d');
  assert.equal(ctxOpts.opts.alpha, false);
  assert.equal(
    JSON.stringify(drawCalls),
    JSON.stringify([
      ['fillRect', '#FFFFFF', 0, 0, 1000, 750],
      ['drawImage', 0, 0, 1000, 750]
    ])
  );
  assert.equal(res.width, 1000);
  assert.equal(res.height, 750);
  assert.equal(res.mimeType, 'image/webp');
  assert.equal(closed, true);
  assert.equal(canvasRef.width, 0);
  assert.equal(canvasRef.height, 0);

  // 5b: OOM cleanup runs in finally even if toDataURL throws
  let errClosed = false;
  let errCanvas = null;
  await assert.rejects(
    () =>
      compress(
        { name: 'err.png', type: 'image/png' },
        {
          createImageBitmap: async () => ({
            width: 800,
            height: 600,
            close() {
              errClosed = true;
            }
          }),
          createCanvas: () => {
            errCanvas = {
              width: 0,
              height: 0,
              getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
              toDataURL() {
                throw new Error('Canvas tainted');
              }
            };
            return errCanvas;
          }
        }
      ),
    /Canvas tainted/
  );
  assert.equal(errClosed, true);
  assert.equal(errCanvas.width, 0);
  assert.equal(errCanvas.height, 0);

  // 5c: Image() + URL.createObjectURL fallback revokes ObjectURL
  let revokedUrl = '';
  class MockImage {
    set src(_v) {
      this.naturalWidth = 1200;
      this.naturalHeight = 600;
      if (this.onload) this.onload();
    }
  }
  const fbRes = await compress(
    { name: 'fallback.jpg', type: 'image/jpeg' },
    {
      createImageBitmap: null,
      Image: MockImage,
      URL: {
        createObjectURL: () => 'blob:mock-123',
        revokeObjectURL: (u) => {
          revokedUrl = u;
        }
      },
      createCanvas: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
        toDataURL: (mime) =>
          mime === 'image/webp' ? 'data:image/png;base64,PNG' : 'data:image/jpeg;base64,JPG'
      })
    }
  );
  assert.equal(revokedUrl, 'blob:mock-123');
  assert.equal(fbRes.mimeType, 'image/jpeg');
  assert.equal(fbRes.usedFallback, true);
  assert.equal(fbRes.width, 1000);
  assert.equal(fbRes.height, 500);

  // 5d: HEIC decode failure produces clear Vietnamese HEIC message
  class FailImage {
    set src(_v) {
      if (this.onerror) this.onerror(new Error('decode failed'));
    }
  }
  await assert.rejects(
    () =>
      compress(
        { name: 'IMG_001.HEIC', type: 'image/heic' },
        {
          createImageBitmap: async () => {
            throw new Error('unsupported');
          },
          Image: FailImage,
          URL: { createObjectURL: () => 'blob:heic', revokeObjectURL() {} }
        }
      ),
    /HEIC\/HEIF/
  );
});

test('T6: escapeHtml, sanitizeHttpUrl, normalizePhone, and computePurchaseLotCost work safely', () => {
  const { context } = loadFrontendScripts();

  assert.equal(
    context.escapeHtml(`<script>alert("x" & 'y')</script>`),
    '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
  );

  assert.equal(context.sanitizeHttpUrl('https://detail.1688.com/offer/123.html'), 'https://detail.1688.com/offer/123.html');
  assert.equal(context.sanitizeHttpUrl('http://xuongmay.vn/sp?id=1'), 'http://xuongmay.vn/sp?id=1');
  assert.equal(context.sanitizeHttpUrl('javascript:alert(1)'), '');
  assert.equal(context.sanitizeHttpUrl('  java\tscript:alert(1)'), '');
  assert.equal(context.sanitizeHttpUrl('data:text/html,<script>'), '');

  assert.equal(context.normalizePhone('+84 901.234.567'), '0901234567');
  assert.equal(context.normalizePhone('84901234567'), '0901234567');
  assert.equal(context.normalizePhone('0901-234-567'), '0901234567');
  assert.equal(context.normalizePhone('0841234567'), '0841234567');

  assert.equal(context.computePurchaseLotCost(10, 100000, 50000), 105000);
  assert.equal(context.computePurchaseLotCost(0, 100000, 50000), 0);
});

test('T7: shouldHideNavForKeyboard protects Android/iOS inputs from bottom-nav overlap', () => {
  const { context } = loadFrontendScripts();
  const hide = context.shouldHideNavForKeyboard;

  assert.equal(hide({ viewportHeight: 580, baselineHeight: 800 }), true);
  assert.equal(hide({ viewportHeight: 700, baselineHeight: 800, activeTagName: 'BODY' }), false);
  assert.equal(hide({ viewportHeight: 700, baselineHeight: 800, activeTagName: 'INPUT', activeInputType: 'number' }), true);
  assert.equal(hide({ viewportHeight: 700, baselineHeight: 800, activeTagName: 'TEXTAREA' }), true);
  assert.equal(hide({ viewportHeight: 700, baselineHeight: 800, activeTagName: 'SELECT' }), true);
  assert.equal(hide({ viewportHeight: 700, baselineHeight: 800, activeTagName: 'INPUT', activeInputType: 'checkbox' }), false);
  assert.equal(hide({ viewportHeight: 700, baselineHeight: 800, activeTagName: 'INPUT', activeInputType: 'file' }), false);
});

test('T8: Index.html & Scripts.html include GAS directives, all 5 modules, login gate, Card UI data-labels, and iOS/Android Install Guide', () => {
  const html = fs.readFileSync(INDEX_PATH, 'utf8');
  const scriptsHtml = fs.readFileSync(SCRIPTS_PATH, 'utf8');

  assert.ok(html.includes("<?!= include('Styles'); ?>"), 'Missing Styles include');
  assert.ok(html.includes("<?!= include('Scripts'); ?>"), 'Missing Scripts include');
  assert.ok(html.includes('id="login-gate"'), 'Missing login gate');
  assert.ok(html.includes('id="app-shell"'), 'Missing app-shell');

  // All 5 modules
  ['tab-dashboard', 'tab-products', 'tab-lots', 'tab-sales', 'tab-customers'].forEach((id) => {
    assert.ok(html.includes(`id="${id}"`), `Missing module section #${id}`);
  });

  assert.ok(html.includes('class="data-table data-table-to-cards"'), 'Missing responsive Card UI table class');
  assert.ok(scriptsHtml.includes('data-label='), 'Missing data-label attributes on dynamic table cells');
  assert.ok(html.includes('id="bottom-nav"'), 'Missing mobile bottom navigation bar');

  // Mobile Install Guide coverage (iOS Safari + Android Chrome + Samsung Internet)
  assert.ok(html.includes('id="modal-install-guide"'), 'Missing install guide modal');
  assert.ok(/Safari/i.test(html) && /Thêm vào MH chính|Add to Home Screen/i.test(html), 'Missing iOS Safari install steps');
  assert.ok(/Google Chrome/i.test(html) && /Thêm vào màn hình chính/i.test(html), 'Missing Android Chrome install steps');
  assert.ok(/Samsung Internet/i.test(html) && /Màn hình chờ/i.test(html), 'Missing Samsung Internet install steps');
  assert.ok(/\/exec/.test(html), 'Missing /exec Web Shortcut explanation');
});

test('T9: Styles.html implements Desktop/Mobile responsive layout, App Shell, 16px anti-zoom, 44px targets, safe-area & keyboard-open', () => {
  const css = fs.readFileSync(STYLES_PATH, 'utf8');

  assert.ok(css.includes('<style>') && css.includes('</style>'), 'Styles.html must be wrapped in <style>...</style>');
  assert.ok(css.includes('@media (max-width: 768px)'), 'Missing mobile media query');
  assert.ok(css.includes('.app-shell') && css.includes('position: fixed') && css.includes('inset: 0'), 'Missing rigid App Shell');
  assert.ok(css.includes('-webkit-overflow-scrolling: touch'), 'Missing iOS momentum scrolling');
  assert.ok(css.includes('.data-table-to-cards') && css.includes('attr(data-label)'), 'Missing Card UI transform');
  assert.ok(css.includes('.bottom-nav') && css.includes('max(8px, env(safe-area-inset-bottom, 8px))'), 'Missing safe-area bottom nav');
  assert.ok(/input,\s*select,\s*textarea\s*\{[\s\S]*?font-size:\s*16px/i.test(css), 'Missing 16px anti-zoom rule on inputs');
  assert.ok(css.includes('min-height: 44px'), 'Missing 44px minimum touch target');
  assert.ok(css.includes('touch-action: manipulation'), 'Missing touch-action: manipulation');
  assert.ok(css.includes('body.keyboard-open .bottom-nav'), 'Missing keyboard-open bottom-nav hide rule');
});

function createInteractiveFrontendHarness(apiHandlers, options = {}) {
  const elements = new Map();
  const docListeners = {};

  function makeClassList(el) {
    const set = new Set(el._className ? el._className.split(/\s+/).filter(Boolean) : []);
    return {
      add(...cls) { cls.forEach((c) => set.add(c)); },
      remove(...cls) { cls.forEach((c) => set.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains(c) { return set.has(c); },
      toString() { return Array.from(set).join(' '); }
    };
  }

  function makeEl(id, tagName = 'DIV', attrs = {}) {
    const el = {
      id,
      tagName: tagName.toUpperCase(),
      value: attrs.value || '',
      type: attrs.type || '',
      disabled: false,
      checked: false,
      readOnly: false,
      scrollTop: 0,
      innerHTML: '',
      textContent: '',
      options: [],
      files: [],
      _attrs: { ...attrs },
      _listeners: {},
      _children: [],
      parentNode: null,
      classList: null,
      appendChild(child) {
        this._children.push(child);
        if (child && typeof child === 'object') child.parentNode = this;
      },
      removeChild(child) {
        this._children = this._children.filter((c) => c !== child);
        if (child && typeof child === 'object') child.parentNode = null;
      },
      reset() { this.value = ''; },
      addEventListener(ev, fn) {
        if (!this._listeners[ev]) this._listeners[ev] = [];
        this._listeners[ev].push(fn);
      },
      dispatch(ev, extra = {}) {
        const list = this._listeners[ev] || [];
        const evt = {
          target: this,
          preventDefault() {},
          ...extra
        };
        list.forEach((fn) => fn.call(this, evt));
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this._attrs, name) ? this._attrs[name] : null;
      },
      setAttribute(name, val) {
        this._attrs[name] = String(val);
      },
      closest(sel) {
        if (sel === '[data-action]' && this._attrs['data-action']) return this;
        return null;
      }
    };
    el.classList = makeClassList(el);
    if (id) elements.set(id, el);
    return el;
  }

  const ids = [
    ['boot-loading', 'DIV'], ['login-gate', 'DIV'], ['login-error', 'DIV'], ['app-shell', 'DIV'],
    ['app-main', 'MAIN'], ['header-user-name', 'SPAN'], ['header-role-badge', 'SPAN'],
    ['toast-container', 'DIV'], ['login-form', 'FORM'], ['login-email', 'INPUT'], ['login-pin', 'INPUT'],
    ['btn-login-submit', 'BUTTON'], ['dashboard-kpis', 'DIV'], ['dashboard-admin-actions', 'DIV'],
    ['dashboard-low-stock', 'DIV'], ['dashboard-top-products', 'DIV'], ['archive-year-input', 'INPUT', { value: '2025' }],
    ['btn-archive-year', 'BUTTON'], ['archive-result', 'DIV'],
    ['product-search', 'INPUT'], ['product-filter-category', 'SELECT'], ['product-filter-status', 'SELECT'],
    ['product-filter-lowstock', 'INPUT'], ['products-thead', 'THEAD'], ['products-tbody', 'TBODY'],
    ['product-form', 'FORM'], ['btn-save-product', 'BUTTON'],
    ['prod-is-update', 'INPUT', { value: 'false' }], ['prod-masp', 'INPUT'], ['prod-tensp', 'INPUT'],
    ['prod-danhmuc', 'INPUT'], ['prod-mausize', 'INPUT'], ['prod-giaban', 'INPUT', { value: '0' }],
    ['prod-tontoithieu', 'INPUT', { value: '5' }], ['prod-trangthai', 'SELECT', { value: 'DangBan' }],
    ['prod-anhdaidien', 'INPUT'],
    ['modal-product', 'DIV', { class: 'hidden' }], ['modal-gallery', 'DIV', { class: 'hidden' }],
    ['modal-customer', 'DIV', { class: 'hidden' }],
    ['gallery-masp', 'INPUT'], ['gallery-title', 'H3'], ['gallery-file-input', 'INPUT'],
    ['gallery-upload-status', 'DIV'], ['gallery-grid', 'DIV'],
    ['gallery-upload-form', 'FORM'], ['btn-upload-images', 'BUTTON'],
    ['lot-filter-masp', 'SELECT'], ['lot-form-container', 'DIV'], ['lots-import-panel', 'DIV'],
    ['lots-suppliers-panel', 'DIV'], ['lots-thead', 'THEAD'], ['lots-tbody', 'TBODY'],
    ['suppliers-tbody', 'TBODY'], ['supplier-form', 'FORM'], ['sup-masp', 'SELECT'],
    ['btn-save-supplier', 'BUTTON'],
    ['sale-masp', 'SELECT'], ['sale-makh', 'SELECT'], ['sale-soluong', 'INPUT', { value: '1' }],
    ['sale-giaban', 'INPUT', { value: '0' }], ['sale-giamgia', 'INPUT', { value: '0' }],
    ['sale-ghichu', 'INPUT'], ['sales-stock-badge', 'DIV'], ['sales-stock-error', 'DIV'],
    ['sales-live-preview', 'DIV'], ['btn-submit-order', 'BUTTON'], ['order-search', 'INPUT'],
    ['order-filter-status', 'SELECT'], ['orders-thead', 'THEAD'], ['orders-tbody', 'TBODY'],
    ['sales-order-form', 'FORM'], ['customer-search', 'INPUT'], ['customer-filter-group', 'SELECT'],
    ['customers-tbody', 'TBODY'], ['customer-form', 'FORM'], ['btn-save-customer', 'BUTTON'],
    ['modal-users', 'DIV'], ['users-tbody', 'TBODY'], ['user-form', 'FORM'],
    ['user-email', 'INPUT'], ['user-hoten', 'INPUT'], ['user-vaitro', 'SELECT', { value: 'NhanVien' }],
    ['user-pin', 'INPUT'], ['user-trangthai', 'SELECT', { value: 'Active' }], ['btn-save-user', 'BUTTON']
  ];
  ids.forEach(([id, tag, attrs]) => makeEl(id, tag, attrs));
  if (Array.isArray(options.initialHiddenIds)) {
    options.initialHiddenIds.forEach((id) => {
      const el = elements.get(id);
      if (el) el.classList.add('hidden');
    });
  }

  const localStorageMock = {
    _map: new Map(),
    getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
    setItem(k, v) { this._map.set(k, String(v)); },
    removeItem(k) { this._map.delete(k); }
  };
  if (options.initialToken) {
    localStorageMock.setItem('erp_session_token', options.initialToken);
  }

  const documentMock = {
    readyState: 'complete',
    body: makeEl('', 'BODY'),
    getElementById(id) { return elements.get(id) || null; },
    createElement(tag) { return makeEl('', tag); },
    querySelectorAll() { return []; },
    addEventListener(ev, fn) {
      if (!docListeners[ev]) docListeners[ev] = [];
      docListeners[ev].push(fn);
    }
  };

  function makeRunner() {
    let onSuccess = () => {};
    let onFailure = () => {};
    const runner = {
      withSuccessHandler(fn) { onSuccess = fn; return runner; },
      withFailureHandler(fn) { onFailure = fn; return runner; }
    };
    Object.keys(apiHandlers).forEach((fnName) => {
      runner[fnName] = (...args) => {
        Promise.resolve()
          .then(() => apiHandlers[fnName](...args))
          .then((res) => onSuccess(res))
          .catch((err) => onFailure(err));
      };
    });
    return runner;
  }

  const windowMock = {
    innerHeight: 800,
    confirm: () => true,
    addEventListener() {}
  };

  const { context } = loadFrontendScripts({
    document: documentMock,
    window: windowMock,
    localStorage: localStorageMock,
    google: {
      script: {
        run: new Proxy({}, {
          get(_t, prop) {
            if (prop === 'withSuccessHandler') {
              return (fn) => makeRunner().withSuccessHandler(fn);
            }
            if (prop === 'withFailureHandler') {
              return (fn) => makeRunner().withFailureHandler(fn);
            }
            return undefined;
          }
        })
      }
    }
  });

  const flushPromises = () => new Promise((r) => setTimeout(r, 15));

  function clickAction(action, attrs = {}) {
    const btn = makeEl('', 'BUTTON', { 'data-action': action, ...attrs });
    (docListeners.click || []).forEach((fn) => fn({ target: btn }));
    return btn;
  }

  return { context, elements, clickAction, flushPromises, localStorage: localStorageMock };
}

test('T10: compressImageFile does not upscale images narrower than maxWidth via createImageBitmap', async () => {
  const { context } = loadFrontendScripts();
  const compress = context.compressImageFile;
  const bitmapCalls = [];

  const res = await compress(
    { name: 'small.jpg', type: 'image/jpeg' },
    {
      maxWidth: 1000,
      createImageBitmap: async (src, opts) => {
        bitmapCalls.push({ src, opts });
        if (opts && opts.resizeWidth) {
          return {
            width: opts.resizeWidth,
            height: Math.round((src.height * opts.resizeWidth) / src.width),
            close() {}
          };
        }
        return { width: 300, height: 200, close() {} };
      },
      createCanvas: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ fillStyle: '', fillRect() {}, drawImage() {} }),
        toDataURL: () => 'data:image/webp;base64,AAAA'
      })
    }
  );

  assert.equal(bitmapCalls.length, 1);
  assert.equal(bitmapCalls[0].opts, undefined);
  assert.equal(res.width, 300);
  assert.equal(res.height, 200);
});

test('T11: compressImageFile revokes ObjectURL when Image.onerror fires', async () => {
  const { context } = loadFrontendScripts();
  const compress = context.compressImageFile;
  const revokedUrls = [];

  class FailImage {
    set src(_v) {
      if (this.onerror) this.onerror(new Error('corrupt image'));
    }
  }

  await assert.rejects(
    () =>
      compress(
        { name: 'corrupt.jpg', type: 'image/jpeg' },
        {
          createImageBitmap: null,
          Image: FailImage,
          URL: {
            createObjectURL: () => 'blob:corrupt-123',
            revokeObjectURL: (u) => {
              revokedUrls.push(u);
            }
          }
        }
      ),
    /Không thể giải mã tệp ảnh/
  );
  assert.deepEqual(revokedUrls, ['blob:corrupt-123']);
});

test('T12: archive-year persists archive result and safe links across loadBootstrapData and clears on logout', async () => {
  const bootstrapPayload = {
    ok: true,
    data: {
      user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
      dashboard: { doanhThu: 0, soDon: 0, loiNhuan: 0, bienLoiNhuan: 0, lowStockProducts: [], topProducts: [] },
      products: [],
      customers: [],
      suppliers: [],
      recentOrders: [],
      recentLots: []
    }
  };
  const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({ ok: true, data: { authenticated: true, user: bootstrapPayload.data.user, authMode: 'PIN' } }),
    apiGetBootstrapData: () => bootstrapPayload,
    apiListCustomers: () => ({ ok: true, data: [] }),
    apiArchiveYear: (_tok, yr) => ({
      ok: true,
      data: {
        year: yr,
        archivedOrders: 12,
        archivedLots: 4,
        archiveUrl: 'https://docs.google.com/spreadsheets/d/archive123',
        exportXlsxUrl: 'https://docs.google.com/spreadsheets/d/archive123/export?format=xlsx'
      }
    })
  });

  await flushPromises();
  clickAction('archive-year');
  await flushPromises();

  const adminActionsHtml = elements.get('dashboard-admin-actions').innerHTML;
  assert.ok(adminActionsHtml.includes('id="archive-result" class="alert-box alert-info"'));
  assert.ok(!adminActionsHtml.includes('id="archive-result" class="alert-box alert-info hidden"'));
  assert.ok(adminActionsHtml.includes('12 đơn bán, 4 lô hàng'));
  assert.ok(adminActionsHtml.includes('https://docs.google.com/spreadsheets/d/archive123'));
  assert.ok(adminActionsHtml.includes('export?format=xlsx'));

  context.clearClientSession();
  assert.equal(context.state.lastArchiveResult, null);
  assert.equal(elements.get('dashboard-admin-actions').innerHTML, '');
});

test('T13: Customer soDon and tongChiTieu use server-aggregated apiListCustomers beyond 50-order recentOrders cap', async () => {
  const recentOrders50 = Array.from({ length: 50 }, (_, idx) => ({
    MaDon: `DON_${idx}`,
    NgayBan: '2026-12-01',
    MaKH: 'KH_VIP1',
    TenKH: 'Nguyễn Thị Hoa',
    MaSP: 'SP01',
    SoLuong: 1,
    GiaBanThucTe: 200000,
    GiamGia_PhiSan: 0,
    TrangThaiDon: 'HoanThanh'
  }));
  let listCustCalls = 0;

  const { elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
    }),
    apiGetBootstrapData: () => ({
      ok: true,
      data: {
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 10600000, soDon: 53, loiNhuan: 0, bienLoiNhuan: 0, lowStockProducts: [], topProducts: [] },
        products: [],
        customers: [{ MaKH: 'KH_VIP1', TenKH: 'Nguyễn Thị Hoa', SoDienThoai: '0901234567', NhomKH: 'VIP', GhiChu: '' }],
        suppliers: [],
        recentOrders: recentOrders50,
        recentLots: []
      }
    }),
    apiListCustomers: () => {
      listCustCalls += 1;
      return {
        ok: true,
        data: [{
          MaKH: 'KH_VIP1',
          TenKH: 'Nguyễn Thị Hoa',
          SoDienThoai: '0901234567',
          NhomKH: 'VIP',
          GhiChu: '',
          soDon: 53,
          tongChiTieu: 10600000
        }]
      };
    }
  });

  await flushPromises();
  const tbodyHtml = elements.get('customers-tbody').innerHTML;
  assert.ok(listCustCalls >= 1);
  assert.ok(tbodyHtml.includes('<td data-label="Số đơn" class="num">53</td>'), `Expected 53 orders, got: ${tbodyHtml}`);
  assert.ok(tbodyHtml.includes('10.600.000'), `Expected 10.600.000 spend, got: ${tbodyHtml}`);

  clickAction('switch-tab', { 'data-tab': 'customers' });
  await flushPromises();
  assert.ok(listCustCalls >= 2);
});

test('T13b: renderCustomersModule falls back to state.orders when server soDon/tongChiTieu are absent', async () => {
  const { context, elements, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
    }),
    apiGetBootstrapData: () => ({
      ok: true,
      data: {
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 500000, soDon: 2, loiNhuan: 0, bienLoiNhuan: 0, lowStockProducts: [], topProducts: [] },
        products: [],
        customers: [{ MaKH: 'KH_FB', TenKH: 'Khách Fallback', SoDienThoai: '0909999888', NhomKH: 'Lẻ', GhiChu: '' }],
        suppliers: [],
        recentOrders: [
          { MaDon: 'D1', MaKH: 'KH_FB', MaSP: 'SP1', SoLuong: 2, GiaBanThucTe: 150000, GiamGia_PhiSan: 0, TrangThaiDon: 'HoanThanh' },
          { MaDon: 'D2', MaKH: 'KH_FB', MaSP: 'SP1', SoLuong: 1, GiaBanThucTe: 200000, GiamGia_PhiSan: 0, TrangThaiDon: 'HoanThanh' },
          { MaDon: 'D3', MaKH: 'KH_FB', MaSP: 'SP1', SoLuong: 1, GiaBanThucTe: 200000, GiamGia_PhiSan: 0, TrangThaiDon: 'DaHuy' }
        ],
        recentLots: []
      }
    })
  });

  await flushPromises();
  assert.equal(context.state.customers[0].soDon, undefined);
  const tbodyHtml = elements.get('customers-tbody').innerHTML;
  assert.ok(tbodyHtml.includes('<td data-label="Số đơn" class="num">2</td>'), `Expected 2 orders fallback, got: ${tbodyHtml}`);
  assert.ok(tbodyHtml.includes('500.000'), `Expected 500.000 spend fallback, got: ${tbodyHtml}`);
});

test('T14: cancel-order button re-enables after transient apiCancelSalesOrder error', async () => {
  const { context, clickAction, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
    }),
    apiGetBootstrapData: () => ({
      ok: true,
      data: {
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 0, soDon: 0, loiNhuan: 0, bienLoiNhuan: 0, lowStockProducts: [], topProducts: [] },
        products: [],
        customers: [],
        suppliers: [],
        recentOrders: [],
        recentLots: []
      }
    }),
    apiListCustomers: () => ({ ok: true, data: [] }),
    apiCancelSalesOrder: () => ({ ok: false, code: 'LOCK_TIMEOUT', message: 'Hệ thống đang bận' })
  });

  await flushPromises();
  const btn = clickAction('cancel-order', { 'data-madon': 'DON_001' });
  assert.equal(btn.disabled, true);
  await flushPromises();
  assert.equal(btn.disabled, false);
  assert.equal(context.state.locks.cancelOrder, false);
});

test('T15: user-form dispatches update for mixed-case PhanQuyen email instead of create', async () => {
  const calls = [];
  const { context, elements, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
    }),
    apiGetBootstrapData: () => ({
      ok: true,
      data: {
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 0, soDon: 0, loiNhuan: 0, bienLoiNhuan: 0, lowStockProducts: [], topProducts: [] },
        products: [],
        customers: [],
        suppliers: [],
        recentOrders: [],
        recentLots: []
      }
    }),
    apiListCustomers: () => ({ ok: true, data: [] }),
    apiManageUsers: (_tok, action, dto) => {
      calls.push({ action, dto });
      if (action === 'list') {
        return {
          ok: true,
          data: [{ Email: 'Staff.Mixed@Shop.vn', HoTen: 'Mixed Case Staff', VaiTro: 'NhanVien', TrangThai: 'Active' }]
        };
      }
      return { ok: true, data: dto };
    }
  });

  await flushPromises();
  context.state.users = [{ email: 'Staff.Mixed@Shop.vn', hoTen: 'Mixed Case Staff', vaiTro: 'NhanVien', trangThai: 'Active' }];
  elements.get('user-email').value = 'staff.mixed@shop.vn';
  elements.get('user-hoten').value = 'Updated Name';
  elements.get('user-vaitro').value = 'NhanVien';
  elements.get('user-pin').value = '';
  elements.get('user-trangthai').value = 'Active';

  elements.get('user-form').dispatch('submit');
  await flushPromises();

  assert.equal(calls[0].action, 'update');
  assert.equal(calls[0].dto.email, 'staff.mixed@shop.vn');
  assert.equal(calls[0].dto.hoTen, 'Updated Name');
});

test('T16: Styles.html hides ::before and centers td.empty-state on mobile Card UI', () => {
  const css = fs.readFileSync(STYLES_PATH, 'utf8');
  assert.match(css, /table\.data-table-to-cards\s+td\.empty-state::before\s*\{[\s\S]*?display:\s*none/i);
  assert.match(css, /table\.data-table-to-cards\s+td\.empty-state\s*\{[\s\S]*?text-align:\s*center/i);
});

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('T17: loadBootstrapData vs switchTab(customers) mid-flight race preserves both bootstrap modules and fresh customers in both resolution orders', async () => {
  const makeBootPayload = (tonKho, maDon, doanhThu, custName, soDon) => ({
    ok: true,
    data: {
      user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
      dashboard: { doanhThu, soDon: 1, loiNhuan: 100000, bienLoiNhuan: 20, lowStockProducts: [], topProducts: [] },
      products: [{ MaSP: 'SP01', TenSP: 'Áo sơ mi', DanhMuc: 'Áo', MauSize: 'Trắng/M', GiaBanNiemYet: 300000, GiaVonBinhQuan: 150000, TonKho: tonKho, TonToiThieu: 2, TrangThai: 'DangBan' }],
      customers: [{ MaKH: 'KH01', TenKH: custName, SoDienThoai: '0901111111', NhomKH: 'Lẻ', GhiChu: '', soDon, tongChiTieu: 100000 }],
      suppliers: [],
      recentOrders: [{ MaDon: maDon, NgayBan: '2026-12-03', MaKH: 'KH01', TenKH: custName, MaSP: 'SP01', SoLuong: 1, GiaBanThucTe: doanhThu, GiamGia_PhiSan: 0, TrangThaiDon: 'HoanThanh' }],
      recentLots: []
    }
  });

  // T17a: switchTab('customers') apiListCustomers resolves BEFORE loadBootstrapData resolves
  {
    let bootCall = 0;
    let custCall = 0;
    const deferredBoot = createDeferred();
    const deferredBootCust = createDeferred();

    const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
      apiGetSessionInfo: () => ({
        ok: true,
        data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
      }),
      apiGetBootstrapData: () => {
        bootCall += 1;
        if (bootCall === 1) return makeBootPayload(10, 'D_INIT', 100000, 'InitCust', 1);
        return deferredBoot.promise;
      },
      apiListCustomers: () => {
        custCall += 1;
        if (custCall === 1) return { ok: true, data: [{ MaKH: 'KH01', TenKH: 'InitCust', SoDienThoai: '0901111111', NhomKH: 'Lẻ', soDon: 1, tongChiTieu: 100000 }] };
        if (custCall === 2) return deferredBootCust.promise;
        return { ok: true, data: [{ MaKH: 'KH01', TenKH: 'FreshTab', SoDienThoai: '0901111111', NhomKH: 'VIP', soDon: 55, tongChiTieu: 9900000 }] };
      }
    });

    await flushPromises();
    clickAction('refresh-all');
    await Promise.resolve();
    clickAction('switch-tab', { 'data-tab': 'customers' });
    await flushPromises();

    // switchTab's fresh customer list already arrived
    assert.equal(context.state.customers[0].TenKH, 'FreshTab');
    assert.equal(context.state.customers[0].soDon, 55);

    // Now resolve the slower loadBootstrapData with newer products/orders/dashboard and stale customers
    deferredBootCust.resolve({ ok: true, data: [{ MaKH: 'KH01', TenKH: 'StaleBootCust', SoDienThoai: '0901111111', NhomKH: 'Lẻ', soDon: 2, tongChiTieu: 200000 }] });
    deferredBoot.resolve(makeBootPayload(5, 'D_NEW', 500000, 'StaleBootCust', 2));
    await flushPromises();

    assert.equal(elements.get('app-shell').classList.contains('hidden'), false);
    assert.equal(context.state.products[0].TonKho, 5);
    assert.equal(context.state.orders[0].MaDon, 'D_NEW');
    assert.equal(context.state.dashboard.doanhThu, 500000);
    assert.equal(context.state.customers[0].TenKH, 'FreshTab');
    assert.equal(context.state.customers[0].soDon, 55);
    assert.ok(elements.get('customers-tbody').innerHTML.includes('FreshTab'));
  }

  // T17b: loadBootstrapData resolves BEFORE switchTab('customers') apiListCustomers resolves
  {
    let bootCall = 0;
    let custCall = 0;
    const deferredTabCust = createDeferred();

    const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
      apiGetSessionInfo: () => ({
        ok: true,
        data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
      }),
      apiGetBootstrapData: () => {
        bootCall += 1;
        if (bootCall === 1) return makeBootPayload(10, 'D_INIT', 100000, 'InitCust', 1);
        return makeBootPayload(7, 'D_FAST_BOOT', 700000, 'BootCust', 3);
      },
      apiListCustomers: () => {
        custCall += 1;
        if (custCall === 1) return { ok: true, data: [{ MaKH: 'KH01', TenKH: 'InitCust', SoDienThoai: '0901111111', NhomKH: 'Lẻ', soDon: 1, tongChiTieu: 100000 }] };
        if (custCall === 2) return { ok: true, data: [{ MaKH: 'KH01', TenKH: 'BootCust', SoDienThoai: '0901111111', NhomKH: 'Lẻ', soDon: 3, tongChiTieu: 300000 }] };
        return deferredTabCust.promise;
      }
    });

    await flushPromises();
    clickAction('refresh-all');
    clickAction('switch-tab', { 'data-tab': 'customers' });
    await flushPromises();

    // loadBootstrapData updated products/orders/dashboard immediately while leaving InitCust untouched (custSeq superseded)
    assert.equal(context.state.products[0].TonKho, 7);
    assert.equal(context.state.orders[0].MaDon, 'D_FAST_BOOT');
    assert.equal(context.state.dashboard.doanhThu, 700000);
    assert.equal(context.state.customers[0].TenKH, 'InitCust');

    // Now resolve the pending switchTab apiListCustomers
    deferredTabCust.resolve({ ok: true, data: [{ MaKH: 'KH01', TenKH: 'FreshTabB', SoDienThoai: '0901111111', NhomKH: 'VIP', soDon: 88, tongChiTieu: 8800000 }] });
    await flushPromises();

    assert.equal(context.state.customers[0].TenKH, 'FreshTabB');
    assert.equal(context.state.customers[0].soDon, 88);
    assert.ok(elements.get('customers-tbody').innerHTML.includes('FreshTabB'));
  }
});

test('T18: overlapping loadBootstrapData calls and out-of-order refreshDashboardOnly keep latest response only', async () => {
  let bootCall = 0;
  const slowBoot1 = createDeferred();
  const slowDashToday = createDeferred();

  const makeBoot = (tonKho, doanhThu) => ({
    ok: true,
    data: {
      user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
      dashboard: { doanhThu, soDon: 1, loiNhuan: 50000, bienLoiNhuan: 10, lowStockProducts: [], topProducts: [] },
      products: [{ MaSP: 'SP01', TenSP: 'Váy', DanhMuc: 'Váy', MauSize: 'S', GiaBanNiemYet: 300000, GiaVonBinhQuan: 150000, TonKho: tonKho, TonToiThieu: 2, TrangThai: 'DangBan' }],
      customers: [],
      suppliers: [],
      recentOrders: [],
      recentLots: []
    }
  });

  const { context, clickAction, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
    }),
    apiGetBootstrapData: () => {
      bootCall += 1;
      if (bootCall === 1) return makeBoot(1, 100);
      if (bootCall === 2) return slowBoot1.promise;
      return makeBoot(42, 900);
    },
    apiListCustomers: () => ({ ok: true, data: [] }),
    apiGetDashboard: (_tok, filter) => {
      if (filter && filter.period === 'today') return slowDashToday.promise;
      return { ok: true, data: { doanhThu: 2500000, soDon: 12, loiNhuan: 800000, bienLoiNhuan: 32, lowStockProducts: [], topProducts: [] } };
    }
  });

  await flushPromises();

  // Overlapping loadBootstrapData: Call #1 slow, Call #2 fast
  const p1 = context.loadBootstrapData();
  const p2 = context.loadBootstrapData();
  const r2 = await p2;
  assert.equal(r2.applied, true);
  assert.equal(context.state.products[0].TonKho, 42);
  assert.equal(context.state.dashboard.doanhThu, 900);

  slowBoot1.resolve(makeBoot(99, 100));
  const r1 = await p1;
  assert.equal(r1.applied, false);
  assert.equal(context.state.products[0].TonKho, 42);
  assert.equal(context.state.dashboard.doanhThu, 900);

  // Out-of-order refreshDashboardOnly: 'today' slow, 'all' fast
  clickAction('set-dashboard-period', { 'data-period': 'today' });
  clickAction('set-dashboard-period', { 'data-period': 'all' });
  await flushPromises();
  assert.equal(context.state.dashboard.doanhThu, 2500000);
  assert.equal(context.state.dashboard.soDon, 12);

  slowDashToday.resolve({ ok: true, data: { doanhThu: 111, soDon: 1, loiNhuan: 10, bienLoiNhuan: 9, lowStockProducts: [], topProducts: [] } });
  await flushPromises();
  assert.equal(context.state.dashboard.doanhThu, 2500000);
  assert.equal(context.state.dashboard.soDon, 12);
});

test('T19: mid-flight logout and rapid re-login as NhanVien isolate stale Admin responses and UNAUTHORIZED rejections', async () => {
  // T19a: logout mid-flight aborts pending refresh-all and refreshDashboardOnly without restoring app-shell or showing success toast
  {
    let bootCall = 0;
    const pendingBoot = createDeferred();
    const pendingDash = createDeferred();

    const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
      apiGetSessionInfo: () => ({
        ok: true,
        data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
      }),
      apiGetBootstrapData: () => {
        bootCall += 1;
        if (bootCall === 1) {
          return {
            ok: true,
            data: {
              user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
              dashboard: { doanhThu: 500000, soDon: 2, loiNhuan: 100000, bienLoiNhuan: 20, lowStockProducts: [], topProducts: [] },
              products: [{ MaSP: 'SP01', TenSP: 'AdminItem', DanhMuc: 'Áo', MauSize: 'S', GiaBanNiemYet: 100000, GiaVonBinhQuan: 50000, TonKho: 3, TonToiThieu: 1, TrangThai: 'DangBan' }],
              customers: [],
              suppliers: [],
              recentOrders: [],
              recentLots: []
            }
          };
        }
        return pendingBoot.promise;
      },
      apiListCustomers: () => ({ ok: true, data: [] }),
      apiGetDashboard: () => pendingDash.promise,
      apiLogout: () => ({ ok: true })
    });

    await flushPromises();
    context.openModal('modal-product');
    assert.equal(elements.get('modal-product').classList.contains('hidden'), false);

    clickAction('refresh-all');
    clickAction('set-dashboard-period', { 'data-period': 'today' });
    clickAction('logout');

    assert.equal(elements.get('modal-product').classList.contains('hidden'), true);
    assert.equal(context.state.user, null);

    pendingBoot.resolve({
      ok: true,
      data: {
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 999999, soDon: 9, loiNhuan: 300000, bienLoiNhuan: 30, lowStockProducts: [], topProducts: [] },
        products: [{ MaSP: 'SP_STALE', TenSP: 'Stale', DanhMuc: 'Áo', MauSize: 'M', GiaBanNiemYet: 200000, GiaVonBinhQuan: 100000, TonKho: 8, TonToiThieu: 1, TrangThai: 'DangBan' }],
        customers: [],
        suppliers: [],
        recentOrders: [],
        recentLots: []
      }
    });
    pendingDash.resolve({ ok: true, data: { doanhThu: 888888, soDon: 8, loiNhuan: 200000, bienLoiNhuan: 22, lowStockProducts: [], topProducts: [] } });
    await flushPromises();

    assert.equal(context.state.user, null);
    assert.equal(context.state.products.length, 0);
    assert.equal(context.state.dashboard.doanhThu, 0);
    assert.equal(elements.get('app-shell').classList.contains('hidden'), true);
    assert.equal(elements.get('login-gate').classList.contains('hidden'), false);
    const toastTexts = elements.get('toast-container')._children.map((c) => c.textContent);
    assert.equal(toastTexts.includes('Đã làm mới dữ liệu.'), false);
  }

  // T19b: rapid logout + re-login as NhanVien while Admin's bootstrap & customer fetches reject UNAUTHORIZED or resolve with Admin data
  {
    let bootCall = 0;
    let custCall = 0;
    const adminSlowBoot = createDeferred();
    const adminSlowCust = createDeferred();
    const adminRejectBoot = createDeferred();

    const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
      apiGetSessionInfo: () => ({
        ok: true,
        data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
      }),
      apiLogin: (email) => ({
        ok: true,
        data: { token: 'tok-staff', user: { email, hoTen: 'Nhân viên B', vaiTro: 'NhanVien' } }
      }),
      apiGetBootstrapData: (tok) => {
        bootCall += 1;
        if (bootCall === 1) {
          return {
            ok: true,
            data: {
              user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
              dashboard: { doanhThu: 100000, soDon: 1, loiNhuan: 50000, bienLoiNhuan: 50, lowStockProducts: [], topProducts: [] },
              products: [{ MaSP: 'SP_ADM', TenSP: 'Admin Init', DanhMuc: 'Áo', MauSize: 'M', GiaBanNiemYet: 100000, GiaVonBinhQuan: 50000, TonKho: 1, TonToiThieu: 1, TrangThai: 'DangBan' }],
              customers: [],
              suppliers: [],
              recentOrders: [],
              recentLots: []
            }
          };
        }
        if (tok !== 'tok-staff' && bootCall === 2) return adminSlowBoot.promise;
        if (tok !== 'tok-staff' && bootCall === 3) return adminRejectBoot.promise;
        return {
          ok: true,
          data: {
            user: { email: 'staff@shop.vn', hoTen: 'Nhân viên B', vaiTro: 'NhanVien' },
            dashboard: { doanhThu: 300000, soDon: 2, loiNhuan: null, bienLoiNhuan: null, lowStockProducts: [], topProducts: [] },
            products: [{ MaSP: 'SP_STAFF', TenSP: 'Sản phẩm Nhân viên', DanhMuc: 'Váy', MauSize: 'S', GiaBanNiemYet: 300000, TonKho: 12, TonToiThieu: 2, TrangThai: 'DangBan' }],
            customers: [{ MaKH: 'KH_STAFF', TenKH: 'Khách Nhân Viên', SoDienThoai: '0908888888', NhomKH: 'Lẻ', soDon: 2, tongChiTieu: 300000 }],
            suppliers: [],
            recentOrders: [],
            recentLots: []
          }
        };
      },
      apiListCustomers: (tok) => {
        custCall += 1;
        if (tok !== 'tok-staff' && custCall >= 2) return adminSlowCust.promise;
        if (tok === 'tok-staff') {
          return { ok: true, data: [{ MaKH: 'KH_STAFF', TenKH: 'Khách Nhân Viên', SoDienThoai: '0908888888', NhomKH: 'Lẻ', soDon: 2, tongChiTieu: 300000 }] };
        }
        return { ok: true, data: [] };
      },
      apiLogout: () => ({ ok: true })
    });

    await flushPromises();
    // Start 2 Admin requests + 1 Admin customer tab fetch while still Admin
    clickAction('refresh-all');
    const adminRejectPromise = context.loadBootstrapData();
    clickAction('switch-tab', { 'data-tab': 'customers' });

    // Rapid logout & re-login as NhanVien
    clickAction('logout');
    elements.get('login-email').value = 'staff@shop.vn';
    elements.get('login-pin').value = '123456';
    elements.get('login-form').dispatch('submit');
    await flushPromises();

    assert.equal(context.state.user.vaiTro, 'NhanVien');
    assert.equal(context.state.products[0].MaSP, 'SP_STAFF');

    // Now resolve/reject Admin's stale requests (including UNAUTHORIZED!)
    adminRejectBoot.resolve({ ok: false, code: 'UNAUTHORIZED', message: 'Phiên đã hết hạn' });
    adminSlowCust.resolve({ ok: false, code: 'UNAUTHORIZED', message: 'Phiên đã hết hạn' });
    adminSlowBoot.resolve({
      ok: true,
      data: {
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 9999999, soDon: 99, loiNhuan: 4000000, bienLoiNhuan: 40, lowStockProducts: [], topProducts: [] },
        products: [{ MaSP: 'SP_ADM_LEAK', TenSP: 'Admin Leak', DanhMuc: 'Áo', MauSize: 'L', GiaBanNiemYet: 900000, GiaVonBinhQuan: 400000, TonKho: 99, TonToiThieu: 1, TrangThai: 'DangBan' }],
        customers: [{ MaKH: 'KH_ADM_LEAK', TenKH: 'Admin Leak Cust', SoDienThoai: '0900000000', NhomKH: 'VIP', soDon: 99, tongChiTieu: 99000000 }],
        suppliers: [],
        recentOrders: [],
        recentLots: []
      }
    });
    const rejectedRes = await adminRejectPromise;
    assert.equal(rejectedRes.applied, false);
    await flushPromises();

    // NhanVien stays logged in with zero Admin data leakage
    assert.equal(context.state.user.vaiTro, 'NhanVien');
    assert.equal(context.state.user.email, 'staff@shop.vn');
    assert.equal(context.state.products[0].MaSP, 'SP_STAFF');
    assert.equal(context.state.customers[0].MaKH, 'KH_STAFF');
    assert.equal(context.state.dashboard.loiNhuan, null);
    assert.equal(elements.get('app-shell').classList.contains('hidden'), false);
    assert.equal(elements.get('login-gate').classList.contains('hidden'), true);
    assert.equal(elements.get('products-tbody').innerHTML.includes('SP_ADM_LEAK'), false);
    assert.equal(elements.get('customers-tbody').innerHTML.includes('Admin Leak Cust'), false);
  }
});

test('T20: openGalleryModal ignores out-of-order apiGetProductImages and loadBootstrapData Fix #2 handles UNAUTHORIZED vs INTERNAL_ERROR', async () => {
  const slowSp01 = createDeferred();
  let custMode = 'ok';
  let bootCall = 0;

  const { context, elements, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: { authenticated: true, user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }, authMode: 'PIN' }
    }),
    apiGetBootstrapData: () => {
      bootCall += 1;
      return {
        ok: true,
        data: {
          user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
          dashboard: { doanhThu: 0, soDon: 0, loiNhuan: 0, bienLoiNhuan: 0, lowStockProducts: [], topProducts: [] },
          products: [
            { MaSP: 'SP01', TenSP: 'SP 1', DanhMuc: 'Áo', MauSize: 'S', GiaBanNiemYet: 100000, TonKho: 5, TonToiThieu: 1, TrangThai: 'DangBan' },
            { MaSP: 'SP02', TenSP: 'SP 2', DanhMuc: 'Váy', MauSize: 'M', GiaBanNiemYet: 200000, TonKho: 5, TonToiThieu: 1, TrangThai: 'DangBan' }
          ],
          customers: [{ MaKH: 'KH_FALLBACK', TenKH: 'Khách Fallback', SoDienThoai: '0907777777', NhomKH: 'Lẻ', GhiChu: '' }],
          suppliers: [],
          recentOrders: [],
          recentLots: []
        }
      };
    },
    apiListCustomers: () => {
      if (custMode === 'internal') {
        return { ok: false, code: 'INTERNAL_ERROR', message: 'Transient error' };
      }
      if (custMode === 'unauth') {
        return { ok: false, code: 'UNAUTHORIZED', message: 'Expired session' };
      }
      return { ok: true, data: [] };
    },
    apiGetProductImages: (_tok, maSp) => {
      if (maSp === 'SP01') return slowSp01.promise;
      return { ok: true, data: [{ ID_Anh: 'IMG_SP02', MaSP: 'SP02', LoaiAnh: 'AnhMau', FileID: 'F_SP02', ThuTu: 1 }] };
    }
  });

  await flushPromises();

  // Out-of-order openGalleryModal('SP01') slow vs openGalleryModal('SP02') fast
  const pGal1 = context.openGalleryModal('SP01');
  const pGal2 = context.openGalleryModal('SP02');
  assert.equal(await pGal2, true);
  assert.equal(context.state.galleryMaSp, 'SP02');
  assert.equal(context.state.galleryImages.length, 1);
  assert.equal(context.state.galleryImages[0].ID_Anh, 'IMG_SP02');

  slowSp01.resolve({ ok: true, data: [{ ID_Anh: 'IMG_SP01_STALE', MaSP: 'SP01', LoaiAnh: 'AnhMau', FileID: 'F_SP01', ThuTu: 1 }] });
  assert.equal(await pGal1, false);
  assert.equal(context.state.galleryMaSp, 'SP02');
  assert.equal(context.state.galleryImages.length, 1);
  assert.equal(context.state.galleryImages[0].ID_Anh, 'IMG_SP02');
  assert.equal(elements.get('gallery-grid').innerHTML.includes('F_SP01'), false);

  // Fix #2: INTERNAL_ERROR on apiListCustomers falls back to d.customers
  custMode = 'internal';
  const bootFallbackRes = await context.loadBootstrapData();
  assert.equal(bootFallbackRes.applied, true);
  assert.equal(context.state.customers[0].MaKH, 'KH_FALLBACK');

  // Fix #2: UNAUTHORIZED on apiListCustomers in active session triggers handleApiError -> logout
  custMode = 'unauth';
  await assert.rejects(() => context.loadBootstrapData(), /Expired session/);
  // Simulate refresh-all UI path invoking handleApiError on UNAUTHORIZED
  await context.loadBootstrapData().catch((err) => context.handleApiError(err, 'Err'));
  assert.equal(context.state.user, null);
  assert.equal(elements.get('login-gate').classList.contains('hidden'), false);
  assert.ok(bootCall >= 3);
});

test('T21: initApp recovers to login gate and clears session when apiGetSessionInfo succeeds and apiGetBootstrapData rejects', async () => {
  for (const errPayload of [
    { ok: false, code: 'INTERNAL_ERROR', message: 'Transient backend error' },
    { ok: false, code: 'UNAUTHORIZED', message: 'Token revoked' }
  ]) {
    const { context, elements, flushPromises, localStorage } = createInteractiveFrontendHarness(
      {
        apiGetSessionInfo: () => ({
          ok: true,
          data: {
            authenticated: true,
            authMode: 'PIN',
            user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }
          }
        }),
        apiGetBootstrapData: () => errPayload,
        apiListCustomers: () => ({ ok: true, data: [] })
      },
      {
        initialToken: 'stale-boot-token',
        initialHiddenIds: ['login-gate', 'app-shell']
      }
    );

    await flushPromises();

    assert.equal(context.state.user, null);
    assert.equal(context.state.token, '');
    assert.equal(localStorage.getItem('erp_session_token'), null);
    assert.equal(elements.get('boot-loading').classList.contains('hidden'), true);
    assert.equal(elements.get('login-gate').classList.contains('hidden'), false);
    assert.equal(elements.get('app-shell').classList.contains('hidden'), true);
  }
});

test('T22: cross-session mutation lock and sales-order-form preview isolation across logout and re-login', async () => {
  let saveCalls = 0;
  let orderCalls = 0;
  const adminSaveDeferred = createDeferred();
  const staffSaveDeferred = createDeferred();
  const adminOrderDeferred = createDeferred();
  const staffOrderDeferred = createDeferred();

  const makeBoot = (vaiTro, email) => ({
    ok: true,
    data: {
      user: { email, hoTen: vaiTro === 'Admin' ? 'Admin' : 'Nhân viên', vaiTro },
      dashboard: {
        doanhThu: 0,
        soDon: 0,
        loiNhuan: vaiTro === 'Admin' ? 0 : null,
        bienLoiNhuan: vaiTro === 'Admin' ? 0 : null,
        lowStockProducts: [],
        topProducts: []
      },
      products: [
        {
          MaSP: 'SP01',
          TenSP: 'Áo sơ mi',
          DanhMuc: 'Áo',
          MauSize: 'Trắng/M',
          GiaBanNiemYet: 300000,
          GiaVonBinhQuan: vaiTro === 'Admin' ? 150000 : null,
          TonKho: 10,
          TonToiThieu: 2,
          TrangThai: 'DangBan'
        }
      ],
      customers: [{ MaKH: 'KH01', TenKH: 'Khách A', SoDienThoai: '0901111111', NhomKH: 'Lẻ' }],
      suppliers: [],
      recentOrders: [],
      recentLots: []
    }
  });

  const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: {
        authenticated: true,
        authMode: 'PIN',
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }
      }
    }),
    apiLogin: (email) => ({
      ok: true,
      data: {
        token: 'tok-staff',
        user: { email, hoTen: 'Nhân viên', vaiTro: 'NhanVien' }
      }
    }),
    apiGetBootstrapData: (tok) => (tok === 'tok-staff' ? makeBoot('NhanVien', 'staff@shop.vn') : makeBoot('Admin', 'admin@shop.vn')),
    apiListCustomers: () => ({ ok: true, data: [{ MaKH: 'KH01', TenKH: 'Khách A', SoDienThoai: '0901111111', NhomKH: 'Lẻ' }] }),
    apiLogout: () => ({ ok: true }),
    apiSaveProduct: (tok) => {
      saveCalls += 1;
      if (tok !== 'tok-staff' && saveCalls === 1) return adminSaveDeferred.promise;
      return staffSaveDeferred.promise;
    },
    apiCreateSalesOrder: (tok) => {
      orderCalls += 1;
      if (tok !== 'tok-staff' && orderCalls === 1) return adminOrderDeferred.promise;
      return staffOrderDeferred.promise;
    }
  });

  await flushPromises();

  // 1. Admin submits product-form and sales-order-form (both pending)
  elements.get('prod-masp').value = 'SP_ADM';
  elements.get('prod-tensp').value = 'Sản phẩm Admin';
  elements.get('product-form').dispatch('submit');
  assert.equal(context.state.locks.saveProduct, true);
  assert.equal(elements.get('btn-save-product').disabled, true);

  elements.get('sale-makh').value = 'KH01';
  elements.get('sale-masp').value = 'SP01';
  elements.get('sale-soluong').value = '1';
  elements.get('sale-giaban').value = '300000';
  elements.get('sales-order-form').dispatch('submit');
  assert.equal(context.state.locks.createOrder, true);
  assert.equal(elements.get('btn-submit-order').disabled, true);
  await flushPromises();
  assert.equal(saveCalls, 1);
  assert.equal(orderCalls, 1);

  // 2. Admin logs out mid-flight -> locks & buttons must reset, preview cleared
  clickAction('logout');
  assert.equal(context.state.locks.saveProduct, false);
  assert.equal(context.state.locks.createOrder, false);
  assert.equal(elements.get('btn-save-product').disabled, false);
  assert.equal(elements.get('btn-submit-order').disabled, false);
  assert.equal(elements.get('sales-live-preview').innerHTML, '');

  // 3. NhanVien logs in and submits both product-form and sales-order-form
  elements.get('login-email').value = 'staff@shop.vn';
  elements.get('login-pin').value = '123456';
  elements.get('login-form').dispatch('submit');
  await flushPromises();
  assert.equal(context.state.user.vaiTro, 'NhanVien');

  elements.get('prod-masp').value = 'SP_STF';
  elements.get('prod-tensp').value = 'Sản phẩm NV';
  elements.get('product-form').dispatch('submit');
  await flushPromises();
  assert.equal(saveCalls, 2);
  assert.equal(context.state.locks.saveProduct, true);
  assert.equal(elements.get('btn-save-product').disabled, true);

  // Admin's stale saveProduct settles -> must NOT unlock NhanVien's saveProduct
  adminSaveDeferred.resolve({ ok: true, data: { MaSP: 'SP_ADM' } });
  await flushPromises();
  assert.equal(context.state.locks.saveProduct, true);
  assert.equal(elements.get('btn-save-product').disabled, true);

  // NhanVien's saveProduct settles -> unlocks cleanly
  staffSaveDeferred.resolve({ ok: true, data: { MaSP: 'SP_STF' } });
  await flushPromises();
  assert.equal(context.state.locks.saveProduct, false);
  assert.equal(elements.get('btn-save-product').disabled, false);

  // NhanVien submits sales-order-form while Admin's pre-logout sales-order-form is still pending
  elements.get('sale-makh').value = 'KH01';
  elements.get('sale-masp').value = 'SP01';
  elements.get('sale-soluong').value = '1';
  elements.get('sale-giaban').value = '300000';
  elements.get('sales-order-form').dispatch('submit');
  await flushPromises();
  assert.equal(orderCalls, 2);
  assert.equal(context.state.locks.createOrder, true);
  assert.equal(elements.get('btn-submit-order').disabled, true);

  const previewSentinel = '<div data-staff-sentinel="1">NV Preview</div>';
  elements.get('sales-live-preview').innerHTML = previewSentinel;

  // Admin's pre-logout sales-order-form settles -> must NOT clear NhanVien's createOrder lock or overwrite #sales-live-preview
  adminOrderDeferred.resolve({ ok: true, data: { MaDon: 'DON_ADM' } });
  await flushPromises();
  assert.equal(context.state.locks.createOrder, true);
  assert.equal(elements.get('btn-submit-order').disabled, true);
  assert.equal(elements.get('sales-live-preview').innerHTML, previewSentinel);

  // Settling NhanVien's order unlocks and updates preview cleanly (without Admin profit)
  staffOrderDeferred.resolve({ ok: true, data: { MaDon: 'DON_NV' } });
  await flushPromises();
  assert.equal(context.state.locks.createOrder, false);
  assert.equal(elements.get('btn-submit-order').disabled, false);
  assert.notEqual(elements.get('sales-live-preview').innerHTML, previewSentinel);
  assert.equal(elements.get('sales-live-preview').innerHTML.includes('Lợi nhuận ước tính'), false);
});

test('T23: queueThumbnailLoad state.imageLoadingIds is isolated across session epochs', async () => {
  const adminBatchDeferred = createDeferred();
  const staffBatchDeferred = createDeferred();
  let batchCalls = 0;

  const { context, elements, clickAction, flushPromises } = createInteractiveFrontendHarness({
    apiGetSessionInfo: () => ({
      ok: true,
      data: {
        authenticated: true,
        authMode: 'PIN',
        user: { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' }
      }
    }),
    apiLogin: (email) => ({
      ok: true,
      data: {
        token: 'tok-staff',
        user: { email, hoTen: 'Nhân viên', vaiTro: 'NhanVien' }
      }
    }),
    apiGetBootstrapData: (tok) => ({
      ok: true,
      data: {
        user: tok === 'tok-staff'
          ? { email: 'staff@shop.vn', hoTen: 'Nhân viên', vaiTro: 'NhanVien' }
          : { email: 'admin@shop.vn', hoTen: 'Admin', vaiTro: 'Admin' },
        dashboard: { doanhThu: 0, soDon: 0, loiNhuan: null, bienLoiNhuan: null, lowStockProducts: [], topProducts: [] },
        products: [],
        customers: [],
        suppliers: [],
        recentOrders: [],
        recentLots: []
      }
    }),
    apiListCustomers: () => ({ ok: true, data: [] }),
    apiLogout: () => ({ ok: true }),
    apiGetImagesBatch: (tok) => {
      batchCalls += 1;
      if (tok !== 'tok-staff') return adminBatchDeferred.promise;
      return staffBatchDeferred.promise;
    }
  }, { initialToken: 'tok-admin' });

  await flushPromises();

  const pAdmin = context.queueThumbnailLoad(['FID_SHARED']);
  await flushPromises();
  assert.equal(batchCalls, 1);
  assert.equal(context.state.imageLoadingIds.has('FID_SHARED'), true);

  clickAction('logout');
  assert.equal(context.state.imageLoadingIds.has('FID_SHARED'), false);

  elements.get('login-email').value = 'staff@shop.vn';
  elements.get('login-pin').value = '123456';
  elements.get('login-form').dispatch('submit');
  await flushPromises();

  const pStaff = context.queueThumbnailLoad(['FID_SHARED']);
  await flushPromises();
  assert.equal(batchCalls, 2);
  assert.equal(context.state.imageLoadingIds.has('FID_SHARED'), true);

  // Admin's stale batch settles -> must NOT delete NhanVien's FID_SHARED or pollute imageCache
  adminBatchDeferred.resolve({ ok: true, data: { FID_SHARED: 'data:image/webp;base64,ADMIN_SECRET' } });
  await pAdmin;
  await flushPromises();
  assert.equal(context.state.imageLoadingIds.has('FID_SHARED'), true);
  assert.equal(context.state.imageCache.has('FID_SHARED'), false);

  // NhanVien's batch settles -> caches NhanVien's image and clears FID_SHARED
  staffBatchDeferred.resolve({ ok: true, data: { FID_SHARED: 'data:image/webp;base64,STAFF_OK' } });
  await pStaff;
  await flushPromises();
  assert.equal(context.state.imageLoadingIds.has('FID_SHARED'), false);
  assert.equal(context.state.imageCache.get('FID_SHARED'), 'data:image/webp;base64,STAFF_OK');
});
