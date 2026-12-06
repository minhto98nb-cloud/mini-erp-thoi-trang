'use strict';

/**
 * Tier 2: Boundary, Error Handling & Corner Case E2E Tests (F1 - F10)
 * 52 opaque-box boundary tests (45 for F1-F9 + 7 for F10, >= 5 per feature).
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const {
  createGasEnvironment,
  createBrowserSession,
  deepHasAnyKey,
  createSampleBase64Image,
  sheetRowsAsObjects,
  bootstrapShopEnv,
} = require('./e2e_harness');

function pick(obj, ...keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) return obj[k];
  }
  return undefined;
}

function asArray(data, ...nestedKeys) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const k of nestedKeys) {
      if (Array.isArray(data[k])) return data[k];
    }
  }
  return [];
}

// ============================================================================
// F1 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F1 Boundaries: Schema, doGet & doPost Security', () => {
  test('F1-T2-01: apiInitDatabase rejected for NhanVien (FORBIDDEN) and invalid token (UNAUTHORIZED)', () => {
    const { env, staffToken } = bootstrapShopEnv();

    const unauth = env.call('apiInitDatabase', 'bad_token_xyz');
    assert.equal(unauth.ok, false);
    assert.equal(unauth.code, 'UNAUTHORIZED');

    const forb = env.call('apiInitDatabase', staffToken);
    assert.equal(forb.ok, false);
    assert.equal(forb.code, 'FORBIDDEN');
  });

  test('F1-T2-02: doPost with missing secret, wrong secret, or malformed JSON returns structured error JSON', () => {
    const { env } = bootstrapShopEnv();
    env.setScriptProperties({ HUB_SPOKE_SECRET: 'expected-secret', API_SECRET: 'expected-secret' });

    const cases = [
      { postData: { contents: JSON.stringify({ action: 'summary' }) }, parameter: {} },
      { postData: { contents: JSON.stringify({ secret: 'wrong-secret', action: 'summary' }) }, parameter: {} },
      { postData: { contents: '{not-valid-json' }, parameter: {} },
      {},
    ];

    for (const evt of cases) {
      const out = env.call('doPost', evt);
      const parsed = JSON.parse(out.getContent());
      assert.equal(parsed.ok, false, 'Invalid doPost request must be rejected');
    }
  });

  test('F1-T2-03: doPost rejects secret passed only in URL query parameter when body secret is missing', () => {
    const { env } = bootstrapShopEnv();
    env.setScriptProperties({ HUB_SPOKE_SECRET: 'expected-secret', API_SECRET: 'expected-secret' });

    const out = env.call('doPost', {
      parameter: { secret: 'expected-secret' },
      postData: { contents: JSON.stringify({ action: 'summary' }), type: 'application/json' },
    });
    const parsed = JSON.parse(out.getContent());
    assert.equal(parsed.ok, false, 'Secret must not be accepted solely from URL query parameters');
  });

  test('F1-T2-04: Partial schema recovery restores missing sheet without wiping other 6 sheets', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'REC-01', tenSP: 'Ao Recovery', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 250000, tonToiThieu: 1 });

    const ss = env.spreadsheet.getActiveSpreadsheet();
    ss.deleteSheet('HinhAnh');
    assert.equal(env.inspectSheet('HinhAnh').exists, false);

    env.call('initDatabase');
    assert.equal(env.inspectSheet('HinhAnh').exists, true, 'Missing sheet must be recreated');
    assert.equal(sheetRowsAsObjects(env, 'SanPham').length, 1, 'Existing SanPham data must remain intact');
  });

  test('F1-T2-05: doGet handles undefined event and unknown query params without throwing', () => {
    const { env } = bootstrapShopEnv();
    const out1 = env.call('doGet', undefined);
    const out2 = env.call('doGet', { parameter: { view: 'nonexistent_view_xyz' } });
    assert.ok(out1 && typeof out1.getContent === 'function' && out1.getContent().length > 100);
    assert.ok(out2 && typeof out2.getContent === 'function' && out2.getContent().length > 100);
  });
});

// ============================================================================
// F2 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F2 Boundaries: Auth, Locking & Consumer Session', () => {
  test('F2-T2-01: Wrong PIN, unknown email, empty credentials, and expired/tampered token return UNAUTHORIZED', () => {
    const { env, staffToken } = bootstrapShopEnv();

    assert.equal(env.call('apiLogin', 'staff@shop.vn', '0000').ok, false);
    assert.equal(env.call('apiLogin', 'ghost@shop.vn', '5678').ok, false);
    assert.equal(env.call('apiLogin', '', '').ok, false);
    assert.equal(env.call('apiListProducts', 'tampered.token.123', '').code, 'UNAUTHORIZED');

    // Advance clock past 12h TTL (43200s)
    env.clock.advanceSeconds(43205);
    const expired = env.call('apiListProducts', staffToken, '');
    assert.equal(expired.ok, false);
    assert.equal(expired.code, 'UNAUTHORIZED');
  });

  test('F2-T2-02: Locked user cannot login and active token of newly locked user is invalidated', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();

    const lockRes = env.call('apiManageUsers', adminToken, 'lock', { email: 'staff@shop.vn', trangThai: 'Locked' });
    assert.equal(lockRes.ok, true);

    const relogin = env.call('apiLogin', 'staff@shop.vn', '5678');
    assert.equal(relogin.ok, false);

    const activeCheck = env.call('apiListProducts', staffToken, '');
    assert.equal(activeCheck.ok, false);
    assert.ok(['UNAUTHORIZED', 'FORBIDDEN'].includes(activeCheck.code));
  });

  test('F2-T2-03: NhanVien attempting Admin-only operations returns FORBIDDEN', () => {
    const { env, staffToken } = bootstrapShopEnv();

    assert.equal(env.call('apiManageUsers', staffToken, 'create', { email: 'x@shop.vn', hoTen: 'X', vaiTro: 'Admin', pin: '1234' }).code, 'FORBIDDEN');
    assert.equal(env.call('apiArchiveYear', staffToken, 2025).code, 'FORBIDDEN');
    assert.equal(env.call('apiInitDatabase', staffToken).code, 'FORBIDDEN');
  });

  test('F2-T2-04: Consumer @gmail.com mode (activeUser === "") with empty token returns authenticated: false', () => {
    const { env } = bootstrapShopEnv();
    env.setActiveUser('');

    const sess = env.call('apiGetSessionInfo', '');
    assert.equal(sess.ok, true);
    assert.equal(sess.data.authenticated, false);
    assert.equal(env.call('apiListProducts', '', '').code, 'UNAUTHORIZED');
  });

  test('F2-T2-05: Case-insensitive/whitespace-padded email and leading-zero PIN authenticate cleanly', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiManageUsers', adminToken, 'create', {
      email: 'ZeroPin@Shop.VN',
      hoTen: 'Zero Pin User',
      vaiTro: 'NhanVien',
      pin: '0042',
      trangThai: 'Active',
    });

    const login = env.call('apiLogin', '  zeropin@shop.vn  ', '0042');
    assert.equal(login.ok, true);
    assert.equal(pick(login.data.user, 'vaiTro', 'VaiTro'), 'NhanVien');
  });
});

// ============================================================================
// F3 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F3 Boundaries: Chunked Cache, Isolation & Validation', () => {
  test('F3-T2-01: Catalog > 100 KB JSON succeeds via chunked CacheService (< 100 KB/key) without quota error', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const ss = env.spreadsheet.getActiveSpreadsheet().getSheetByName('SanPham');
    const padDesc = 'Vay Thoi Trang Cao Cap '.repeat(12); // ~280 bytes/row
    const bulkRows = [];
    for (let i = 1; i <= 420; i++) {
      bulkRows.push([
        `BULK-${String(i).padStart(4, '0')}`,
        `San Pham ${i} ${padDesc}`,
        'Vay',
        'Do - M',
        350000,
        150000,
        10,
        2,
        '',
        'DangBan',
        '2026-12-01',
      ]);
    }
    ss.getRange(2, 1, bulkRows.length, 11).setValues(bulkRows);

    const res = env.call('apiListProducts', adminToken, '');
    assert.equal(res.ok, true);
    const items = asArray(res.data, 'products', 'items');
    assert.equal(items.length, 420);

    const cacheInfo = env.inspectCache();
    for (const [k, sz] of Object.entries(cacheInfo.sizesBytes)) {
      assert.ok(sz <= 102400, `Cache key ${k} (${sz} bytes) must respect 100 KB cap`);
    }
  });

  test('F3-T2-02: Admin warming product cache never leaks GiaVonBinhQuan to subsequent NhanVien read', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'ISO-01', tenSP: 'Ao Cach Ly', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ISO-01', soLuongNhap: 5, giaNhapDonVi: 123456, phiShipThue: 0 });

    const adminRead = env.call('apiListProducts', adminToken, '');
    assert.equal(adminRead.ok, true);

    const staffRead = env.call('apiListProducts', staffToken, '');
    assert.equal(staffRead.ok, true);
    assert.deepEqual(deepHasAnyKey(staffRead), []);
    assert.equal(JSON.stringify(staffRead).includes('123456'), false);
  });

  test('F3-T2-03: Invalid product fields (empty MaSP/TenSP, negative price/minStock, NaN) rejected with VALIDATION_ERROR', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const invalidPayloads = [
      { maSP: '', tenSP: 'No Code', giaBanNiemYet: 100000, tonToiThieu: 1 },
      { maSP: 'SP-X1', tenSP: '', giaBanNiemYet: 100000, tonToiThieu: 1 },
      { maSP: 'SP-X2', tenSP: 'Neg Price', giaBanNiemYet: -1, tonToiThieu: 1 },
      { maSP: 'SP-X3', tenSP: 'Neg Min', giaBanNiemYet: 100000, tonToiThieu: -2 },
      { maSP: 'SP-X4', tenSP: 'NaN Price', giaBanNiemYet: 'abc', tonToiThieu: 1 },
    ];

    for (const dto of invalidPayloads) {
      const r = env.call('apiSaveProduct', adminToken, dto);
      assert.equal(r.ok, false);
      assert.equal(r.code, 'VALIDATION_ERROR');
    }
    assert.equal(sheetRowsAsObjects(env, 'SanPham').length, 0);
  });

  test('F3-T2-04: Duplicate MaSP on explicit create is rejected with DUPLICATE_KEY', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const first = env.call('apiSaveProduct', adminToken, { maSP: 'DUP-01', tenSP: 'Ao 1', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1, mode: 'create' });
    assert.equal(first.ok, true);

    const dup = env.call('apiSaveProduct', adminToken, { maSP: 'DUP-01', tenSP: 'Ao 2', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1, mode: 'create', isNew: true });
    assert.equal(dup.ok, false);
    assert.ok(['DUPLICATE_KEY', 'VALIDATION_ERROR'].includes(dup.code));
  });

  test('F3-T2-05: Product search handles { search } query case-insensitivity and empty-match gracefully', () => {
    const { env, staffToken, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'VAY-HOA', tenSP: 'Váy Hoa Nhí Cổ Vuông', danhMuc: 'Váy', mauSize: 'Đỏ - M', giaBanNiemYet: 350000, tonToiThieu: 2 }).ok, true);

    const found = env.call('apiListProducts', staffToken, { search: 'hoa nhí' });
    assert.equal(found.ok, true);
    assert.equal(asArray(found.data, 'products', 'items').length, 1);

    const none = env.call('apiListProducts', staffToken, { search: 'khong_ton_tai_xyz' });
    assert.equal(none.ok, true);
    assert.deepEqual(asArray(none.data, 'products', 'items'), []);
  });
});

// ============================================================================
// F4 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F4 Boundaries: Supplier Link Security & FK Checks', () => {
  test('F4-T2-01: Unsafe LinkMua protocols (javascript:, data:, vbscript:, file:) rejected with VALIDATION_ERROR', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SUP-XSS', tenSP: 'Ao XSS', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 });

    const badUrls = [
      'javascript:alert(1)',
      'JAVASCRIPT:window.__xss=1',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
    ];
    for (const url of badUrls) {
      const r = env.call('apiSaveSupplier', adminToken, { maSp: 'SUP-XSS', tenShopXuong: 'Bad Shop', linkMua: url, giaThamKhao: 100000 });
      assert.equal(r.ok, false, `Must reject unsafe URL: ${url}`);
      assert.equal(r.code, 'VALIDATION_ERROR');
    }
    assert.equal(sheetRowsAsObjects(env, 'NguonNhap').length, 0);
  });

  test('F4-T2-02: Supplier referencing unknown MaSP is rejected (NOT_FOUND / VALIDATION_ERROR)', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const res = env.call('apiSaveSupplier', adminToken, { maSp: 'NO-SUCH-SKU', tenShopXuong: 'Xuong A', linkMua: 'https://1688.com/a', giaThamKhao: 100000 });
    assert.equal(res.ok, false);
    assert.ok(['NOT_FOUND', 'VALIDATION_ERROR'].includes(res.code));
  });

  test('F4-T2-03: Empty TenShop_Xuong or negative GiaThamKhao rejected with VALIDATION_ERROR', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SUP-VAL', tenSP: 'Ao Val', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 });

    assert.equal(env.call('apiSaveSupplier', adminToken, { maSp: 'SUP-VAL', tenShopXuong: '', linkMua: 'https://1688.com/1', giaThamKhao: 50000 }).code, 'VALIDATION_ERROR');
    assert.equal(env.call('apiSaveSupplier', adminToken, { maSp: 'SUP-VAL', tenShopXuong: 'Xuong B', linkMua: 'https://1688.com/1', giaThamKhao: -500 }).code, 'VALIDATION_ERROR');
  });

  test('F4-T2-04: Deleting non-existent ID_Nguon returns NOT_FOUND without altering existing suppliers', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SUP-DEL', tenSP: 'Ao Del', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 });
    env.call('apiSaveSupplier', adminToken, { maSp: 'SUP-DEL', tenShopXuong: 'Xuong Keep', linkMua: 'https://1688.com/keep', giaThamKhao: 50000 });

    const del = env.call('apiDeleteSupplier', adminToken, 'NGUON-MISSING-999');
    assert.equal(del.ok, false);
    assert.equal(del.code, 'NOT_FOUND');
    assert.equal(sheetRowsAsObjects(env, 'NguonNhap').length, 1);
  });

  test('F4-T2-05: Offline local workshop with empty LinkMua is saved cleanly', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SUP-OFF', tenSP: 'Ao Offline', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 220000, tonToiThieu: 1 });

    const res = env.call('apiSaveSupplier', adminToken, { maSp: 'SUP-OFF', tenShopXuong: 'Xuong Cho Ninh Hiep', linkMua: '', giaThamKhao: 95000 });
    assert.equal(res.ok, true);
    assert.equal(sheetRowsAsObjects(env, 'NguonNhap')[0].LinkMua, '');
  });
});

// ============================================================================
// F5 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F5 Boundaries: Image Batch Cap, MIME Validation & Orphan Cleanup', () => {
  test('F5-T2-01: apiGetImagesBatch enforces <= 8 cap and handles missing/trashed fileIds gracefully', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-CAP', tenSP: 'Vay Cap', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 });
    const img = createSampleBase64Image('image/jpeg', 64);
    env.call('apiUploadProductImage', adminToken, { maSp: 'IMG-CAP', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true });
    const validId = sheetRowsAsObjects(env, 'HinhAnh')[0].FileID;

    const overCap = env.call('apiGetImagesBatch', adminToken, ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.equal(overCap.ok, false);
    assert.equal(overCap.code, 'VALIDATION_ERROR');

    const mixed = env.call('apiGetImagesBatch', adminToken, [validId, 'missing_file_id']);
    assert.equal(mixed.ok, true);
    assert.ok(String(mixed.data[validId]).startsWith('data:image/jpeg;base64,'));
  });

  test('F5-T2-02: Disallowed MIME types (SVG/HTML/JS) and malformed Base64 rejected with VALIDATION_ERROR', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-MIME', tenSP: 'Ao Mime', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 });

    for (const mime of ['image/svg+xml', 'text/html', 'application/javascript']) {
      const r = env.call('apiUploadProductImage', adminToken, {
        maSp: 'IMG-MIME',
        base64Data: Buffer.from('<svg onload="alert(1)"></svg>').toString('base64'),
        mimeType: mime,
        loaiAnh: 'AnhMau',
        thuTu: 1,
      });
      assert.equal(r.ok, false, `Must reject ${mime}`);
      assert.equal(r.code, 'VALIDATION_ERROR');
    }

    const badB64 = env.call('apiUploadProductImage', adminToken, {
      maSp: 'IMG-MIME',
      base64Data: '!!!not-valid-base64!!!',
      mimeType: 'image/jpeg',
      loaiAnh: 'AnhMau',
      thuTu: 1,
    });
    assert.equal(badB64.ok, false);
    assert.equal(badB64.code, 'VALIDATION_ERROR');
  });

  test('F5-T2-03: Oversized image payload (> 5 MB) rejected cleanly with VALIDATION_ERROR', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'IMG-BIG', tenSP: 'Ao Big', danhMuc: 'Ao', mauSize: 'L', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    const huge = createSampleBase64Image('image/jpeg', 5_500_000); // > 5 MB DRIVE_MAX_IMAGE_BYTES

    const res = env.call('apiUploadProductImage', adminToken, {
      maSp: 'IMG-BIG',
      base64Data: huge.dataUri,
      mimeType: 'image/jpeg',
      loaiAnh: 'AnhMau',
      thuTu: 1,
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'VALIDATION_ERROR');
  });

  test('F5-T2-04: Orphan Drive cleanup trashes newly uploaded Drive file if HinhAnh Sheet write fails', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-ORPH', tenSP: 'Ao Orphan', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 });
    const img = createSampleBase64Image('image/jpeg', 128);

    env.hooks.beforeSheetWrite = (sheetName) => {
      if (sheetName === 'HinhAnh') {
        throw new Error('Injected HinhAnh write failure');
      }
    };

    const res = env.call('apiUploadProductImage', adminToken, {
      maSp: 'IMG-ORPH',
      base64Data: img.dataUri,
      mimeType: 'image/jpeg',
      loaiAnh: 'AnhMau',
      thuTu: 1,
      setAsPrimary: true,
    });
    assert.equal(res.ok, false);

    const activeImageFiles = env.inspectDrive().files.filter((f) => f.mimeType === 'image/jpeg' && !f.trashed);
    assert.equal(activeImageFiles.length, 0, 'Orphan Drive image must be trashed when Sheet write fails');
  });

  test('F5-T2-05: Deleting non-existent ID_Anh returns NOT_FOUND', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const res = env.call('apiDeleteProductImage', adminToken, 'ANH-MISSING-404');
    assert.equal(res.ok, false);
    assert.equal(res.code, 'NOT_FOUND');
  });
});

// ============================================================================
// F6 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F6 Boundaries: Lot Validation, Contention & Rollback', () => {
  test('F6-T2-01: Reject SoLuongNhap <= 0 (0 and -5) before Sheet mutation', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-B1', tenSP: 'Ao B1', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 });

    for (const qty of [0, -5]) {
      const res = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-B1', soLuongNhap: qty, giaNhapDonVi: 100000, phiShipThue: 0 });
      assert.equal(res.ok, false);
      assert.equal(res.code, 'VALIDATION_ERROR');
    }
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 0);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 0);
  });

  test('F6-T2-02: Negative unit cost/shipping rejected; zero-cost sample lot sets GiaVonThucTe = 0', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-B2', tenSP: 'Ao Sample', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 });

    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-B2', soLuongNhap: 5, giaNhapDonVi: -10, phiShipThue: 0 }).code, 'VALIDATION_ERROR');
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-B2', soLuongNhap: 5, giaNhapDonVi: 10000, phiShipThue: -50 }).code, 'VALIDATION_ERROR');

    const freeLot = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-B2', soLuongNhap: 3, giaNhapDonVi: 0, phiShipThue: 0 });
    assert.equal(freeLot.ok, true);
    assert.equal(Number(sheetRowsAsObjects(env, 'LoNhap')[0].GiaVonThucTe), 0);
  });

  test('F6-T2-03: Unknown MaSP rejected (NOT_FOUND); non-terminating decimal COGS rounds cleanly', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'NO-SKU', soLuongNhap: 3, giaNhapDonVi: 100000, phiShipThue: 10000 }).code, 'NOT_FOUND');

    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-DEC', tenSP: 'Ao Round', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 });
    const res = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-DEC', soLuongNhap: 3, giaNhapDonVi: 100000, phiShipThue: 10000 });
    assert.equal(res.ok, true);
    const cogs = Number(sheetRowsAsObjects(env, 'LoNhap')[0].GiaVonThucTe);
    assert.ok(Number.isFinite(cogs) && Math.abs(cogs - 103333.33) <= 1);
  });

  test('F6-T2-04: ScriptLock contention returns LOCK_TIMEOUT with zero Sheet mutations', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-LOCK', tenSP: 'Ao Lock', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 });

    env.locks.scriptLocked = true;
    const res = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-LOCK', soLuongNhap: 5, giaNhapDonVi: 100000, phiShipThue: 0 });
    env.locks.scriptLocked = false;

    assert.equal(res.ok, false);
    assert.equal(res.code, 'LOCK_TIMEOUT');
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 0);
  });

  test('F6-T2-05: Compensating rollback restores LoNhap snapshot if SanPham write fails mid-transaction', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-RB', tenSP: 'Ao Rollback', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 });

    let failSanPham = true;
    env.hooks.beforeSheetWrite = (sheetName) => {
      if (failSanPham && sheetName === 'SanPham') {
        throw new Error('Injected SanPham write error');
      }
    };

    const res = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-RB', soLuongNhap: 5, giaNhapDonVi: 100000, phiShipThue: 0 });
    failSanPham = false;
    env.hooks.beforeSheetWrite = null;

    assert.equal(res.ok, false);
    assert.ok(['WRITE_ROLLBACK', 'INTERNAL_ERROR'].includes(res.code));
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 0, 'LoNhap must be rolled back to pre-transaction snapshot');
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 0);
  });
});

// ============================================================================
// F7 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F7 Boundaries: Stock Limits, Zero/Negative Margin & Rollback', () => {
  test('F7-T2-01: Insufficient stock & partial multi-item failure leave all SKUs unmodified', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'STK-A', tenSP: 'Ao A', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'STK-B', tenSP: 'Ao B', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'STK-A', soLuongNhap: 5, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'STK-B', soLuongNhap: 2, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);

    const singleFail = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'STK-A', soLuong: 10, giaBanThucTe: 200000, giamGiaPhiSan: 0 });
    assert.equal(singleFail.ok, false);
    assert.equal(singleFail.code, 'INSUFFICIENT_STOCK');

    const cartFail = env.call('apiCreateSalesOrder', adminToken, {
      maKh: 'KH_LE',
      items: [
        { maSP: 'STK-A', soLuong: 3, giaBanThucTe: 200000, giamGiaPhiSan: 0 },
        { maSP: 'STK-B', soLuong: 4, giaBanThucTe: 200000, giamGiaPhiSan: 0 },
      ],
    });
    assert.equal(cartFail.ok, false);
    assert.equal(cartFail.code, 'INSUFFICIENT_STOCK');

    const prods = sheetRowsAsObjects(env, 'SanPham');
    assert.equal(Number(prods.find((p) => p.MaSP === 'STK-A').TonKho), 5);
    assert.equal(Number(prods.find((p) => p.MaSP === 'STK-B').TonKho), 2);
    assert.equal(sheetRowsAsObjects(env, 'DonBan').length, 0);
  });

  test('F7-T2-02: 100% Voucher (net revenue = 0) yields BienLoiNhuan_% = 0 without NaN or Infinity', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'VOUCH-01', tenSP: 'Ao Voucher', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'VOUCH-01', soLuongNhap: 5, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    const vipCust = env.call('apiSaveCustomer', adminToken, { tenKH: 'Khach VIP', soDienThoai: '0902223344', nhomKH: 'VIP' });
    assert.equal(vipCust.ok, true);
    const maKH = pick(vipCust.data, 'MaKH', 'maKH', 'maKh') || sheetRowsAsObjects(env, 'KhachHang')[0].MaKH;

    const res = env.call('apiCreateSalesOrder', adminToken, {
      maKH,
      maSP: 'VOUCH-01',
      soLuong: 1,
      giaBanThucTe: 200000,
      giamGiaPhiSan: 200000,
    });
    assert.equal(res.ok, true);

    const row = sheetRowsAsObjects(env, 'DonBan')[0];
    assert.equal(Number(row.LoiNhuan), -100000);
    assert.equal(Number(row['BienLoiNhuan_%']), 0);
    assert.equal(Number.isFinite(Number(row['BienLoiNhuan_%'])), true);
  });

  test('F7-T2-03: Discount exceeding selling price (negative net revenue) never inverts margin to positive %', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'LOSS-01', tenSP: 'Ao Xa Lo', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 100000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOSS-01', soLuongNhap: 5, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);

    const res = env.call('apiCreateSalesOrder', adminToken, {
      maKH: 'KH_LE',
      maSP: 'LOSS-01',
      soLuong: 1,
      giaBanThucTe: 100000,
      giamGiaPhiSan: 150000,
    });
    assert.equal(res.ok, true);

    const row = sheetRowsAsObjects(env, 'DonBan')[0];
    assert.equal(Number(row.LoiNhuan), -130000);
    assert.ok(Number(row['BienLoiNhuan_%']) <= 0, `Margin ${row['BienLoiNhuan_%']} must never invert to positive`);
  });

  test('F7-T2-04: Double cancellation of already DaHuy order is rejected without double-restoring stock', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'DBL-CANC', tenSP: 'Ao Huy 2', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'DBL-CANC', soLuongNhap: 5, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'DBL-CANC', soLuong: 2, giaBanThucTe: 250000, giamGiaPhiSan: 0 }).ok, true);
    const maDon = sheetRowsAsObjects(env, 'DonBan')[0].MaDon;

    assert.equal(env.call('apiCancelSalesOrder', adminToken, maDon).ok, true);
    const second = env.call('apiCancelSalesOrder', adminToken, maDon);
    assert.equal(second.ok, false);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 5);
  });

  test('F7-T2-05: Same-date FIFO tie-breaking uses row order and SoLuong <= 0 is rejected', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'TIE-01', tenSP: 'Ao Tie', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);

    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'TIE-01', soLuong: 0, giaBanThucTe: 300000, giamGiaPhiSan: 0 }).code, 'VALIDATION_ERROR');

    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'TIE-01', ngayNhap: '2026-12-01', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'TIE-01', ngayNhap: '2026-12-01', soLuongNhap: 2, giaNhapDonVi: 200000, phiShipThue: 0 }).ok, true);

    const sale = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'TIE-01', soLuong: 2, giaBanThucTe: 300000, giamGiaPhiSan: 0 });
    assert.equal(sale.ok, true);

    const lots = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(Number(lots[0].TonConLai), 0, 'First entered lot must be consumed first on same date');
    assert.equal(Number(lots[1].TonConLai), 2);
  });
});

// ============================================================================
// F8 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F8 Boundaries: Customer Validation, Duplicate Phone & Cache', () => {
  test('F8-T2-01: Reject blank/missing TenKH and empty SoDienThoai with VALIDATION_ERROR; empty nhomKh defaults to Lẻ; Sỉ/VIP accepted', () => {
    const { env, staffToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveCustomer', staffToken, { tenKH: '', soDienThoai: '0901234567', nhomKH: 'Lẻ' }).code, 'VALIDATION_ERROR');
    assert.equal(env.call('apiSaveCustomer', staffToken, { soDienThoai: '0901234567', nhomKH: 'Lẻ' }).code, 'VALIDATION_ERROR');
    assert.equal(env.call('apiSaveCustomer', staffToken, { tenKH: 'A', soDienThoai: '', nhomKH: 'Lẻ' }).code, 'VALIDATION_ERROR');

    const defaultSeg = env.call('apiSaveCustomer', staffToken, { tenKH: 'Khach Mac Dinh', soDienThoai: '0901234567', nhomKH: '' });
    assert.equal(defaultSeg.ok, true);
    assert.equal(pick(defaultSeg.data, 'NhomKH', 'nhomKH'), 'Lẻ');

    const siSeg = env.call('apiSaveCustomer', staffToken, { tenKH: 'Khach Si', soDienThoai: '0901234568', nhomKH: 'Sỉ' });
    assert.equal(siSeg.ok, true);
    assert.equal(pick(siSeg.data, 'NhomKH', 'nhomKH'), 'Sỉ');

    const vipSeg = env.call('apiSaveCustomer', staffToken, { tenKH: 'Khach VIP', soDienThoai: '0901234569', nhomKH: 'VIP' });
    assert.equal(vipSeg.ok, true);
    assert.equal(pick(vipSeg.data, 'NhomKH', 'nhomKH'), 'VIP');
  });

  test('F8-T2-02: Duplicate normalized phone (+84 vs 0-prefixed) detected and rejected with DUPLICATE_KEY', () => {
    const { env, staffToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveCustomer', staffToken, { tenKH: 'Khach 1', soDienThoai: '0901234567', nhomKH: 'Lẻ' }).ok, true);

    const dup = env.call('apiSaveCustomer', staffToken, { tenKH: 'Khach 2', soDienThoai: '+84 901 234 567', nhomKH: 'VIP' });
    assert.equal(dup.ok, false);
    assert.equal(dup.code, 'DUPLICATE_KEY');
  });

  test('F8-T2-03: Malformed non-digit or too-short phone numbers rejected with VALIDATION_ERROR', () => {
    const { env, staffToken } = bootstrapShopEnv();
    for (const bad of ['abc', '123', '09012']) {
      const res = env.call('apiSaveCustomer', staffToken, { tenKH: 'Khach Bad', soDienThoai: bad, nhomKH: 'Lẻ' });
      assert.equal(res.ok, false);
      assert.equal(res.code, 'VALIDATION_ERROR');
    }
  });

  test('F8-T2-04: Sales order with KH_LE walk-in customer succeeds while unknown non-walkin MaKH returns NOT_FOUND', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'CUST-ORD', tenSP: 'Ao KH', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'CUST-ORD', soLuongNhap: 5, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);

    const walkin = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', tenKH: 'Khach Vang Lai', maSP: 'CUST-ORD', soLuong: 1, giaBanThucTe: 200000, giamGiaPhiSan: 0 });
    assert.equal(walkin.ok, true);

    const unknownCust = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH-UNKNOWN-999', tenKH: 'Khach Ao', maSP: 'CUST-ORD', soLuong: 1, giaBanThucTe: 200000, giamGiaPhiSan: 0 });
    assert.equal(unknownCust.ok, false);
    assert.equal(unknownCust.code, 'NOT_FOUND');
  });

  test('F8-T2-05: Customer list cache is invalidated immediately after apiSaveCustomer', () => {
    const { env, staffToken } = bootstrapShopEnv();
    env.call('apiListCustomers', staffToken, {});
    env.call('apiSaveCustomer', staffToken, { tenKH: 'Moi Cache', soDienThoai: '0977888999', nhomKH: 'VIP' });

    const after = asArray(env.call('apiListCustomers', staffToken, {}).data, 'customers', 'items');
    assert.equal(after.some((c) => pick(c, 'TenKH', 'tenKH') === 'Moi Cache'), true);
  });
});

// ============================================================================
// F9 Boundaries (5 tests)
// ============================================================================

describe('Tier 2 — F9 Boundaries: Archiving Security, Idempotency & Rollback', () => {
  test('F9-T2-01: NhanVien calling apiArchiveYear rejected with FORBIDDEN', () => {
    const { env, staffToken } = bootstrapShopEnv();
    const res = env.call('apiArchiveYear', staffToken, 2025);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'FORBIDDEN');
  });

  test('F9-T2-02: Re-archiving the same year is idempotent with zero duplicate archive rows', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'ARC-IDEM', tenSP: 'Ao Idem', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ARC-IDEM', ngayNhap: '2025-05-01', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ARC-IDEM', ngayBan: '2025-05-02', soLuong: 2, giaBanThucTe: 250000, giamGiaPhiSan: 0 }).ok, true);

    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);

    const archFile = env.inspectDrive().files.find((f) => f.name === 'Archive_ERP_2025');
    const archData = env.inspectSpreadsheet(archFile.id);
    assert.equal(archData.sheets.DonBan.length, 2); // 1 header + 1 order
    assert.equal(archData.sheets.LoNhap.length, 2); // 1 header + 1 settled lot
  });

  test('F9-T2-03: Invalid archive year format ("abc", "", "202", "20251", null) returns VALIDATION_ERROR and empty 4-digit year succeeds cleanly', () => {
    const { env, adminToken } = bootstrapShopEnv();
    for (const yr of ['abc', '', '202', '20251', null]) {
      const res = env.call('apiArchiveYear', adminToken, yr);
      assert.equal(res.ok, false, `Expected failure for invalid year: ${String(yr)}`);
      assert.equal(res.code, 'VALIDATION_ERROR');
    }

    const emptyYear = env.call('apiArchiveYear', adminToken, 2024);
    assert.equal(emptyYear.ok, true);
    assert.equal(emptyYear.data.archivedOrders, 0);
    assert.equal(emptyYear.data.archivedLots, 0);
  });

  test('F9-T2-04: Archiving prior-year HoanThanh and DaHuy orders preserves current SanPham TonKho & GiaVonBinhQuan', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'ARC-KEEP', tenSP: 'Ao Keep', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ARC-KEEP', ngayNhap: '2025-04-01', soLuongNhap: 5, giaNhapDonVi: 110000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ARC-KEEP', ngayBan: '2025-04-10', soLuong: 2, giaBanThucTe: 300000, giamGiaPhiSan: 0 }).ok, true);
    const ord2 = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ARC-KEEP', ngayBan: '2025-04-12', soLuong: 1, giaBanThucTe: 300000, giamGiaPhiSan: 0 });
    assert.equal(ord2.ok, true);
    const maDon2 = pick(asArray(ord2.data, 'orders', 'items')[0] || ord2.data, 'MaDon', 'maDon') || sheetRowsAsObjects(env, 'DonBan')[1].MaDon;
    assert.equal(env.call('apiCancelSalesOrder', adminToken, maDon2).ok, true);

    const arch = env.call('apiArchiveYear', adminToken, 2025);
    assert.equal(arch.ok, true);

    const prod = sheetRowsAsObjects(env, 'SanPham')[0];
    assert.equal(Number(prod.TonKho), 3);
    assert.equal(Number(prod.GiaVonBinhQuan), 110000);
  });

  test('F9-T2-05: Active DonBan/LoNhap rows are NOT deleted if archive Spreadsheet write fails', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'ARC-FAIL', tenSP: 'Ao Fail', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ARC-FAIL', ngayNhap: '2025-03-01', soLuongNhap: 2, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ARC-FAIL', ngayBan: '2025-03-02', soLuong: 2, giaBanThucTe: 200000, giamGiaPhiSan: 0 }).ok, true);

    const origCreate = env.spreadsheet.create;
    env.spreadsheet.create = () => { throw new Error('Simulated Archive Spreadsheet creation failure'); };
    const res = env.call('apiArchiveYear', adminToken, 2025);
    env.spreadsheet.create = origCreate;

    assert.equal(res.ok, false);
    assert.equal(sheetRowsAsObjects(env, 'DonBan').length, 1, 'Active DonBan must remain intact on archive failure');
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 1, 'Active LoNhap must remain intact on archive failure');
  });
});

// ============================================================================
// F10 Boundaries (7 tests)
// ============================================================================

describe('Tier 2 — F10 Boundaries: Mobile OOM, HEIC, Margin Guard, Keyboard & XSS', () => {
  test('T2-F10-1: 48MP (8000x6000) photo on budget Android uses createImageBitmap downscaling & cleans up canvas/URLs', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'OOM-48MP', tenSP: 'Vay 48MP', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 400000, tonToiThieu: 1 }).ok, true);

    const browser = createBrowserSession(env, { profile: 'android-budget' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    browser.findTabButton(/sản phẩm|product/i).click();
    await browser.flushAsync();

    await browser.uploadImageViaUI({ name: 'camera_48mp.jpg', type: 'image/jpeg', width: 8000, height: 6000, size: 14_000_000 }, 'OOM-48MP');

    assert.ok(browser.createdBitmaps.length > 0, 'createImageBitmap must be invoked for 48MP photo');
    assert.equal(
      browser.createdBitmaps.some((bm) => bm.width <= 1000 && bm.height <= 750),
      true,
      'At least one downscaled ImageBitmap <= 1000x750 must be created'
    );
    assert.equal(
      browser.createdBitmaps.every((bm) => bm.closed === true),
      true,
      'bitmap.close() must be called on all bitmaps to prevent Android OOM'
    );
    const c = browser.canvasHistory[browser.canvasHistory.length - 1];
    assert.ok(c && c.maxWidth <= 1000);
    assert.equal(c.finalWidth, 0);
    assert.equal(c.finalHeight, 0);
    assert.equal(browser.blobUrlStats.revoked, browser.blobUrlStats.created);
  });

  test('T2-F10-2: HEIC decode failure alerts user cleanly and performs zero uploads', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'HEIC-01', tenSP: 'Ao HEIC', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);

    const browser = createBrowserSession(env, { profile: 'android-budget', heicDecodeFails: true });
    await browser.loginViaUI('admin@shop.vn', '1234');
    browser.findTabButton(/sản phẩm|product/i).click();
    await browser.flushAsync();

    await browser.uploadImageViaUI({ name: 'IMG_001.heic', type: 'image/heic', width: 4032, height: 3024, size: 2_500_000 }, 'HEIC-01');

    assert.equal(browser.rpcLog.filter((r) => r.fnName === 'apiUploadProductImage').length, 0);
    const statusEl = browser.document.querySelector('#gallery-upload-status');
    const toastEl = browser.document.querySelector('#toast-container');
    const uiErrors = `${browser.getVisibleText(statusEl)} ${browser.getVisibleText(toastEl)} ${browser.alerts.join(' ')}`;
    assert.match(uiErrors, /heic|heif/i, 'Must surface HEIC/HEIF decode error in visible UI status/toast/alerts');
    assert.equal(browser.blobUrlStats.revoked, browser.blobUrlStats.created);
  });

  test('T2-F10-3: Live margin estimator guards zero and negative net revenue without NaN/Infinity/+%', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'EST-EDGE', tenSP: 'Ao Edge', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 100000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'EST-EDGE', soLuongNhap: 5, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);

    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    const salesBtn = browser.findTabButton(/bán hàng|đơn|sale/i);
    assert.ok(salesBtn, 'Sales tab button must exist');
    salesBtn.click();
    await browser.flushAsync();

    const salesRoot = browser.document.querySelector('#sales-order-form') || browser.document.querySelector('#tab-sales');
    assert.ok(salesRoot, 'Sales form/tab must exist');

    const skuSel = salesRoot.querySelector('select[name*="maSP" i], select[id*="sale" i][id*="sp" i], select[id*="masp" i], select[data-field="maSP"]');
    assert.ok(skuSel, 'Sales SKU select must exist');
    skuSel.value = 'EST-EDGE';
    skuSel.dispatchEvent({ type: 'change', bubbles: true });

    const qtyIn = salesRoot.querySelector('input[name*="soLuong" i], input[id*="qty" i], input[id*="soLuong" i]');
    const priceIn = salesRoot.querySelector('input[name*="giaBan" i], input[id*="giaBan" i], input[id*="price" i]');
    const discIn = salesRoot.querySelector('input[name*="giamGia" i], input[id*="giamGia" i], input[id*="discount" i]');
    assert.ok(qtyIn, 'Sales qty input must exist');
    assert.ok(priceIn, 'Sales price input must exist');
    assert.ok(discIn, 'Sales discount input must exist');

    for (const disc of ['100000', '150000']) {
      qtyIn.value = '1';
      qtyIn.dispatchEvent({ type: 'input', bubbles: true });
      priceIn.value = '100000';
      priceIn.dispatchEvent({ type: 'input', bubbles: true });
      discIn.value = disc;
      discIn.dispatchEvent({ type: 'input', bubbles: true });
      await browser.flushAsync();

      const text = browser.getVisibleText(browser.document.querySelector('#tab-sales') || browser.document.body);
      assert.equal(/NaN|Infinity/i.test(text), false, `Margin estimator must never display NaN/Infinity for discount=${disc}`);
      assert.equal(/\+\d+%/.test(text), false, 'Negative revenue must never show positive + margin %');
    }
  });

  test('T2-F10-4: Android virtual keyboard (visualViewport shrink + input focus) hides bottom nav and restores on close', async () => {
    const { env } = bootstrapShopEnv();
    const browser = createBrowserSession(env, { profile: 'android-budget' });
    await browser.loginViaUI('staff@shop.vn', '5678');

    const bottomNav = browser.document.querySelector('.bottom-nav, nav[data-mobile-nav], nav.mobile-nav, [id*="bottom-nav" i]');
    assert.ok(bottomNav, 'Mobile bottom navigation bar must exist');

    const anyInput = browser.document.querySelector('main input, section input, input');
    assert.ok(anyInput, 'Input element must exist');
    anyInput.focus();
    browser.simulateKeyboardOpen(0.4); // 780 -> 468
    await browser.flushAsync();

    const isHiddenOpen = !browser.isVisible(bottomNav) ||
      browser.document.body.classList.contains('keyboard-open') ||
      bottomNav.classList.contains('keyboard-hidden') ||
      bottomNav.classList.contains('hidden');
    assert.equal(isHiddenOpen, true, 'Bottom nav must hide when Android virtual keyboard opens');

    anyInput.blur();
    browser.simulateKeyboardClose();
    await browser.flushAsync();

    const isRestored = browser.isVisible(bottomNav) &&
      !browser.document.body.classList.contains('keyboard-open') &&
      !bottomNav.classList.contains('keyboard-hidden');
    assert.equal(isRestored, true, 'Bottom nav must reappear when virtual keyboard closes');
  });

  test('T2-F10-5: XSS payloads in Product, Customer, and Supplier LinkMua never execute or inject DOM tags', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, {
      maSP: 'XSS-SKU',
      tenSP: '<img src=x onerror="window.__xss=1">',
      danhMuc: 'Ao',
      mauSize: 'M',
      giaBanNiemYet: 200000,
      tonToiThieu: 1,
    });
    env.call('apiSaveCustomer', adminToken, {
      tenKH: '"><script>window.__xss=2</script>',
      soDienThoai: '0909998887',
      nhomKH: 'VIP',
      ghiChu: '<svg onload="window.__xss=3">',
    });
    const badSup = env.call('apiSaveSupplier', adminToken, {
      maSp: 'XSS-SKU',
      tenShopXuong: 'Bad Link',
      linkMua: 'javascript:alert(3)',
      giaThamKhao: 100000,
    });
    assert.equal(badSup.ok, false);

    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    for (const pat of [/sản phẩm|product/i, /khách hàng|customer/i, /bán hàng|sale/i]) {
      const btn = browser.findTabButton(pat);
      if (btn) { btn.click(); await browser.flushAsync(); }
    }
    const xssCheck = browser.assertXssSafe(browser.document.body);
    assert.equal(xssCheck.ok, true, `XSS check failed: badCount=${xssCheck.badCount}, flag=${xssCheck.xssFlag}`);
  });

  test('T2-F10-6: Double-submit guard blocks duplicate order RPCs and invalid localStorage token resets to Login', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'DBL-UI', tenSP: 'Ao Dbl', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'DBL-UI', soLuongNhap: 5, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);

    // Expired/tampered token recovery
    const staleBrowser = createBrowserSession(env, {
      profile: 'desktop',
      initialLocalStorage: { erp_session_token: 'invalid_expired_token', erp_token: 'invalid_expired_token', token: 'invalid_expired_token' },
    });
    await staleBrowser.flushAsync();
    const emailInput = staleBrowser.document.querySelector('input[type="email"], input[name*="email" i]');
    assert.ok(emailInput && staleBrowser.isVisible(emailInput), 'Invalid token must return user cleanly to Login UI');

    // Double-submit guard
    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    const salesTab = browser.findTabButton(/bán hàng|đơn|sale/i);
    assert.ok(salesTab, 'Sales tab button must exist');
    salesTab.click();
    await browser.flushAsync();

    const salesRoot = browser.document.querySelector('#sales-order-form') || browser.document.querySelector('#tab-sales');
    assert.ok(salesRoot, 'Sales form/tab must exist');

    const skuSel = salesRoot.querySelector('select[name*="maSP" i], select[id*="sale" i][id*="sp" i], select[id*="masp" i], select[data-field="maSP"]');
    const qtyIn = salesRoot.querySelector('input[name*="soLuong" i], input[id*="qty" i], input[id*="soLuong" i]');
    const priceIn = salesRoot.querySelector('input[name*="giaBan" i], input[id*="giaBan" i], input[id*="price" i]');
    const submitBtn = salesRoot.querySelector('#btn-submit-order, button[type="submit"], button[id*="create-order" i], button[id*="submit-order" i]');
    assert.ok(skuSel, 'Sales SKU select must exist');
    assert.ok(qtyIn, 'Sales qty input must exist');
    assert.ok(priceIn, 'Sales price input must exist');
    assert.ok(submitBtn, 'Sales submit button must exist');

    skuSel.value = 'DBL-UI';
    skuSel.dispatchEvent({ type: 'change', bubbles: true });
    qtyIn.value = '1';
    qtyIn.dispatchEvent({ type: 'input', bubbles: true });
    priceIn.value = '250000';
    priceIn.dispatchEvent({ type: 'input', bubbles: true });

    submitBtn.click();
    submitBtn.click();
    await browser.flushAsync();
    assert.equal(browser.rpcLog.filter((r) => r.fnName === 'apiCreateSalesOrder').length, 1, 'Double-click must send only 1 order RPC');
  });

  test('T2-F10-7: Small 400x300 image is not upscaled and lazy batch loading caps apiGetImagesBatch at <= 8 IDs per call', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    const img = createSampleBase64Image('image/jpeg', 64);
    for (let i = 1; i <= 12; i++) {
      const maSP = `GAL-${String(i).padStart(2, '0')}`;
      assert.equal(env.call('apiSaveProduct', adminToken, { maSP, tenSP: `SP ${i}`, danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
      assert.equal(env.call('apiUploadProductImage', adminToken, { maSp: maSP, base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true }).ok, true);
    }

    const browser = createBrowserSession(env, { profile: 'android-budget' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    browser.findTabButton(/sản phẩm|product/i).click();
    await browser.flushAsync();

    const batchCalls = browser.rpcLog.filter((r) => r.fnName === 'apiGetImagesBatch');
    assert.ok(batchCalls.length >= 2, `12 product images at max 8/call must produce >= 2 apiGetImagesBatch calls (got ${batchCalls.length})`);
    for (const c of batchCalls) {
      const ids = Array.isArray(c.args[1]) ? c.args[1] : [];
      assert.ok(ids.length <= 8, `apiGetImagesBatch call exceeded 8 IDs (${ids.length})`);
    }

    // Small image upscale prevention via gallery modal upload
    await browser.uploadImageViaUI({ name: 'thumb.jpg', type: 'image/jpeg', width: 400, height: 300, size: 25000 }, 'GAL-01');

    const lastCanvas = browser.canvasHistory[browser.canvasHistory.length - 1];
    assert.ok(lastCanvas && lastCanvas.maxWidth <= 400, `400px image must NOT be upscaled (got ${lastCanvas && lastCanvas.maxWidth}px)`);
  });
});
