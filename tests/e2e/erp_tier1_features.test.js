'use strict';

/**
 * Tier 1: Feature Coverage E2E Tests (F1 - F10)
 * 54 opaque-box tests (>= 5 per feature) derived from ORIGINAL_REQUEST.md, PROJECT.md §§1-4,
 * SCOPE.md, TEST_INFRA.md, and Explorer 1 & 2 specifications.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  DEFAULT_SRC_DIR,
  SENSITIVE_RBAC_KEYS,
  createGasEnvironment,
  createBrowserSession,
  parseCssRules,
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
// F1: Database Init, Schema & Entry (Code.gs, appsscript.json) — 6 tests
// ============================================================================

describe('Tier 1 — F1: Database Init, Schema & Entry', () => {
  test('F1-T1-01: Fresh 7-sheet bootstrap creates exact PROJECT.md §1 headers & column order', () => {
    const env = createGasEnvironment();
    env.call('initDatabase');

    const expectedSchemas = {
      SanPham: ['MaSP', 'TenSP', 'DanhMuc', 'MauSize', 'GiaBanNiemYet', 'GiaVonBinhQuan', 'TonKho', 'TonToiThieu', 'AnhDaiDien_ID', 'TrangThai', 'CapNhat'],
      HinhAnh: ['ID_Anh', 'MaSP', 'LoaiAnh', 'FileID', 'ThuTu', 'NgayThem'],
      NguonNhap: ['ID_Nguon', 'MaSP', 'TenShop_Xuong', 'LinkMua', 'GiaThamKhao', 'GhiChu'],
      LoNhap: ['MaLo', 'NgayNhap', 'MaSP', 'ID_Nguon', 'SoLuongNhap', 'GiaNhapDonVi', 'PhiShip_Thue', 'GiaVonThucTe', 'TonConLai', 'GhiChu'],
      KhachHang: ['MaKH', 'TenKH', 'SoDienThoai', 'NhomKH', 'GhiChu'],
      DonBan: ['MaDon', 'NgayBan', 'MaKH', 'TenKH', 'MaSP', 'SoLuong', 'GiaBanThucTe', 'GiamGia_PhiSan', 'GiaVonApDung', 'LoiNhuan', 'BienLoiNhuan_%', 'NguoiTao', 'TrangThaiDon', 'ChiTietLo', 'GhiChu'],
      PhanQuyen: ['Email', 'HoTen', 'VaiTro', 'PinHash', 'TrangThai'],
    };

    for (const [sheetName, expectedCols] of Object.entries(expectedSchemas)) {
      const info = env.inspectSheet(sheetName);
      assert.equal(info.exists, true, `Sheet ${sheetName} must exist`);
      assert.ok(info.rows.length >= 1, `Sheet ${sheetName} must have header row`);
      const actualHeaders = info.rows[0].slice(0, expectedCols.length);
      assert.deepEqual(actualHeaders, expectedCols, `Header mismatch for ${sheetName}`);
    }
  });

  test('F1-T1-02: Phone column SoDienThoai in KhachHang is formatted as @ Plain Text', () => {
    const env = createGasEnvironment();
    env.call('initDatabase');

    const info = env.inspectSheet('KhachHang');
    assert.equal(info.exists, true);
    const phoneColIdx = info.rows[0].indexOf('SoDienThoai');
    assert.ok(phoneColIdx >= 0, 'SoDienThoai header must exist');
    const ssSheet = env.spreadsheet.getActiveSpreadsheet().getSheetByName('KhachHang');
    const colFormat = ssSheet.getRange(2, phoneColIdx + 1, 10, 1).getNumberFormat();
    assert.equal(colFormat, '@', 'SoDienThoai column must be formatted as @ plain text');
  });

  test('F1-T1-03: Idempotent initDatabase preserves existing rows without duplicating headers', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const saveProd = env.call('apiSaveProduct', adminToken, {
      maSP: 'VAY-IDEM-01',
      tenSP: 'Vay Lua Idempotent',
      danhMuc: 'Vay',
      mauSize: 'Trang - S',
      giaBanNiemYet: 350000,
      tonToiThieu: 3,
    });
    assert.equal(saveProd.ok, true);

    const reInit = env.call('apiInitDatabase', adminToken);
    assert.equal(reInit.ok, true);

    const prods = sheetRowsAsObjects(env, 'SanPham');
    assert.equal(prods.length, 1);
    assert.equal(prods[0].MaSP, 'VAY-IDEM-01');
    const rawRows = env.inspectSheet('SanPham').rows;
    const headerCount = rawRows.filter((r) => r[0] === 'MaSP').length;
    assert.equal(headerCount, 1, 'Header row must not be duplicated');
  });

  test('F1-T1-04: doGet assembles Index/Styles/Scripts and configures mobile meta tags', () => {
    const { env } = bootstrapShopEnv();
    const out = env.renderWebApp({});
    assert.ok(out.html.length > 200, 'Rendered HTML must be non-empty');
    assert.ok(out.extracted.stylesText.length > 50, 'Included Styles.html CSS must be present');
    assert.ok(out.extracted.scripts.length >= 1, 'Included Scripts.html JS must be present');

    const metaMap = Object.fromEntries(out.metaTags.map((m) => [m.name, m.content]));
    assert.ok(metaMap.viewport && metaMap.viewport.includes('width=device-width'), 'viewport meta required');
    assert.equal(metaMap['apple-mobile-web-app-capable'], 'yes');
    assert.equal(metaMap['mobile-web-app-capable'], 'yes');
  });

  test('F1-T1-05: include() returns CSS/JS fragments and doPost() validates Hub-Spoke secret', () => {
    const { env } = bootstrapShopEnv();
    env.setScriptProperties({ HUB_SPOKE_SECRET: 'hub-secret-2026', API_SECRET: 'hub-secret-2026' });

    const styles = env.call('include', 'Styles');
    const scripts = env.call('include', 'Scripts');
    assert.equal(typeof styles, 'string');
    assert.ok(styles.length > 20);
    assert.equal(typeof scripts, 'string');
    assert.ok(scripts.length > 20);

    const postOut = env.call('doPost', {
      postData: {
        contents: JSON.stringify({
          secret: 'hub-secret-2026',
          action: 'summary',
        }),
        type: 'application/json',
      },
      parameter: {},
    });
    assert.ok(postOut && typeof postOut.getContent === 'function', 'doPost must return ContentService TextOutput');
    assert.equal(postOut.getMimeType(), 'JSON');
    const parsed = JSON.parse(postOut.getContent());
    assert.equal(parsed.ok, true);
  });

  test('F1-T1-06: appsscript.json manifest defines V8 runtime, timezone, and Execute-as-Owner public access', () => {
    const manifestPath = path.join(DEFAULT_SRC_DIR, 'appsscript.json');
    assert.equal(fs.existsSync(manifestPath), true, 'src/appsscript.json must exist');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.runtimeVersion, 'V8');
    assert.ok(manifest.timeZone, 'timeZone must be defined');
    assert.ok(manifest.webapp, 'webapp configuration must be defined');
    assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
    assert.match(String(manifest.webapp.access), /ANYONE/i);
  });
});

// ============================================================================
// F2: Auth, Session & RBAC (Auth.gs) — 6 tests
// ============================================================================

describe('Tier 1 — F2: Auth, Session & RBAC', () => {
  test('F2-T1-01: Admin PIN login issues token and apiGetSessionInfo confirms Admin session without PinHash', () => {
    const { env, adminToken, adminLogin } = bootstrapShopEnv();
    assert.equal(adminLogin.ok, true);
    assert.ok(adminToken && typeof adminToken === 'string');
    assert.equal(pick(adminLogin.data.user, 'vaiTro', 'VaiTro'), 'Admin');
    assert.deepEqual(deepHasAnyKey(adminLogin, ['PinHash', 'pinHash']), []);

    const sess = env.call('apiGetSessionInfo', adminToken);
    assert.equal(sess.ok, true);
    assert.equal(sess.data.authenticated, true);
    assert.equal(pick(sess.data.user, 'vaiTro', 'VaiTro'), 'Admin');
  });

  test('F2-T1-02: Staff PIN login succeeds and PhanQuyen stores hashed PIN, never plaintext', () => {
    const { env, staffLogin, staffToken } = bootstrapShopEnv();
    assert.equal(staffLogin.ok, true);
    assert.ok(staffToken);
    assert.equal(pick(staffLogin.data.user, 'vaiTro', 'VaiTro'), 'NhanVien');

    const pqRows = sheetRowsAsObjects(env, 'PhanQuyen');
    const staffRow = pqRows.find((r) => String(r.Email).toLowerCase() === 'staff@shop.vn');
    assert.ok(staffRow, 'Staff row must exist in PhanQuyen');
    assert.ok(staffRow.PinHash && String(staffRow.PinHash).length >= 16, 'PinHash must be populated');
    assert.notEqual(String(staffRow.PinHash), '5678', 'PinHash must NOT store plaintext PIN');
    assert.equal(String(staffRow.PinHash).includes('5678'), false);
  });

  test('F2-T1-03: Strict NhanVien RBAC strips all COGS/profit/margin/PIN fields across all read endpoints', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();

    env.call('apiSaveProduct', adminToken, {
      maSP: 'AO-RBAC-01',
      tenSP: 'Ao So Mi RBAC',
      danhMuc: 'Ao',
      mauSize: 'Trang - M',
      giaBanNiemYet: 300000,
      tonToiThieu: 2,
    });
    env.call('apiSaveCustomer', adminToken, {
      tenKH: 'Khach Le A',
      soDienThoai: '0911222333',
      nhomKH: 'Lẻ',
    });
    const custList = asArray(env.call('apiListCustomers', adminToken, '').data, 'customers', 'items');
    const maKh = pick(custList[0], 'MaKH', 'maKH', 'maKh');

    env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'AO-RBAC-01',
      soLuongNhap: 10,
      giaNhapDonVi: 111111,
      phiShipThue: 22222,
    });
    env.call('apiCreateSalesOrder', adminToken, {
      maKh,
      items: [{ maSP: 'AO-RBAC-01', soLuong: 2, giaBanThucTe: 300000, giamGiaPhiSan: 10000 }],
    });

    const endpoints = [
      env.call('apiGetBootstrapData', staffToken),
      env.call('apiGetDashboard', staffToken, {}),
      env.call('apiListProducts', staffToken, ''),
      env.call('apiListPurchaseLots', staffToken, {}),
      env.call('apiListSalesOrders', staffToken, {}),
    ];

    const extendedForbidden = [
      ...SENSITIVE_RBAC_KEYS,
      'giaVonApDung', 'giaVonBinhQuan', 'loiNhuan', 'bienLoiNhuan',
      'giaNhapDonVi', 'phiShipThue', 'giaVonThucTe', 'chiTietLo', 'pinHash',
    ];

    for (const res of endpoints) {
      assert.equal(res.ok, true);
      const leaks = deepHasAnyKey(res, extendedForbidden);
      assert.deepEqual(leaks, [], `RBAC leak detected for NhanVien: ${leaks.join(', ')}`);
      const serialized = JSON.stringify(res);
      assert.equal(serialized.includes('111111'), false, 'Unit cost sentinel leaked');
      assert.equal(serialized.includes('22222'), false, 'Shipping fee sentinel leaked');
    }
  });

  test('F2-T1-04: Admin receives full COGS, profit, margin, and lot breakdown across endpoints', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, {
      maSP: 'AO-ADM-01',
      tenSP: 'Ao Admin',
      danhMuc: 'Ao',
      mauSize: 'Den - L',
      giaBanNiemYet: 400000,
      tonToiThieu: 2,
    }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'AO-ADM-01',
      soLuongNhap: 5,
      giaNhapDonVi: 150000,
      phiShipThue: 50000, // GiaVonThucTe = 160000
    }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, {
      maKH: 'KH_LE',
      maSP: 'AO-ADM-01',
      soLuong: 2,
      giaBanThucTe: 400000,
      giamGiaPhiSan: 0,
    }).ok, true);

    const prods = asArray(env.call('apiListProducts', adminToken, '').data, 'products', 'items');
    const lots = asArray(env.call('apiListPurchaseLots', adminToken, {}).data, 'lots', 'items');
    const orders = asArray(env.call('apiListSalesOrders', adminToken, {}).data, 'orders', 'items');
    const dash = env.call('apiGetDashboard', adminToken, {});

    assert.equal(pick(prods[0], 'GiaVonBinhQuan', 'giaVonBinhQuan'), 160000);
    assert.equal(pick(lots[0], 'GiaVonThucTe', 'giaVonThucTe'), 160000);
    assert.equal(pick(orders[0], 'GiaVonApDung', 'giaVonApDung'), 160000);
    assert.equal(pick(orders[0], 'LoiNhuan', 'loiNhuan'), 480000);
    assert.ok(pick(orders[0], 'BienLoiNhuan_%', 'bienLoiNhuan') > 0);
    assert.ok(dash.ok && pick(dash.data, 'loiNhuan', 'tongLoiNhuan') !== undefined);
  });

  test('F2-T1-05: Logout invalidates session token immediately', () => {
    const { env, staffToken } = bootstrapShopEnv();
    const out = env.call('apiLogout', staffToken);
    assert.equal(out.ok, true);

    const sessAfter = env.call('apiGetSessionInfo', staffToken);
    assert.equal(sessAfter.ok, true);
    assert.equal(sessAfter.data.authenticated, false);

    const prodAfter = env.call('apiListProducts', staffToken, '');
    assert.equal(prodAfter.ok, false);
    assert.equal(prodAfter.code, 'UNAUTHORIZED');
  });

  test('F2-T1-06: apiManageUsers supports user creation, role/name update, PIN reset, and lock/unlock', () => {
    const { env, adminToken } = bootstrapShopEnv();

    const created = env.call('apiManageUsers', adminToken, 'create', {
      email: 'nv2@shop.vn',
      hoTen: 'Nhan Vien 2',
      vaiTro: 'NhanVien',
      pin: '1122',
      trangThai: 'Active',
    });
    assert.equal(created.ok, true);
    assert.equal(env.call('apiLogin', 'nv2@shop.vn', '1122').ok, true);

    const updated = env.call('apiManageUsers', adminToken, 'update', {
      email: 'nv2@shop.vn',
      hoTen: 'Truong Ca 2',
      vaiTro: 'Admin',
      pin: '9988',
    });
    assert.equal(updated.ok, true);
    const reLogin = env.call('apiLogin', 'nv2@shop.vn', '9988');
    assert.equal(reLogin.ok, true);
    assert.equal(pick(reLogin.data.user, 'vaiTro', 'VaiTro'), 'Admin');

    const locked = env.call('apiManageUsers', adminToken, 'lock', {
      email: 'nv2@shop.vn',
      trangThai: 'Locked',
    });
    assert.equal(locked.ok, true);
    const blockedLogin = env.call('apiLogin', 'nv2@shop.vn', '9988');
    assert.equal(blockedLogin.ok, false);
  });
});

// ============================================================================
// F3: Products & Variants (ProductService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F3: Products, Variants & Cache', () => {
  test('F3-T1-01: Create product persists 11-column SanPham row with TonKho = 0 and GiaVonBinhQuan = 0', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const res = env.call('apiSaveProduct', adminToken, {
      maSP: 'VAY01-DO-S',
      tenSP: 'Vay Hoa Nhi',
      danhMuc: 'Vay',
      mauSize: 'Do - S',
      giaBanNiemYet: 420000,
      tonToiThieu: 5,
      trangThai: 'DangBan',
    });
    assert.equal(res.ok, true);

    const rows = sheetRowsAsObjects(env, 'SanPham');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].MaSP, 'VAY01-DO-S');
    assert.equal(rows[0].TenSP, 'Vay Hoa Nhi');
    assert.equal(Number(rows[0].GiaBanNiemYet), 420000);
    assert.equal(Number(rows[0].TonKho), 0);
    assert.equal(Number(rows[0].GiaVonBinhQuan), 0);
    assert.equal(Number(rows[0].TonToiThieu), 5);
  });

  test('F3-T1-02: Updating product metadata preserves existing TonKho and GiaVonBinhQuan', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, {
      maSP: 'QJEAN-01',
      tenSP: 'Quan Jean Ong Rong',
      danhMuc: 'Quan',
      mauSize: 'Xanh - M',
      giaBanNiemYet: 380000,
      tonToiThieu: 3,
    });
    env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'QJEAN-01',
      soLuongNhap: 10,
      giaNhapDonVi: 180000,
      phiShipThue: 0,
    });

    const upd = env.call('apiSaveProduct', adminToken, {
      maSP: 'QJEAN-01',
      tenSP: 'Quan Jean Ong Rong V2',
      danhMuc: 'Quan',
      mauSize: 'Xanh - M',
      giaBanNiemYet: 410000,
      tonToiThieu: 4,
      isUpdate: true,
    });
    assert.equal(upd.ok, true);

    const rows = sheetRowsAsObjects(env, 'SanPham');
    assert.equal(rows[0].TenSP, 'Quan Jean Ong Rong V2');
    assert.equal(Number(rows[0].GiaBanNiemYet), 410000);
    assert.equal(Number(rows[0].TonKho), 10);
    assert.equal(Number(rows[0].GiaVonBinhQuan), 180000);
  });

  test('F3-T1-03: Independent SKU variants maintain separate TonKho balances', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, {
      maSP: 'VAY01-DO-S',
      tenSP: 'Vay Lua',
      danhMuc: 'Vay',
      mauSize: 'Do - S',
      giaBanNiemYet: 500000,
      tonToiThieu: 2,
    });
    env.call('apiSaveProduct', adminToken, {
      maSP: 'VAY01-DEN-M',
      tenSP: 'Vay Lua',
      danhMuc: 'Vay',
      mauSize: 'Den - M',
      giaBanNiemYet: 500000,
      tonToiThieu: 2,
    });
    env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'VAY01-DO-S',
      soLuongNhap: 8,
      giaNhapDonVi: 200000,
      phiShipThue: 0,
    });

    const rows = sheetRowsAsObjects(env, 'SanPham');
    const redS = rows.find((r) => r.MaSP === 'VAY01-DO-S');
    const blackM = rows.find((r) => r.MaSP === 'VAY01-DEN-M');
    assert.equal(Number(redS.TonKho), 8);
    assert.equal(Number(blackM.TonKho), 0);
  });

  test('F3-T1-04: Low-stock alert flags products where TonKho <= TonToiThieu', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, {
      maSP: 'LOW-01',
      tenSP: 'Ao Sap Het',
      danhMuc: 'Ao',
      mauSize: 'S',
      giaBanNiemYet: 200000,
      tonToiThieu: 5,
    });
    env.call('apiSaveProduct', adminToken, {
      maSP: 'OK-01',
      tenSP: 'Ao Du Hang',
      danhMuc: 'Ao',
      mauSize: 'M',
      giaBanNiemYet: 200000,
      tonToiThieu: 5,
    });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOW-01', soLuongNhap: 2, giaNhapDonVi: 80000, phiShipThue: 0 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'OK-01', soLuongNhap: 10, giaNhapDonVi: 80000, phiShipThue: 0 });

    const dash = env.call('apiGetDashboard', adminToken, {});
    assert.equal(dash.ok, true);
    const lowList = dash.data.lowStockProducts || [];
    const lowCodes = lowList.map((p) => pick(p, 'MaSP', 'maSP', 'maSp'));
    assert.equal(lowCodes.includes('LOW-01'), true);
    assert.equal(lowCodes.includes('OK-01'), false);
  });

  test('F3-T1-05: Product reads utilize CacheService and product writes invalidate stale cache', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, {
      maSP: 'CACHE-01',
      tenSP: 'Ao Cache V1',
      danhMuc: 'Ao',
      mauSize: 'M',
      giaBanNiemYet: 250000,
      tonToiThieu: 1,
    });

    const firstList = env.call('apiListProducts', adminToken, '');
    assert.equal(firstList.ok, true);
    const hitsBefore = env.stats.cacheHits;
    const secondList = env.call('apiListProducts', adminToken, '');
    assert.equal(secondList.ok, true);
    assert.ok(env.stats.cacheHits > hitsBefore || env.inspectCache().itemCount > 0, 'Product list should leverage CacheService');

    env.call('apiSaveProduct', adminToken, {
      maSP: 'CACHE-01',
      tenSP: 'Ao Cache V2',
      danhMuc: 'Ao',
      mauSize: 'M',
      giaBanNiemYet: 290000,
      tonToiThieu: 1,
      isUpdate: true,
    });
    const thirdList = asArray(env.call('apiListProducts', adminToken, '').data, 'products', 'items');
    assert.equal(pick(thirdList[0], 'TenSP', 'tenSP'), 'Ao Cache V2');
    assert.equal(Number(pick(thirdList[0], 'GiaBanNiemYet', 'giaBanNiemYet')), 290000);
  });
});

// ============================================================================
// F4: Suppliers & Safe Links (ProductService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F4: Suppliers & Safe Links', () => {
  test('F4-T1-01: Create supplier in NguonNhap linked to MaSP', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SP-SUP-1', tenSP: 'Dam Maxi', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 450000, tonToiThieu: 2 });

    const res = env.call('apiSaveSupplier', adminToken, {
      maSp: 'SP-SUP-1',
      tenShopXuong: 'Xuong May Quang Chau',
      linkMua: 'https://detail.1688.com/offer/123456.html',
      giaThamKhao: 145000,
      ghiChu: 'Vai lua loai 1',
    });
    assert.equal(res.ok, true);

    const rows = sheetRowsAsObjects(env, 'NguonNhap');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].MaSP, 'SP-SUP-1');
    assert.equal(rows[0].TenShop_Xuong, 'Xuong May Quang Chau');
    assert.equal(rows[0].LinkMua, 'https://detail.1688.com/offer/123456.html');
  });

  test('F4-T1-02: Multiple supplier links can be stored for a single MaSP', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SP-SUP-2', tenSP: 'Ao Khoac', danhMuc: 'Ao', mauSize: 'L', giaBanNiemYet: 600000, tonToiThieu: 2 });

    env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-2', tenShopXuong: 'Taobao A', linkMua: 'https://taobao.com/1', giaThamKhao: 210000 });
    env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-2', tenShopXuong: '1688 B', linkMua: 'https://1688.com/2', giaThamKhao: 195000 });
    env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-2', tenShopXuong: 'Xuong Noi Dia', linkMua: 'https://xuongvn.vn/3', giaThamKhao: 230000 });

    const rows = sheetRowsAsObjects(env, 'NguonNhap').filter((r) => r.MaSP === 'SP-SUP-2');
    assert.equal(rows.length, 3);
  });

  test('F4-T1-03: Update existing supplier in place by ID_Nguon without duplicating rows', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SP-SUP-3', tenSP: 'Chan Vay', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 300000, tonToiThieu: 2 });
    const created = env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-3', tenShopXuong: 'Shop Cu', linkMua: 'https://1688.com/a', giaThamKhao: 100000 });
    const idNguon = pick(created.data, 'ID_Nguon', 'idNguon') || sheetRowsAsObjects(env, 'NguonNhap')[0].ID_Nguon;

    const updated = env.call('apiSaveSupplier', adminToken, {
      idNguon,
      maSp: 'SP-SUP-3',
      tenShopXuong: 'Shop Moi Updated',
      linkMua: 'https://1688.com/a-v2',
      giaThamKhao: 95000,
    });
    assert.equal(updated.ok, true);

    const rows = sheetRowsAsObjects(env, 'NguonNhap');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].TenShop_Xuong, 'Shop Moi Updated');
    assert.equal(Number(rows[0].GiaThamKhao), 95000);
  });

  test('F4-T1-04: Delete supplier removes NguonNhap row while keeping SanPham and LoNhap intact', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SP-SUP-4', tenSP: 'Ao Thun', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 180000, tonToiThieu: 2 });
    env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-4', tenShopXuong: 'Shop X', linkMua: 'https://1688.com/x', giaThamKhao: 70000 });
    const idNguon = sheetRowsAsObjects(env, 'NguonNhap')[0].ID_Nguon;

    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'SP-SUP-4', idNguon, soLuongNhap: 5, giaNhapDonVi: 70000, phiShipThue: 0 });
    const del = env.call('apiDeleteSupplier', adminToken, idNguon);
    assert.equal(del.ok, true);

    assert.equal(sheetRowsAsObjects(env, 'NguonNhap').length, 0);
    assert.equal(sheetRowsAsObjects(env, 'SanPham').length, 1);
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 1);
  });

  test('F4-T1-05: Both http:// and https:// URLs with query strings are accepted intact', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'SP-SUP-5', tenSP: 'Quan Au', danhMuc: 'Quan', mauSize: 'L', giaBanNiemYet: 390000, tonToiThieu: 2 });

    const r1 = env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-5', tenShopXuong: 'HTTP Shop', linkMua: 'http://shop.vn/item?id=10&color=red', giaThamKhao: 150000 });
    const r2 = env.call('apiSaveSupplier', adminToken, { maSp: 'SP-SUP-5', tenShopXuong: 'HTTPS Shop', linkMua: 'https://1688.com/item?id=20&ref=abc', giaThamKhao: 140000 });
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);

    const links = sheetRowsAsObjects(env, 'NguonNhap').map((r) => r.LinkMua);
    assert.equal(links.includes('http://shop.vn/item?id=10&color=red'), true);
    assert.equal(links.includes('https://1688.com/item?id=20&ref=abc'), true);
  });
});

// ============================================================================
// F5: Drive Images & Lazy Serving (DriveService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F5: Drive Storage & Image Service', () => {
  test('F5-T1-01: Upload image creates /ERP_ThoiTrang/[MaSP]/ folder, HinhAnh row, and sets AnhDaiDien_ID', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-01', tenSP: 'Dam Da Hoi', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 950000, tonToiThieu: 1 });
    const img = createSampleBase64Image('image/jpeg', 256);

    const up = env.call('apiUploadProductImage', adminToken, {
      maSp: 'IMG-01',
      base64Data: img.dataUri,
      mimeType: 'image/jpeg',
      loaiAnh: 'AnhMau',
      thuTu: 1,
      setAsPrimary: true,
    });
    assert.equal(up.ok, true);

    const driveState = env.inspectDrive();
    assert.ok(driveState.folders.some((f) => f.name === 'ERP_ThoiTrang' && !f.trashed));
    assert.ok(driveState.folders.some((f) => f.name === 'IMG-01' && !f.trashed));
    const uploadedFile = driveState.files.find((f) => !f.trashed && f.mimeType === 'image/jpeg');
    assert.ok(uploadedFile, 'Uploaded JPEG must exist on Drive');
    assert.equal(uploadedFile.sharingAccess, 'PRIVATE', 'Drive image must stay PRIVATE');

    const imgRows = sheetRowsAsObjects(env, 'HinhAnh');
    assert.equal(imgRows.length, 1);
    assert.equal(imgRows[0].FileID, uploadedFile.id);

    const prodRows = sheetRowsAsObjects(env, 'SanPham');
    assert.equal(prodRows[0].AnhDaiDien_ID, uploadedFile.id);
  });

  test('F5-T1-02: Uploading 3 gallery images reuses single [MaSP] Drive folder', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-02', tenSP: 'Ao So Mi', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 320000, tonToiThieu: 2 });
    const img = createSampleBase64Image('image/webp', 120);

    for (const [idx, kind] of [[1, 'AnhMau'], [2, 'ChiTietVai'], [3, 'BangSize']]) {
      const r = env.call('apiUploadProductImage', adminToken, {
        maSp: 'IMG-02',
        base64Data: img.rawBase64,
        mimeType: 'image/webp',
        loaiAnh: kind,
        thuTu: idx,
        setAsPrimary: idx === 1,
      });
      assert.equal(r.ok, true);
    }

    const skuFolders = env.inspectDrive().folders.filter((f) => f.name === 'IMG-02' && !f.trashed);
    assert.equal(skuFolders.length, 1, 'Must reuse single [MaSP] folder');
    assert.equal(sheetRowsAsObjects(env, 'HinhAnh').length, 3);
  });

  test('F5-T1-03: apiGetProductImages returns metadata only without large Base64 blobs', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-03', tenSP: 'Chan Vay', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 280000, tonToiThieu: 2 });
    const img = createSampleBase64Image('image/jpeg', 2048);
    env.call('apiUploadProductImage', adminToken, { maSp: 'IMG-03', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true });

    const res = env.call('apiGetProductImages', adminToken, 'IMG-03');
    assert.equal(res.ok, true);
    const list = asArray(res.data, 'images', 'items');
    assert.equal(list.length, 1);
    assert.ok(pick(list[0], 'FileID', 'fileId'));
    assert.equal(JSON.stringify(res).includes('data:image/'), false, 'Metadata call must not inline Base64 blobs');
  });

  test('F5-T1-04: apiGetImagesBatch returns private Base64 Data URIs while keeping Drive files PRIVATE', () => {
    const { env, staffToken, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-04', tenSP: 'Set Bo', danhMuc: 'Set', mauSize: 'S', giaBanNiemYet: 490000, tonToiThieu: 1 });
    const img = createSampleBase64Image('image/jpeg', 180);

    const fileIds = [];
    for (let i = 1; i <= 3; i++) {
      env.call('apiUploadProductImage', adminToken, { maSp: 'IMG-04', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: i, setAsPrimary: i === 1 });
    }
    for (const r of sheetRowsAsObjects(env, 'HinhAnh')) fileIds.push(r.FileID);

    const batch = env.call('apiGetImagesBatch', staffToken, fileIds);
    assert.equal(batch.ok, true);
    for (const fid of fileIds) {
      assert.ok(String(batch.data[fid]).startsWith('data:image/jpeg;base64,'));
      assert.equal(env.drive.getFileById(fid).getSharingAccess(), 'PRIVATE');
    }
  });

  test('F5-T1-05: Deleting primary image trashes Drive file, removes HinhAnh row, and syncs AnhDaiDien_ID', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'IMG-05', tenSP: 'Vay Sync', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 390000, tonToiThieu: 1 });
    const img = createSampleBase64Image('image/jpeg', 128);

    env.call('apiUploadProductImage', adminToken, { maSp: 'IMG-05', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true });
    env.call('apiUploadProductImage', adminToken, { maSp: 'IMG-05', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'ChiTietVai', thuTu: 2, setAsPrimary: false });

    const imgRowsBefore = sheetRowsAsObjects(env, 'HinhAnh');
    const primaryRow = imgRowsBefore[0];
    const secondRow = imgRowsBefore[1];

    const del = env.call('apiDeleteProductImage', adminToken, primaryRow.ID_Anh);
    assert.equal(del.ok, true);
    assert.equal(env.drive.getFileById(primaryRow.FileID).isTrashed(), true);

    const imgRowsAfter = sheetRowsAsObjects(env, 'HinhAnh');
    assert.equal(imgRowsAfter.length, 1);
    assert.equal(imgRowsAfter[0].ID_Anh, secondRow.ID_Anh);

    const prodAfter = sheetRowsAsObjects(env, 'SanPham')[0];
    assert.equal(prodAfter.AnhDaiDien_ID, secondRow.FileID, 'Primary image should reassign to remaining image');

    const delLast = env.call('apiDeleteProductImage', adminToken, secondRow.ID_Anh);
    assert.equal(delLast.ok, true);
    assert.equal(sheetRowsAsObjects(env, 'SanPham')[0].AnhDaiDien_ID, '', 'AnhDaiDien_ID must clear when no images remain');
  });
});

// ============================================================================
// F6: Purchase Lots & Avg COGS (TradeService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F6: Purchase Lots & Weighted Average COGS', () => {
  test('F6-T1-01: Purchase lot calculates GiaVonThucTe = (GiaNhapDonVi * SoLuongNhap + PhiShip_Thue) / SoLuongNhap', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-01', tenSP: 'Ao Len', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 320000, tonToiThieu: 2 });

    const lotRes = env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'LOT-01',
      soLuongNhap: 10,
      giaNhapDonVi: 120000,
      phiShipThue: 50000,
      ngayNhap: '2026-12-01',
      ghiChu: 'Dot 1',
    });
    assert.equal(lotRes.ok, true);

    const lots = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(lots.length, 1);
    assert.equal(Number(lots[0].GiaVonThucTe), 125000);
    assert.equal(Number(lots[0].TonConLai), 10);
  });

  test('F6-T1-02: First purchase lot updates SanPham TonKho and GiaVonBinhQuan', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-02', tenSP: 'Ao Khoac Da', danhMuc: 'Ao', mauSize: 'L', giaBanNiemYet: 750000, tonToiThieu: 2 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-02', soLuongNhap: 10, giaNhapDonVi: 120000, phiShipThue: 50000 });

    const prod = sheetRowsAsObjects(env, 'SanPham')[0];
    assert.equal(Number(prod.TonKho), 10);
    assert.equal(Number(prod.GiaVonBinhQuan), 125000);
  });

  test('F6-T1-03: Multiple purchase lots update weighted average GiaVonBinhQuan accurately', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-03', tenSP: 'Vay Dai', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 480000, tonToiThieu: 2 });

    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-03', soLuongNhap: 10, giaNhapDonVi: 100000, phiShipThue: 0 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-03', soLuongNhap: 20, giaNhapDonVi: 160000, phiShipThue: 0 });

    const prod = sheetRowsAsObjects(env, 'SanPham')[0];
    assert.equal(Number(prod.TonKho), 30);
    assert.equal(Number(prod.GiaVonBinhQuan), 140000); // (10*100k + 20*160k)/30
  });

  test('F6-T1-04: Purchase lot acquires ScriptLock, calls SpreadsheetApp.flush() before releaseLock(), and clears cache', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-04', tenSP: 'Ao So Mi', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 250000, tonToiThieu: 1 });
    env.call('apiListProducts', adminToken, ''); // warm cache
    env.locks.timeline.length = 0;
    const flushBefore = env.stats.flushCount;

    const res = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-04', soLuongNhap: 5, giaNhapDonVi: 90000, phiShipThue: 0 });
    assert.equal(res.ok, true);
    assert.ok(env.stats.flushCount > flushBefore, 'flush() must be called');

    const events = env.locks.timeline.map((e) => e.event);
    const acqIdx = events.indexOf('acquire');
    const flushIdx = events.indexOf('flush');
    const relIdx = events.indexOf('release');
    assert.ok(acqIdx >= 0 && flushIdx > acqIdx && relIdx > flushIdx, `Expected acquire -> flush -> release, got ${events.join(' -> ')}`);

    const refreshed = asArray(env.call('apiListProducts', adminToken, '').data, 'products', 'items');
    assert.equal(Number(pick(refreshed[0], 'TonKho', 'tonKho')), 5);
  });

  test('F6-T1-05: apiListPurchaseLots shows costs to Admin and strips all cost fields for NhanVien', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'LOT-05', tenSP: 'Quan Tay', danhMuc: 'Quan', mauSize: 'M', giaBanNiemYet: 350000, tonToiThieu: 2 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LOT-05', soLuongNhap: 6, giaNhapDonVi: 135000, phiShipThue: 15000 });

    const adminLots = env.call('apiListPurchaseLots', adminToken, {});
    const staffLots = env.call('apiListPurchaseLots', staffToken, {});
    assert.equal(adminLots.ok, true);
    assert.equal(staffLots.ok, true);

    const aList = asArray(adminLots.data, 'lots', 'items');
    const sList = asArray(staffLots.data, 'lots', 'items');
    assert.equal(aList.length, 1);
    assert.equal(sList.length, 1);
    assert.equal(Number(pick(aList[0], 'GiaVonThucTe', 'giaVonThucTe')), 137500);
    assert.deepEqual(deepHasAnyKey(staffLots), []);
    assert.equal(JSON.stringify(staffLots).includes('137500'), false);
    assert.equal(JSON.stringify(staffLots).includes('135000'), false);
  });
});

// ============================================================================
// F7: Sales Orders, FIFO & Cancellation (TradeService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F7: Sales Orders, FIFO COGS & Cancellation', () => {
  test('F7-T1-01: Single-lot sales order deducts stock and computes LoiNhuan & BienLoiNhuan_% accurately', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'SALE-01', tenSP: 'Dam Cong So', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 2 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'SALE-01', soLuongNhap: 10, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);

    const orderRes = env.call('apiCreateSalesOrder', adminToken, {
      maKH: 'KH_LE',
      tenKH: 'Khach Le',
      maSP: 'SALE-01',
      soLuong: 3,
      giaBanThucTe: 250000,
      giamGiaPhiSan: 20000,
    });
    assert.equal(orderRes.ok, true);

    const prod = sheetRowsAsObjects(env, 'SanPham')[0];
    const lot = sheetRowsAsObjects(env, 'LoNhap')[0];
    const order = sheetRowsAsObjects(env, 'DonBan')[0];

    assert.equal(Number(prod.TonKho), 7);
    assert.equal(Number(lot.TonConLai), 7);
    assert.equal(Number(order.GiaVonApDung), 100000);
    assert.equal(Number(order.LoiNhuan), 390000); // (250000 - 20000 - 100000) * 3
    assert.ok(Math.abs(Number(order['BienLoiNhuan_%']) - 56.52) <= 0.05);
  });

  test('F7-T1-02: Multi-lot FIFO order splits across lots and recalculates SanPham GiaVonBinhQuan', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'FIFO-01', tenSP: 'Ao So Mi Lua', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'FIFO-01', ngayNhap: '2026-11-01', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'FIFO-01', ngayNhap: '2026-11-10', soLuongNhap: 5, giaNhapDonVi: 150000, phiShipThue: 0 }).ok, true);
    const custSeed = env.call('apiSaveCustomer', adminToken, { tenKH: 'Khach FIFO', soDienThoai: '0901112233', nhomKH: 'Lẻ' });
    assert.equal(custSeed.ok, true);
    const maKH = pick(custSeed.data, 'MaKH', 'maKH', 'maKh') || sheetRowsAsObjects(env, 'KhachHang')[0].MaKH;

    const res = env.call('apiCreateSalesOrder', adminToken, {
      maKH,
      maSP: 'FIFO-01',
      soLuong: 4,
      giaBanThucTe: 300000,
      giamGiaPhiSan: 0,
    });
    assert.equal(res.ok, true);

    const lots = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(Number(lots[0].TonConLai), 0);
    assert.equal(Number(lots[1].TonConLai), 3);

    const order = sheetRowsAsObjects(env, 'DonBan')[0];
    assert.equal(Number(order.GiaVonApDung), 125000); // (2*100k + 2*150k)/4
    assert.equal(Number(order.LoiNhuan), 700000); // (300k - 125k)*4

    const prod = sheetRowsAsObjects(env, 'SanPham')[0];
    assert.equal(Number(prod.TonKho), 3);
    assert.equal(Number(prod.GiaVonBinhQuan), 150000);
  });

  test('F7-T1-03: Multi-item checkout creates unique MaDon rows and deducts all SKUs atomically', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'CART-A', tenSP: 'Ao A', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'CART-B', tenSP: 'Vay B', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 350000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'CART-A', soLuongNhap: 5, giaNhapDonVi: 80000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'CART-B', soLuongNhap: 5, giaNhapDonVi: 140000, phiShipThue: 0 }).ok, true);

    const res = env.call('apiCreateSalesOrder', adminToken, {
      maKh: 'KH_LE',
      items: [
        { maSP: 'CART-A', soLuong: 2, giaBanThucTe: 200000, giamGiaPhiSan: 0 },
        { maSP: 'CART-B', soLuong: 1, giaBanThucTe: 350000, giamGiaPhiSan: 10000 },
      ],
    });
    assert.equal(res.ok, true);

    const orders = sheetRowsAsObjects(env, 'DonBan');
    assert.equal(orders.length, 2);
    assert.notEqual(orders[0].MaDon, orders[1].MaDon, 'Each DonBan line item must have a unique PK MaDon');

    const prods = sheetRowsAsObjects(env, 'SanPham');
    assert.equal(Number(prods.find((p) => p.MaSP === 'CART-A').TonKho), 3);
    assert.equal(Number(prods.find((p) => p.MaSP === 'CART-B').TonKho), 4);
  });

  test('F7-T1-04: apiCancelSalesOrder restores exact FIFO lot TonConLai and SanPham stock/average cost', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'CANC-01', tenSP: 'Ao Huy', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'CANC-01', ngayNhap: '2026-11-01', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'CANC-01', ngayNhap: '2026-11-05', soLuongNhap: 5, giaNhapDonVi: 150000, phiShipThue: 0 }).ok, true);

    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'CANC-01', soLuong: 4, giaBanThucTe: 300000, giamGiaPhiSan: 0 }).ok, true);
    const maDon = sheetRowsAsObjects(env, 'DonBan')[0].MaDon;

    const cancelRes = env.call('apiCancelSalesOrder', adminToken, maDon);
    assert.equal(cancelRes.ok, true);

    const order = sheetRowsAsObjects(env, 'DonBan')[0];
    assert.equal(order.TrangThaiDon, 'DaHuy');

    const lots = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(Number(lots[0].TonConLai), 2);
    assert.equal(Number(lots[1].TonConLai), 5);

    const prod = sheetRowsAsObjects(env, 'SanPham')[0];
    assert.equal(Number(prod.TonKho), 7);
    assert.ok(Math.abs(Number(prod.GiaVonBinhQuan) - Math.round((2 * 100000 + 5 * 150000) / 7)) <= 1);
  });

  test('F7-T1-05: apiListSalesOrders filters orders and enforces RBAC stripping for NhanVien', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'ORD-LIST', tenSP: 'Vay List', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 400000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ORD-LIST', soLuongNhap: 5, giaNhapDonVi: 160000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ORD-LIST', soLuong: 1, giaBanThucTe: 400000, giamGiaPhiSan: 0 }).ok, true);

    const adminOrders = env.call('apiListSalesOrders', adminToken, { trangThaiDon: 'HoanThanh' });
    const staffOrders = env.call('apiListSalesOrders', staffToken, { trangThaiDon: 'HoanThanh' });
    assert.equal(adminOrders.ok, true);
    assert.equal(staffOrders.ok, true);

    assert.equal(asArray(adminOrders.data, 'orders', 'items').length, 1);
    assert.equal(asArray(staffOrders.data, 'orders', 'items').length, 1);
    assert.deepEqual(deepHasAnyKey(staffOrders), []);
  });
});

// ============================================================================
// F8: Customers & Segmentation (TradeService.gs / CustomerService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F8: Customer Directory & Phone Normalization', () => {
  test('F8-T1-01: Create customer with segment VIP persists in KhachHang', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const res = env.call('apiSaveCustomer', adminToken, {
      tenKH: 'Nguyen Thi Hoa',
      soDienThoai: '0912345678',
      nhomKH: 'VIP',
      ghiChu: 'Mac size M',
    });
    assert.equal(res.ok, true);

    const rows = sheetRowsAsObjects(env, 'KhachHang');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].TenKH, 'Nguyen Thi Hoa');
    assert.equal(rows[0].NhomKH, 'VIP');
  });

  test('F8-T1-02: Leading-zero phone number is preserved as string in raw Sheet cell', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveCustomer', adminToken, {
      tenKH: 'Tran Van A',
      soDienThoai: '0901234567',
      nhomKH: 'Lẻ',
    });

    const rows = sheetRowsAsObjects(env, 'KhachHang');
    assert.strictEqual(rows[0].SoDienThoai, '0901234567');
  });

  test('F8-T1-03: International +84 formatted phone normalizes cleanly to 0-prefixed string', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const res = env.call('apiSaveCustomer', adminToken, {
      tenKH: 'Le Minh B',
      soDienThoai: '+84 901.234.567',
      nhomKH: 'Sỉ',
    });
    assert.equal(res.ok, true);

    const rows = sheetRowsAsObjects(env, 'KhachHang');
    assert.strictEqual(rows[0].SoDienThoai, '0901234567');
  });

  test('F8-T1-04: Updating customer upgrades segment from Le to Si in place', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveCustomer', adminToken, { tenKH: 'Khach C', soDienThoai: '0988777666', nhomKH: 'Lẻ' });
    const maKH = sheetRowsAsObjects(env, 'KhachHang')[0].MaKH;

    const upd = env.call('apiSaveCustomer', adminToken, {
      maKH,
      tenKH: 'Khach C Si',
      soDienThoai: '0988777666',
      nhomKH: 'Sỉ',
      ghiChu: 'Lay si 20c/tuan',
    });
    assert.equal(upd.ok, true);

    const rows = sheetRowsAsObjects(env, 'KhachHang');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].NhomKH, 'Sỉ');
    assert.equal(rows[0].TenKH, 'Khach C Si');
  });

  test('F8-T1-05: apiListCustomers searches by phone substring and filters by segment', () => {
    const { env, staffToken } = bootstrapShopEnv();
    env.call('apiSaveCustomer', staffToken, { tenKH: 'VIP Mot', soDienThoai: '0901000111', nhomKH: 'VIP' });
    env.call('apiSaveCustomer', staffToken, { tenKH: 'Le Hai', soDienThoai: '0901000222', nhomKH: 'Lẻ' });

    const res = env.call('apiListCustomers', staffToken, { query: '0901', nhomKh: 'VIP' });
    assert.equal(res.ok, true);
    const list = asArray(res.data, 'customers', 'items');
    assert.equal(list.length, 1);
    assert.equal(pick(list[0], 'TenKH', 'tenKH'), 'VIP Mot');
  });
});

// ============================================================================
// F9: Yearly Data Archiving (ArchiveService.gs) — 5 tests
// ============================================================================

describe('Tier 1 — F9: Yearly Data Archiving', () => {
  function seedArchiveScenario(env, adminToken) {
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'ARC-01', tenSP: 'Ao Archive', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);
    // 2025 Lot 1: 2 units, will be fully sold in 2025 -> TonConLai = 0
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ARC-01', ngayNhap: '2025-06-01', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ARC-01', ngayBan: '2025-07-01', soLuong: 2, giaBanThucTe: 300000, giamGiaPhiSan: 0 }).ok, true);
    // 2025 Lot 2: 5 units, unsold -> TonConLai = 5 (must NOT be archived!)
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ARC-01', ngayNhap: '2025-12-15', soLuongNhap: 5, giaNhapDonVi: 120000, phiShipThue: 0 }).ok, true);
    // 2026 Order: 1 unit sold in 2026 (must remain active!)
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'ARC-01', ngayBan: '2026-02-01', soLuong: 1, giaBanThucTe: 320000, giamGiaPhiSan: 0 }).ok, true);
  }

  test('F9-T1-01: apiArchiveYear creates native Archive_ERP_2025 Spreadsheet inside /ERP_ThoiTrang/_Archive/', () => {
    const { env, adminToken } = bootstrapShopEnv();
    seedArchiveScenario(env, adminToken);

    const arch = env.call('apiArchiveYear', adminToken, 2025);
    assert.equal(arch.ok, true);

    const drive = env.inspectDrive();
    const archFile = drive.files.find((f) => f.name === 'Archive_ERP_2025' && !f.trashed);
    assert.ok(archFile, 'Archive_ERP_2025 native Spreadsheet must exist on Drive');
    assert.ok(archFile.parents.includes('_Archive'), 'Archive file must be moved to _Archive folder');
  });

  test('F9-T1-02: apiArchiveYear moves 2025 DonBan rows to archive while keeping 2026 DonBan active', () => {
    const { env, adminToken } = bootstrapShopEnv();
    seedArchiveScenario(env, adminToken);

    const arch = env.call('apiArchiveYear', adminToken, 2025);
    assert.equal(arch.ok, true);

    const activeOrders = sheetRowsAsObjects(env, 'DonBan');
    assert.equal(activeOrders.length, 1);
    assert.ok(String(activeOrders[0].NgayBan).startsWith('2026'));

    const archFile = env.inspectDrive().files.find((f) => f.name === 'Archive_ERP_2025');
    const archData = env.inspectSpreadsheet(archFile.id);
    assert.ok(archData.sheets.DonBan && archData.sheets.DonBan.length >= 2, '2025 DonBan must be archived');
  });

  test('F9-T1-03: apiArchiveYear moves settled 2025 LoNhap (TonConLai == 0) out of active sheet', () => {
    const { env, adminToken } = bootstrapShopEnv();
    seedArchiveScenario(env, adminToken);

    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    const activeLots = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(activeLots.every((l) => Number(l.TonConLai) > 0), true, 'Settled 2025 lot must be removed from active LoNhap');

    const archFile = env.inspectDrive().files.find((f) => f.name === 'Archive_ERP_2025');
    const archData = env.inspectSpreadsheet(archFile.id);
    assert.ok(archData.sheets.LoNhap && archData.sheets.LoNhap.length >= 2, 'Settled 2025 LoNhap must be in archive');
  });

  test('F9-T1-04: apiArchiveYear retains unsettled 2025 LoNhap (TonConLai > 0) in active LoNhap', () => {
    const { env, adminToken } = bootstrapShopEnv();
    seedArchiveScenario(env, adminToken);

    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    const activeLots = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(activeLots.length, 1);
    assert.equal(Number(activeLots[0].TonConLai), 4); // 5 - 1 sold in 2026
  });

  test('F9-T1-05: apiArchiveYear runs under ScriptLock + flush() and invalidates caches', () => {
    const { env, adminToken } = bootstrapShopEnv();
    seedArchiveScenario(env, adminToken);
    env.locks.timeline.length = 0;
    const flushBefore = env.stats.flushCount;

    const arch = env.call('apiArchiveYear', adminToken, 2025);
    assert.equal(arch.ok, true);
    assert.ok(env.stats.flushCount > flushBefore);

    const events = env.locks.timeline.map((e) => e.event);
    const acq = events.indexOf('acquire');
    const fl = events.indexOf('flush');
    const rel = events.indexOf('release');
    assert.ok(acq >= 0 && fl > acq && rel > fl);
  });
});

// ============================================================================
// F10: Frontend 5-Module SPA, <canvas> & iOS/Android UX — 7 tests
// ============================================================================

describe('Tier 1 — F10: Frontend 5-Module SPA, Canvas & iOS/Android UX', () => {
  test('T1-F10-1: doGet renders valid HTML template with Styles, Scripts, and mobile PWA meta tags', () => {
    const { env } = bootstrapShopEnv();
    const web = env.renderWebApp({});
    assert.ok(web.html.includes('<style') && web.html.includes('<script'));
    const tags = Object.fromEntries(web.metaTags.map((t) => [t.name, t.content]));
    assert.ok(tags.viewport && /width=device-width/i.test(tags.viewport) && /viewport-fit=cover/i.test(tags.viewport));
    assert.equal(tags['apple-mobile-web-app-capable'], 'yes');
    assert.equal(tags['mobile-web-app-capable'], 'yes');
  });

  test('T1-F10-2: Login modal flow persists token to localStorage and switches cleanly across all 5 SPA tabs', async () => {
    const { env } = bootstrapShopEnv();
    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.flushAsync();

    // Unauthenticated boot should present login form and keep workspace gated
    assert.equal(browser.localStorage.length, 0);
    await browser.loginViaUI('admin@shop.vn', '1234');

    assert.ok(browser.rpcLog.some((r) => r.fnName === 'apiLogin' && r.result && r.result.ok));
    assert.ok(browser.localStorage.length >= 1, 'Session token must persist in localStorage');

    const tabPatterns = [
      /tổng quan|dashboard/i,
      /sản phẩm|product/i,
      /nhập lô|nguồn|lot|supplier/i,
      /bán hàng|đơn|sale|order/i,
      /khách hàng|customer/i,
    ];
    for (const pat of tabPatterns) {
      const btn = browser.findTabButton(pat);
      assert.ok(btn, `Tab button matching ${pat} must exist`);
      btn.click();
      await browser.flushAsync();
    }
    assert.deepEqual(browser.uncaughtErrors, [], 'Zero uncaught JS errors during 5-tab navigation');
  });

  test('T1-F10-3: Role-aware UI hides COGS, profit, margin, and Admin controls for NhanVien across all tabs', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'UI-RBAC', tenSP: 'Vay UI RBAC', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 450000, tonToiThieu: 2 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'UI-RBAC', soLuongNhap: 5, giaNhapDonVi: 111111, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'UI-RBAC', soLuong: 2, giaBanThucTe: 450000, giamGiaPhiSan: 0 }).ok, true);

    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('staff@shop.vn', '5678');

    for (const pat of [/tổng quan|dashboard/i, /sản phẩm|product/i, /nhập lô|lot/i, /bán hàng|sale/i]) {
      const btn = browser.findTabButton(pat);
      if (btn) {
        btn.click();
        await browser.flushAsync();
      }
      const leakCheck = browser.assertNoCostOrProfitLeak(browser.document.body, ['111111', '677778']);
      assert.equal(leakCheck.ok, true, `UI leaked sensitive data on ${pat}: ${leakCheck.leaked.join(', ')}`);
    }

    const adminControls = browser.document.querySelectorAll('[data-admin-only], .admin-only, #btn-archive-year, [data-action="open-users-modal"]');
    for (const ctrl of adminControls) {
      assert.equal(browser.isVisible(ctrl), false, 'Admin-only controls must be absent/hidden for NhanVien');
    }
    assert.equal(browser.document.querySelector('#btn-archive-year'), null, 'Archive button must not render for NhanVien');
    assert.equal(browser.document.querySelector('[data-action="open-users-modal"]'), null, 'Users modal trigger must not render for NhanVien');
  });

  test('T1-F10-4: Sales order live estimator displays net revenue + profit/margin for Admin, revenue-only for NhanVien', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'EST-01', tenSP: 'Ao Estimator', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'EST-01', soLuongNhap: 10, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);

    async function fillSalesEstimator(email, pin) {
      const browser = createBrowserSession(env, { profile: 'desktop' });
      await browser.loginViaUI(email, pin);
      const salesTab = browser.findTabButton(/bán hàng|đơn|sale/i);
      assert.ok(salesTab, 'Sales tab button must exist');
      salesTab.click();
      await browser.flushAsync();

      const salesRoot = browser.document.querySelector('#sales-order-form') || browser.document.querySelector('#tab-sales');
      assert.ok(salesRoot, 'Sales form/tab container must exist');

      const skuSel = salesRoot.querySelector('select[name*="maSP" i], select[id*="sale" i][id*="sp" i], select[id*="masp" i], select[data-field="maSP"]');
      assert.ok(skuSel, 'Sales SKU select must exist');
      skuSel.value = 'EST-01';
      skuSel.dispatchEvent({ type: 'change', bubbles: true });

      const qtyIn = salesRoot.querySelector('input[name*="soLuong" i], input[id*="qty" i], input[id*="soLuong" i]');
      const priceIn = salesRoot.querySelector('input[name*="giaBan" i], input[id*="giaBan" i], input[id*="price" i]');
      const discIn = salesRoot.querySelector('input[name*="giamGia" i], input[id*="giamGia" i], input[id*="discount" i]');
      assert.ok(qtyIn, 'Sales quantity input must exist');
      assert.ok(priceIn, 'Sales price input must exist');
      assert.ok(discIn, 'Sales discount input must exist');

      qtyIn.value = '3';
      qtyIn.dispatchEvent({ type: 'input', bubbles: true });
      priceIn.value = '250000';
      priceIn.dispatchEvent({ type: 'input', bubbles: true });
      discIn.value = '25000';
      discIn.dispatchEvent({ type: 'input', bubbles: true });
      await browser.flushAsync();
      return browser;
    }

    const adminBrowser = await fillSalesEstimator('admin@shop.vn', '1234');
    assert.equal(adminBrowser.rpcLog.filter((r) => r.fnName === 'apiCreateSalesOrder').length, 0);
    const adminText = adminBrowser.getVisibleText(adminBrowser.document.querySelector('#tab-sales') || adminBrowser.document.body);
    assert.match(adminText, /675[.,]?000/, 'Admin must see live net revenue 675,000');
    assert.match(adminText, /375[.,]?000/, 'Admin must see live profit 375,000');
    assert.match(adminText, /55\.56%/, 'Admin must see live margin 55.56%');

    const staffBrowser = await fillSalesEstimator('staff@shop.vn', '5678');
    const staffText = staffBrowser.getVisibleText(staffBrowser.document.querySelector('#tab-sales') || staffBrowser.document.body);
    assert.match(staffText, /675[.,]?000/, 'Staff must see live net revenue 675,000');
    assert.equal(/375[.,]?000/.test(staffText), false, 'Staff must NOT see live profit 375,000');
    assert.equal(/300[.,]?000/.test(staffText), false, 'Staff must NOT see live estimated cost 300,000');
  });

  test('T1-F10-5: Responsive CSS enforces Desktop/Mobile switch, App Shell flex, >=16px inputs, >=44px targets & safe-area fallback', () => {
    const { env } = bootstrapShopEnv();
    const web = env.renderWebApp({});
    const ast = parseCssRules(web.extracted.stylesText);

    const mobileMediaRules = ast.findRules({ mediaRegex: /max-width:\s*768px/i });
    assert.ok(mobileMediaRules.length > 0, 'Must define <= 768px mobile media query');

    const flexShell = ast.findRules({ prop: 'display', valueRegex: /flex/i });
    assert.ok(flexShell.length > 0, 'App Shell flex layout required');

    const inputFontRules = ast.findRules({ selectorRegex: /\b(input|select|textarea)\b/i, prop: 'font-size' });
    assert.ok(inputFontRules.length > 0, 'Input font-size rule must be defined');
    for (const r of inputFontRules) {
      const px = ast.getNumericPx(r.declarations['font-size']);
      if (px !== null) assert.ok(px >= 16, `Input font-size ${px}px must be >= 16px to prevent iOS zoom`);
    }

    const tapTargetRules = ast.findRules({ prop: 'min-height' });
    assert.ok(tapTargetRules.some((r) => (ast.getNumericPx(r.declarations['min-height']) || 0) >= 44), 'Tap targets >= 44px required');

    const touchActionRules = ast.findRules({ prop: 'touch-action', valueRegex: /manipulation/i });
    assert.ok(touchActionRules.length > 0, 'touch-action: manipulation required');

    assert.match(web.extracted.stylesText, /env\(safe-area-inset-bottom/i);
  });

  test('T1-F10-6: Client <canvas> compression encodes WebP 0.82 on Android and falls back to JPEG 0.82 on iOS Safari', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'CANV-01', tenSP: 'Ao Canvas', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 200000, tonToiThieu: 1 }).ok, true);

    for (const profile of ['android-budget', 'ios-safari']) {
      const browser = createBrowserSession(env, { profile });
      await browser.loginViaUI('admin@shop.vn', '1234');
      browser.findTabButton(/sản phẩm|product/i).click();
      await browser.flushAsync();

      await browser.uploadImageViaUI({ name: 'dress.jpg', type: 'image/jpeg', width: 2400, height: 3200, size: 3500000 }, 'CANV-01');

      assert.ok(browser.canvasHistory.length >= 1, `Canvas must be invoked on ${profile}`);
      const c = browser.canvasHistory[browser.canvasHistory.length - 1];
      assert.ok(c.maxWidth <= 1000 && c.maxWidth > 0, `Resized canvas width ${c.maxWidth} must be <= 1000px`);
      assert.equal(c.finalWidth, 0, 'Canvas width must be zeroed after export');
      assert.equal(c.finalHeight, 0, 'Canvas height must be zeroed after export');
      assert.equal(browser.blobUrlStats.revoked, browser.blobUrlStats.created, 'All ObjectURLs must be revoked');

      const webpCall = c.toDataUrlCalls.find((x) => x.mime === 'image/webp');
      assert.ok(webpCall && Math.abs(webpCall.quality - 0.82) < 0.01, 'WebP 0.82 probe must run first');
      if (profile === 'ios-safari') {
        const jpegFallback = c.toDataUrlCalls.find((x) => x.mime === 'image/jpeg');
        assert.ok(jpegFallback && Math.abs(jpegFallback.quality - 0.82) < 0.01, 'iOS Safari must fall back to JPEG 0.82');
      }
    }
  });

  test('T1-F10-7: In-app install guide modal presents both iOS Safari and Android Add-to-Home-Screen steps', async () => {
    const { env } = bootstrapShopEnv();
    const browser = createBrowserSession(env, { profile: 'ios-safari' });
    await browser.loginViaUI('staff@shop.vn', '5678');

    const modal = browser.openInstallGuideViaUI();
    assert.ok(modal, 'Install guide modal must open on click');
    assert.equal(browser.isVisible(modal), true);
    const txt = modal.textContent;
    assert.match(txt, /safari/i);
    assert.match(txt, /chia sẻ|share/i);
    assert.match(txt, /android|chrome|samsung internet/i);
    assert.match(txt, /màn hình chính|home screen|cài đặt/i);
  });
});
