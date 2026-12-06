'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadGasBackend } = require('./gas_loader');

const EXPECTED_SHEETS = {
  SanPham: [
    'MaSP', 'TenSP', 'DanhMuc', 'MauSize', 'GiaBanNiemYet',
    'GiaVonBinhQuan', 'TonKho', 'TonToiThieu', 'AnhDaiDien_ID', 'TrangThai', 'CapNhat'
  ],
  HinhAnh: ['ID_Anh', 'MaSP', 'LoaiAnh', 'FileID', 'ThuTu', 'NgayThem'],
  NguonNhap: ['ID_Nguon', 'MaSP', 'TenShop_Xuong', 'LinkMua', 'GiaThamKhao', 'GhiChu'],
  LoNhap: [
    'MaLo', 'NgayNhap', 'MaSP', 'ID_Nguon', 'SoLuongNhap',
    'GiaNhapDonVi', 'PhiShip_Thue', 'GiaVonThucTe', 'TonConLai', 'GhiChu'
  ],
  KhachHang: ['MaKH', 'TenKH', 'SoDienThoai', 'NhomKH', 'GhiChu'],
  DonBan: [
    'MaDon', 'NgayBan', 'MaKH', 'TenKH', 'MaSP', 'SoLuong',
    'GiaBanThucTe', 'GiamGia_PhiSan', 'GiaVonApDung', 'LoiNhuan',
    'BienLoiNhuan_%', 'NguoiTao', 'TrangThaiDon', 'ChiTietLo', 'GhiChu'
  ],
  PhanQuyen: ['Email', 'HoTen', 'VaiTro', 'PinHash', 'TrangThai']
};

const FORBIDDEN_STAFF_KEYS = new Set([
  'GiaVonApDung',
  'GiaVonBinhQuan',
  'LoiNhuan',
  'BienLoiNhuan_%',
  'GiaNhapDonVi',
  'PhiShip_Thue',
  'GiaVonThucTe',
  'ChiTietLo',
  'PinHash',
  'tongVon',
  'tongLoiNhuan',
  'bienLoiNhuanTB',
  'loiNhuan',
  'bienLoiNhuan'
]);

function assertNoForbiddenKeys(obj, pathLabel = 'root') {
  if (obj === null || obj === undefined || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      assertNoForbiddenKeys(obj[i], `${pathLabel}[${i}]`);
    }
    return;
  }
  for (const key of Object.keys(obj)) {
    assert.ok(
      !FORBIDDEN_STAFF_KEYS.has(key),
      `Forbidden sensitive key "${key}" leaked to NhanVien at ${pathLabel}`
    );
    assertNoForbiddenKeys(obj[key], `${pathLabel}.${key}`);
  }
}

function bootstrapShopEnv(opts = {}) {
  const env = loadGasBackend(opts);
  const initRes = env.call('initDatabase', {
    adminEmail: 'admin@shop.vn',
    adminName: 'Chủ Shop',
    adminPin: '123456'
  });
  assert.equal(initRes.ok, true);

  const adminLogin = env.call('apiLogin', 'admin@shop.vn', '123456');
  assert.equal(adminLogin.ok, true);
  const adminToken = adminLogin.data.token;

  const staffCreate = env.call('apiManageUsers', adminToken, 'create', {
    email: 'staff@shop.vn',
    hoTen: 'Nhân Viên A',
    vaiTro: 'NhanVien',
    pin: '654321'
  });
  assert.equal(staffCreate.ok, true);

  const staffLogin = env.call('apiLogin', 'staff@shop.vn', '654321');
  assert.equal(staffLogin.ok, true);
  const staffToken = staffLogin.data.token;

  return { env, adminToken, staffToken };
}

describe('Backend Mini-ERP Test Suite (M2)', () => {
  describe('1. Bootstrap & Code.gs', () => {
    it('initDatabase creates all 7 sheets with exact headers, @ phone format, and idempotency', () => {
      const env = loadGasBackend({
        htmlFiles: {
          Index: '<html><body>App</body></html>',
          Styles: '<style>.app{color:red}</style>'
        }
      });

      const res1 = env.call('initDatabase', {
        adminEmail: 'boss@shop.vn',
        adminPin: '999999'
      });
      assert.equal(res1.ok, true);
      assert.equal(res1.data.seededAdminEmail, 'boss@shop.vn');

      const ss = env.globals.SpreadsheetApp.getActiveSpreadsheet();
      for (const [sheetName, headers] of Object.entries(EXPECTED_SHEETS)) {
        const sheet = ss.getSheetByName(sheetName);
        assert.ok(sheet, `Sheet ${sheetName} must exist`);
        assert.equal(sheet.getFrozenRows(), 1);
        const actualHeaders = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
        assert.deepEqual(actualHeaders, headers);
      }

      const khSheet = ss.getSheetByName('KhachHang');
      assert.equal(khSheet.getRange(2, 3, 1, 1).getNumberFormat(), '@');

      // Seed a product, then re-run initDatabase to confirm idempotency
      const login = env.call('apiLogin', 'boss@shop.vn', '999999');
      assert.equal(login.ok, true);
      env.call('apiSaveProduct', login.data.token, {
        maSP: 'VAY01',
        tenSP: 'Váy Lụa',
        giaBanNiemYet: 450000
      });

      const res2 = env.call('initDatabase');
      assert.equal(res2.ok, true);
      assert.equal(res2.data.seededAdminEmail, null);
      const list = env.call('apiListProducts', login.data.token, {});
      assert.equal(list.data.length, 1);
      assert.equal(list.data[0].MaSP, 'VAY01');

      // apiInitDatabase rejects unauthenticated or NhanVien once users exist
      const unauthInit = env.call('apiInitDatabase', '');
      assert.equal(unauthInit.ok, false);
      assert.equal(unauthInit.code, 'UNAUTHORIZED');

      // doGet & include
      const htmlOut = env.call('doGet', {});
      const metaTags = htmlOut.getMetaTags();
      assert.ok(metaTags.some((m) => m.name === 'viewport' && m.content.includes('viewport-fit=cover')));
      assert.ok(metaTags.some((m) => m.name === 'apple-mobile-web-app-capable' && m.content === 'yes'));
      assert.ok(metaTags.some((m) => m.name === 'mobile-web-app-capable' && m.content === 'yes'));
      assert.match(env.call('include', 'Styles'), /\.app\{color:red\}/);

      assert.equal(env.controls.singleCellReads, 0);
      assert.equal(env.controls.singleCellWrites, 0);
    });

    it('erpExtractYear converts UTC ISO timestamps and Date cells using Asia/Ho_Chi_Minh timezone boundary', () => {
      const env = loadGasBackend();
      // 2026-01-01 02:00:00+07:00 == 2025-12-31T19:00:00.000Z -> must extract 2026
      const ictNewYearDate = new Date('2025-12-31T19:00:00.000Z');
      assert.equal(env.call('erpExtractYear', ictNewYearDate), '2026');
      assert.equal(env.call('erpExtractYear', '2025-12-31T19:00:00.000Z'), '2026');
      assert.equal(env.call('erpExtractYear', '2026-01-01T02:00:00+07:00'), '2026');
      // 2025-12-31 23:59:59+07:00 == 2025-12-31T16:59:59.000Z -> must extract 2025
      assert.equal(env.call('erpExtractYear', '2025-12-31T16:59:59.000Z'), '2025');
      // Date-only string fallback
      assert.equal(env.call('erpExtractYear', '2025-05-10'), '2025');
      // Vietnamese dd/MM/yyyy strings (including day > 12) and Invalid Date
      assert.equal(env.call('erpExtractYear', '25/12/2025'), '2025');
      assert.equal(env.call('erpExtractYear', '31/12/2025'), '2025');
      assert.equal(env.call('erpExtractYear', '01/02/2025'), '2025');
      assert.equal(env.call('erpExtractYear', '31/12/2025 23:59:59'), '2025');
      assert.equal(env.call('erpExtractYear', new Date('invalid')), '');
      assert.equal(env.call('erpExtractYear', '31/02/2025'), '');
      assert.equal(env.call('erpExtractYear', '31/04/2025'), '');
      assert.equal(env.call('erpExtractYear', '32/13/2025'), '');
      assert.equal(env.call('erpExtractYear', '2025-02-31'), '');

      // erpParseDateMs: Vietnamese dd/MM/yyyy ([HH:mm[:ss]]) & date-only YYYY-MM-DD in ICT (+07:00) + calendar validation
      assert.equal(
        new Date(env.call('erpParseDateMs', '25/12/2025')).toISOString(),
        '2025-12-24T17:00:00.000Z'
      );
      assert.equal(
        new Date(env.call('erpParseDateMs', '31/12/2025 23:59:59')).toISOString(),
        '2025-12-31T16:59:59.000Z'
      );
      assert.equal(
        new Date(env.call('erpParseDateMs', '01/02/2025')).toISOString(),
        '2025-01-31T17:00:00.000Z'
      );
      assert.equal(
        new Date(env.call('erpParseDateMs', '2025-12-01')).toISOString(),
        '2025-11-30T17:00:00.000Z'
      );
      assert.equal(
        new Date(env.call('erpParseDateMs', '29/02/2024')).toISOString(),
        '2024-02-28T17:00:00.000Z'
      );
      assert.equal(env.call('erpParseDateMs', '31/02/2025'), 0);
      assert.equal(env.call('erpParseDateMs', '31/04/2025'), 0);
      assert.equal(env.call('erpParseDateMs', '29/02/2025'), 0);
      assert.equal(env.call('erpParseDateMs', '32/13/2025'), 0);
      assert.equal(env.call('erpParseDateMs', '25/12/2025 24:00:00'), 0);
      assert.equal(env.call('erpParseDateMs', '25/12/2025 12:60:00'), 0);
      assert.equal(env.call('erpParseDateMs', '25/12/2025 12:00:60'), 0);
      assert.equal(env.call('erpParseDateMs', new Date('invalid')), 0);
    });
  });

  describe('2. Auth, Session & RBAC (Edge #1 & #2)', () => {
    let env, adminToken, staffToken;

    beforeEach(() => {
      ({ env, adminToken, staffToken } = bootstrapShopEnv());
    });

    it('rejects unknown users, bad PIN, locked users, empty Session email, and bad explicit tokens', () => {
      const badPin = env.call('apiLogin', 'admin@shop.vn', '000000');
      assert.equal(badPin.ok, false);
      assert.equal(badPin.code, 'UNAUTHORIZED');

      const unknown = env.call('apiLogin', 'nobody@shop.vn', '123456');
      assert.equal(unknown.ok, false);
      assert.equal(unknown.code, 'UNAUTHORIZED');

      // Lock staff account
      const lockRes = env.call('apiManageUsers', adminToken, 'lock', { email: 'staff@shop.vn' });
      assert.equal(lockRes.ok, true);
      const lockedLogin = env.call('apiLogin', 'staff@shop.vn', '654321');
      assert.equal(lockedLogin.ok, false);
      assert.equal(lockedLogin.code, 'UNAUTHORIZED');

      // Existing staff token is immediately invalidated when locked
      const lockedAccess = env.call('apiListProducts', staffToken, {});
      assert.equal(lockedAccess.ok, false);
      assert.equal(lockedAccess.code, 'UNAUTHORIZED');

      // Empty Session fallback returns UNAUTHORIZED
      const noToken = env.call('apiListProducts', '', {});
      assert.equal(noToken.ok, false);
      assert.equal(noToken.code, 'UNAUTHORIZED');

      // Non-empty Session SSO fallback works ONLY when no explicit bad token was given
      env.controls.activeUserEmail = 'admin@shop.vn';
      const ssoInfo = env.call('apiGetSessionInfo', '');
      assert.equal(ssoInfo.ok, true);
      assert.equal(ssoInfo.data.authenticated, true);
      assert.equal(ssoInfo.data.authMode, 'session');

      const badExplicitToken = env.call('apiListProducts', 'forged_bad_token', {});
      assert.equal(badExplicitToken.ok, false);
      assert.equal(badExplicitToken.code, 'UNAUTHORIZED');
    });

    it('handles apiLogout and 12h token TTL expiration', () => {
      const logoutRes = env.call('apiLogout', staffToken);
      assert.equal(logoutRes.ok, true);
      assert.equal(env.call('apiListProducts', staffToken, {}).code, 'UNAUTHORIZED');

      // Advance 12h + 1s -> adminToken expires
      env.controls.advanceTimeMs(12 * 3600 * 1000 + 1000);
      const expiredRes = env.call('apiListProducts', adminToken, {});
      assert.equal(expiredRes.ok, false);
      assert.equal(expiredRes.code, 'UNAUTHORIZED');
    });

    it('opportunistically prunes expired ERP_SESS_* keys in PropertiesService when key count > 50 while keeping active and config keys', () => {
      const props = env.globals.PropertiesService.getScriptProperties();
      props.setProperty('MASTER_SPREADSHEET_ID', 'ss_main');

      const expiredPayload = JSON.stringify({
        email: 'staff@shop.vn',
        hoTen: 'Nhân Viên A',
        vaiTro: 'NhanVien',
        expiresAt: env.controls.nowMs - 5000
      });
      for (let i = 0; i < 52; i++) {
        props.setProperty('ERP_SESS_expired_' + i, expiredPayload);
      }

      const activeKeepPayload = JSON.stringify({
        email: 'staff@shop.vn',
        hoTen: 'Nhân Viên A',
        vaiTro: 'NhanVien',
        expiresAt: env.controls.nowMs + 600000
      });
      props.setProperty('ERP_SESS_active_keep', activeKeepPayload);

      const loginRes = env.call('apiLogin', 'admin@shop.vn', '123456');
      assert.equal(loginRes.ok, true);

      const remainingKeys = props.getKeys();
      const expiredRemaining = remainingKeys.filter((k) => k.startsWith('ERP_SESS_expired_'));
      assert.equal(expiredRemaining.length, 0, 'All expired ERP_SESS_* properties must be pruned');
      assert.ok(remainingKeys.includes('ERP_SESS_active_keep'), 'Unexpired session must remain');
      assert.ok(remainingKeys.includes('ERP_SESS_' + loginRes.data.token), 'Newly created session must remain');
      assert.equal(props.getProperty('MASTER_SPREADSHEET_ID'), 'ss_main', 'Non-session property must remain');
    });

    it('strips all COGS/profit/hash fields from NhanVien across all endpoints while Admin gets full data', () => {
      env.call('apiSaveProduct', adminToken, {
        maSP: 'AO01',
        tenSP: 'Áo Sơ Mi Lụa',
        danhMuc: 'Áo',
        mauSize: 'Trắng / M',
        giaBanNiemYet: 320000,
        tonToiThieu: 5
      });
      env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'AO01',
        soLuongNhap: 10,
        giaNhapDonVi: 120000,
        phiShipThue: 30000
      });
      env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'AO01',
        soLuong: 2,
        giaBanThucTe: 320000,
        giamGiaPhiSan: 20000
      });

      // Verify Admin sees full COGS & profit
      const adminDash = env.call('apiGetDashboard', adminToken, {});
      assert.equal(adminDash.ok, true);
      assert.equal(adminDash.data.doanhThu, 600000);
      assert.equal(adminDash.data.loiNhuan, 354000);
      assert.ok(adminDash.data.bienLoiNhuan > 0);

      const adminProds = env.call('apiListProducts', adminToken, {});
      assert.equal(adminProds.data[0].GiaVonBinhQuan, 123000);
      assert.equal(adminProds.data[0].TonKho, 8);

      // Verify NhanVien receives ZERO sensitive keys on every endpoint
      const staffEndpoints = [
        env.call('apiGetBootstrapData', staffToken),
        env.call('apiGetDashboard', staffToken, {}),
        env.call('apiListProducts', staffToken, {}),
        env.call('apiListPurchaseLots', staffToken, {}),
        env.call('apiListSalesOrders', staffToken, {}),
        env.call('apiCreateSalesOrder', staffToken, {
          maKH: 'KH_LE',
          maSP: 'AO01',
          soLuong: 1,
          giaBanThucTe: 320000,
          giamGiaPhiSan: 0
        })
      ];
      for (const res of staffEndpoints) {
        assert.equal(res.ok, true);
        assertNoForbiddenKeys(res.data);
      }

      // NhanVien blocked from Admin-only endpoints
      assert.equal(env.call('apiManageUsers', staffToken, 'list', {}).code, 'FORBIDDEN');
      assert.equal(env.call('apiArchiveYear', staffToken, 2025).code, 'FORBIDDEN');
      assert.equal(env.call('apiInitDatabase', staffToken).code, 'FORBIDDEN');

      // PinHash never stored plaintext and never returned even to Admin
      const userList = env.call('apiManageUsers', adminToken, 'list', {});
      assert.equal(userList.ok, true);
      assertNoForbiddenKeys(userList.data);
      const rawAuthRows = env.globals.SpreadsheetApp.getActiveSpreadsheet()
        .getSheetByName('PhanQuyen').getRange(2, 1, 2, 5).getValues();
      assert.notEqual(rawAuthRows[0][3], '123456');
      assert.equal(rawAuthRows[0][3].length, 64);

      // Prevent locking last active Admin
      const lockLastAdmin = env.call('apiManageUsers', adminToken, 'lock', { email: 'admin@shop.vn' });
      assert.equal(lockLastAdmin.ok, false);
      assert.equal(lockLastAdmin.code, 'VALIDATION_ERROR');

      // Unlock + resetPin + delete user workflow
      const lockStaff = env.call('apiManageUsers', adminToken, 'lock', { email: 'staff@shop.vn' });
      assert.equal(lockStaff.ok, true);
      const unlockStaff = env.call('apiManageUsers', adminToken, 'unlock', { email: 'staff@shop.vn' });
      assert.equal(unlockStaff.ok, true);
      const resetPin = env.call('apiManageUsers', adminToken, 'resetPin', { email: 'staff@shop.vn', pin: '778899' });
      assert.equal(resetPin.ok, true);
      assert.equal(env.call('apiLogin', 'staff@shop.vn', '778899').ok, true);
      const delStaff = env.call('apiManageUsers', adminToken, 'delete', { email: 'staff@shop.vn' });
      assert.equal(delStaff.ok, true);
    });
  });

  describe('3. Products & Suppliers', () => {
    let env, adminToken;

    beforeEach(() => {
      ({ env, adminToken } = bootstrapShopEnv());
    });

    it('validates product CRUD, variant SKU duplication, low-stock alerts, and safe supplier URLs', () => {
      const p1 = env.call('apiSaveProduct', adminToken, {
        mode: 'create',
        maSP: 'VAY01-DO-S',
        tenSP: 'Váy Midi Đỏ',
        danhMuc: 'Váy',
        mauSize: 'Đỏ / S',
        giaBanNiemYet: 490000,
        tonToiThieu: 3
      });
      assert.equal(p1.ok, true);
      assert.equal(p1.data.isLowStock, true);

      const dup = env.call('apiSaveProduct', adminToken, {
        mode: 'create',
        maSP: 'VAY01-DO-S',
        tenSP: 'Váy Trùng',
        giaBanNiemYet: 490000
      });
      assert.equal(dup.ok, false);
      assert.equal(dup.code, 'DUPLICATE_KEY');

      const neg = env.call('apiSaveProduct', adminToken, {
        mode: 'create',
        maSP: 'VAY02',
        tenSP: 'Váy Lỗi',
        giaBanNiemYet: -1000
      });
      assert.equal(neg.ok, false);
      assert.equal(neg.code, 'VALIDATION_ERROR');

      const dupVariant = env.call('apiSaveProduct', adminToken, {
        mode: 'duplicate',
        maSP: 'VAY01-DO-M',
        tenSP: 'Váy Midi Đỏ',
        danhMuc: 'Váy',
        mauSize: 'Đỏ / M',
        giaBanNiemYet: 490000,
        tonToiThieu: 3
      });
      assert.equal(dupVariant.ok, true);

      // Update product preserves existing TonKho & GiaVonBinhQuan (cannot be clobbered by catalog edit)
      env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'VAY01-DO-S',
        soLuongNhap: 4,
        giaNhapDonVi: 200000
      });
      const updProd = env.call('apiSaveProduct', adminToken, {
        mode: 'update',
        maSP: 'VAY01-DO-S',
        tenSP: 'Váy Midi Đỏ Phiên Bản Mới',
        giaBanNiemYet: 520000,
        tonToiThieu: 2,
        TonKho: 999,
        GiaVonBinhQuan: 1
      });
      assert.equal(updProd.ok, true);
      assert.equal(updProd.data.TonKho, 4);
      assert.equal(updProd.data.GiaVonBinhQuan, 200000);
      assert.equal(updProd.data.isLowStock, false);

      // Unsafe javascript: supplier link rejected
      const badSup = env.call('apiSaveSupplier', adminToken, {
        maSP: 'VAY01-DO-S',
        tenShopXuong: 'Xưởng XSS',
        linkMua: 'javascript:alert(1)',
        giaThamKhao: 150000
      });
      assert.equal(badSup.ok, false);
      assert.equal(badSup.code, 'VALIDATION_ERROR');

      const goodSup = env.call('apiSaveSupplier', adminToken, {
        maSP: 'VAY01-DO-S',
        tenShopXuong: 'Xưởng May Quảng Châu',
        linkMua: 'https://detail.1688.com/offer/123456.html',
        giaThamKhao: 150000
      });
      assert.equal(goodSup.ok, true);

      const delSup = env.call('apiDeleteSupplier', adminToken, goodSup.data.ID_Nguon);
      assert.equal(delSup.ok, true);
      assert.equal(env.call('apiListSuppliers', adminToken, 'VAY01-DO-S').data.length, 0);
    });
  });

  describe('4. LoNhap & DonBan Core, FIFO, Margins, Concurrency & Cancel (Edge #3–#8)', () => {
    let env, adminToken, staffToken;

    beforeEach(() => {
      ({ env, adminToken, staffToken } = bootstrapShopEnv());
      env.call('apiSaveProduct', adminToken, {
        maSP: 'DAM01',
        tenSP: 'Đầm Tơ Tằm',
        giaBanNiemYet: 300000,
        tonToiThieu: 2
      });
    });

    it('computes LoNhap COGS accurately and rejects zero/negative inputs', () => {
      const badLot = env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'DAM01',
        soLuongNhap: 0,
        giaNhapDonVi: 100000,
        phiShipThue: 50000
      });
      assert.equal(badLot.ok, false);
      assert.equal(badLot.code, 'VALIDATION_ERROR');
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data.length, 0);

      const lot = env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'DAM01',
        soLuongNhap: 10,
        giaNhapDonVi: 100000,
        phiShipThue: 50000
      });
      assert.equal(lot.ok, true);
      assert.equal(lot.data.lot.GiaVonThucTe, 105000);
      assert.equal(lot.data.lot.TonConLai, 10);
      assert.equal(lot.data.product.TonKho, 10);
      assert.equal(lot.data.product.GiaVonBinhQuan, 105000);
    });

    it('enforces stock check, deterministic multi-lot FIFO, weighted GiaVonApDung, GiaVonBinhQuan sync, and cancellation', () => {
      // Lo1: 2 @ 100,000 (earlier date), Lo2: 5 @ 150,000 (later date)
      const lo1 = env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_1',
        ngayNhap: '2026-11-01T08:00:00Z',
        maSP: 'DAM01',
        soLuongNhap: 2,
        giaNhapDonVi: 100000,
        phiShipThue: 0
      });
      const lo2 = env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_2',
        ngayNhap: '2026-11-02T08:00:00Z',
        maSP: 'DAM01',
        soLuongNhap: 5,
        giaNhapDonVi: 150000,
        phiShipThue: 0
      });
      assert.equal(lo1.ok, true);
      assert.equal(lo2.ok, true);

      // Exceeds total stock (7): request 10
      const overOrder = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 10,
        giaBanThucTe: 300000
      });
      assert.equal(overOrder.ok, false);
      assert.equal(overOrder.code, 'INSUFFICIENT_STOCK');
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 7);

      // Order 4 units: consumes 2 @ 100k + 2 @ 150k => GiaVonApDung = 125,000
      // Net price = 250,000 - 25,000 = 225,000 => LoiNhuan = (225000 - 125000)*4 = 400,000
      // BienLoiNhuan_% = (400000 / 900000) * 100 = 44.44
      const orderRes = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 4,
        giaBanThucTe: 250000,
        giamGiaPhiSan: 25000
      });
      assert.equal(orderRes.ok, true);
      const ord = orderRes.data.order;
      assert.equal(ord.GiaVonApDung, 125000);
      assert.equal(ord.LoiNhuan, 400000);
      assert.equal(ord['BienLoiNhuan_%'], 44.44);
      assert.equal(ord.TrangThaiDon, 'HoanThanh');

      const prodAfter = env.call('apiListProducts', adminToken, {}).data[0];
      assert.equal(prodAfter.TonKho, 3);
      assert.equal(prodAfter.GiaVonBinhQuan, 150000);

      const lotsAfter = env.call('apiListPurchaseLots', adminToken, {}).data;
      assert.equal(lotsAfter.find((l) => l.MaLo === 'LO_1').TonConLai, 0);
      assert.equal(lotsAfter.find((l) => l.MaLo === 'LO_2').TonConLai, 3);

      // Cancel order -> restores exact lots & stock
      const cancelRes = env.call('apiCancelSalesOrder', adminToken, ord.MaDon);
      assert.equal(cancelRes.ok, true);
      assert.equal(cancelRes.data.order.TrangThaiDon, 'DaHuy');
      assert.equal(cancelRes.data.product.TonKho, 7);

      const lotsRestored = env.call('apiListPurchaseLots', adminToken, {}).data;
      assert.equal(lotsRestored.find((l) => l.MaLo === 'LO_1').TonConLai, 2);
      assert.equal(lotsRestored.find((l) => l.MaLo === 'LO_2').TonConLai, 5);

      // Double cancel rejected
      const doubleCancel = env.call('apiCancelSalesOrder', adminToken, ord.MaDon);
      assert.equal(doubleCancel.ok, false);
      assert.equal(doubleCancel.code, 'VALIDATION_ERROR');
    });

    it('breaks same-date FIFO ties deterministically by row order and validates cumulative multi-item cart stock', () => {
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_SAME_A',
        ngayNhap: '2026-11-10T08:00:00Z',
        maSP: 'DAM01',
        soLuongNhap: 2,
        giaNhapDonVi: 90000
      });
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_SAME_B',
        ngayNhap: '2026-11-10T08:00:00Z',
        maSP: 'DAM01',
        soLuongNhap: 2,
        giaNhapDonVi: 110000
      });

      // Multi-item cart requesting 3 + 2 = 5 > total 4 -> INSUFFICIENT_STOCK, zero mutations
      const overCart = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        items: [
          { maSP: 'DAM01', soLuong: 3, giaBanThucTe: 300000 },
          { maSP: 'DAM01', soLuong: 2, giaBanThucTe: 280000 }
        ]
      });
      assert.equal(overCart.ok, false);
      assert.equal(overCart.code, 'INSUFFICIENT_STOCK');
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 4);

      // Valid multi-item cart: 2 units (consumes LO_SAME_A @ 90k) + 1 unit (consumes LO_SAME_B @ 110k)
      const okCart = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        items: [
          { maSP: 'DAM01', soLuong: 2, giaBanThucTe: 300000 },
          { maSP: 'DAM01', soLuong: 1, giaBanThucTe: 280000 }
        ]
      });
      assert.equal(okCart.ok, true);
      assert.equal(okCart.data.orders.length, 2);
      assert.equal(okCart.data.orders[0].GiaVonApDung, 90000);
      assert.equal(okCart.data.orders[1].GiaVonApDung, 110000);
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 1);
    });

    it('orders FIFO lots and filters apiGetDashboard accurately with dd/MM/yyyy dates and ICT day bounds', () => {
      // Later lot inserted first ('25/12/2025' @ 200k), earlier lot inserted second ('01/02/2025' @ 100k)
      const loDec = env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_DEC25',
        ngayNhap: '25/12/2025',
        maSP: 'DAM01',
        soLuongNhap: 3,
        giaNhapDonVi: 200000,
        phiShipThue: 0
      });
      const loFeb = env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_FEB01',
        ngayNhap: '01/02/2025',
        maSP: 'DAM01',
        soLuongNhap: 3,
        giaNhapDonVi: 100000,
        phiShipThue: 0
      });
      assert.equal(loDec.ok, true);
      assert.equal(loFeb.ok, true);

      // FIFO must pick LO_FEB01 (100k) before LO_DEC25 (200k)
      const ord1 = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_VN_1',
        ngayBan: '01/12/2025 02:00:00',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 300000
      });
      assert.equal(ord1.ok, true);
      assert.equal(ord1.data.order.GiaVonApDung, 100000);

      const ord2 = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_VN_2',
        ngayBan: '26/12/2025',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 350000
      });
      assert.equal(ord2.ok, true);
      assert.equal(ord2.data.order.GiaVonApDung, 100000);

      const ord3 = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_VN_3',
        ngayBan: '31/12/2025 23:59:59',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 400000
      });
      assert.equal(ord3.ok, true);
      assert.equal(ord3.data.order.GiaVonApDung, 100000);

      // Out-of-range boundary orders (Nov 30 23:59:59 ICT and Jan 1 00:00:00 ICT) -> LO_DEC25 (200k)
      const ordBefore = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_VN_BEFORE',
        ngayBan: '30/11/2025 23:59:59',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 500000
      });
      const ordAfter = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_VN_AFTER',
        ngayBan: '01/01/2026 00:00:00',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 600000
      });
      assert.equal(ordBefore.ok, true);
      assert.equal(ordBefore.data.order.GiaVonApDung, 200000);
      assert.equal(ordAfter.ok, true);
      assert.equal(ordAfter.data.order.GiaVonApDung, 200000);

      // ISO date-only bounds cover full ICT Dec 1 00:00:00 through Dec 31 23:59:59.999
      const dashIso = env.call('apiGetDashboard', adminToken, {
        fromDate: '2025-12-01',
        toDate: '2025-12-31'
      });
      assert.equal(dashIso.ok, true);
      assert.equal(dashIso.data.soDon, 3);
      assert.equal(dashIso.data.doanhThu, 1050000);

      // Vietnamese dd/MM/yyyy date-only bounds match identically
      const dashVn = env.call('apiGetDashboard', adminToken, {
        fromDate: '01/12/2025',
        toDate: '31/12/2025'
      });
      assert.equal(dashVn.ok, true);
      assert.equal(dashVn.data.soDon, 3);
      assert.equal(dashVn.data.doanhThu, 1050000);
    });

    it('guards BienLoiNhuan_% against division by zero (100% voucher) and negative net revenue sign inversion', () => {
      env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'DAM01',
        soLuongNhap: 5,
        giaNhapDonVi: 100000,
        phiShipThue: 0
      });

      const zeroRev = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 200000,
        giamGiaPhiSan: 200000
      });
      assert.equal(zeroRev.ok, true);
      assert.equal(zeroRev.data.order.LoiNhuan, -100000);
      assert.equal(zeroRev.data.order['BienLoiNhuan_%'], 0);

      const negRev = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 200000,
        giamGiaPhiSan: 220000
      });
      assert.equal(negRev.ok, true);
      assert.equal(negRev.data.order.LoiNhuan, -120000);
      assert.equal(negRev.data.order['BienLoiNhuan_%'], 0);
    });

    it('serializes concurrent last-unit checkout, flushes before lock release, handles LOCK_TIMEOUT, and rolls back partial write failures', () => {
      env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'DAM01',
        soLuongNhap: 1,
        giaNhapDonVi: 100000,
        phiShipThue: 0
      });

      // Inject another caller completing a sale right when lock is acquired
      let injectedSaleResult = null;
      env.controls.onLockAcquired = () => {
        // Simulate concurrent writer committed just before this transaction reads inside lock
        const ss = env.globals.SpreadsheetApp.getActiveSpreadsheet();
        const prodSheet = ss.getSheetByName('SanPham');
        const lotSheet = ss.getSheetByName('LoNhap');
        const prodGrid = prodSheet.getRange(1, 1, 2, 11).getValues();
        prodGrid[1][6] = 0; // TonKho = 0
        prodSheet.getRange(1, 1, 2, 11).setValues(prodGrid);
        const lotGrid = lotSheet.getRange(1, 1, 2, 10).getValues();
        lotGrid[1][8] = 0; // TonConLai = 0
        lotSheet.getRange(1, 1, 2, 10).setValues(lotGrid);
        injectedSaleResult = 'committed';
      };

      const secondCaller = env.call('apiCreateSalesOrder', staffToken, {
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 1,
        giaBanThucTe: 300000
      });
      assert.equal(injectedSaleResult, 'committed');
      assert.equal(secondCaller.ok, false);
      assert.equal(secondCaller.code, 'INSUFFICIENT_STOCK');

      // Verify flush happened before releaseLock on all write locks
      const releases = env.controls.lockHistory.filter((h) => h.op === 'releaseLock');
      assert.ok(releases.length > 0);
      for (const rel of releases) {
        assert.equal(rel.flushedBeforeRelease, true);
      }

      // Lock timeout simulation
      env.controls.simulateLockTimeout = true;
      const timeoutRes = env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'DAM01',
        soLuongNhap: 5,
        giaNhapDonVi: 100000
      });
      assert.equal(timeoutRes.ok, false);
      assert.equal(timeoutRes.code, 'LOCK_TIMEOUT');
      env.controls.simulateLockTimeout = false;

      // Partial-write rollback: fail when writing SanPham during apiCreatePurchaseLot
      env.controls.failOnSheetWrite = { sheetName: 'SanPham', op: 'setValues' };
      const rollbackRes = env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'DAM01',
        soLuongNhap: 5,
        giaNhapDonVi: 100000
      });
      env.controls.failOnSheetWrite = null;
      assert.equal(rollbackRes.ok, false);
      assert.equal(rollbackRes.code, 'WRITE_ROLLBACK');

      // Confirm LoNhap remained untouched (only 1 lot, not 2)
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data.length, 1);
    });

    it('rejects duplicate MaLo and duplicate MaDon (single and multi-item) with DUPLICATE_KEY without mutating stock', () => {
      const lot1 = env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_DUP_01',
        maSP: 'DAM01',
        soLuongNhap: 10,
        giaNhapDonVi: 100000,
        phiShipThue: 0
      });
      assert.equal(lot1.ok, true);

      const lotDup = env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_DUP_01',
        maSP: 'DAM01',
        soLuongNhap: 5,
        giaNhapDonVi: 200000,
        phiShipThue: 0
      });
      assert.equal(lotDup.ok, false);
      assert.equal(lotDup.code, 'DUPLICATE_KEY');
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data.length, 1);
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 10);
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].GiaVonBinhQuan, 100000);

      const ord1 = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_DUP_01',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 2,
        giaBanThucTe: 300000
      });
      assert.equal(ord1.ok, true);

      const ordDup = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_DUP_01',
        maKH: 'KH_LE',
        maSP: 'DAM01',
        soLuong: 2,
        giaBanThucTe: 300000
      });
      assert.equal(ordDup.ok, false);
      assert.equal(ordDup.code, 'DUPLICATE_KEY');
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 8);
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data[0].TonConLai, 8);
      assert.equal(env.call('apiListSalesOrders', adminToken, {}).data.length, 1);

      // Multi-item cart collision against existing -01 suffixed order ID
      const cartOk = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_CART_01',
        maKH: 'KH_LE',
        items: [
          { maSP: 'DAM01', soLuong: 1, giaBanThucTe: 300000 },
          { maSP: 'DAM01', soLuong: 1, giaBanThucTe: 300000 }
        ]
      });
      assert.equal(cartOk.ok, true);
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 6);

      const cartDup = env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_CART_01',
        maKH: 'KH_LE',
        items: [
          { maSP: 'DAM01', soLuong: 2, giaBanThucTe: 300000 },
          { maSP: 'DAM01', soLuong: 2, giaBanThucTe: 300000 }
        ]
      });
      assert.equal(cartDup.ok, false);
      assert.equal(cartDup.code, 'DUPLICATE_KEY');
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 6);
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data[0].TonConLai, 6);
    });
  });

  describe('5. Customer Directory & Phone Normalization (Edge #9)', () => {
    it('normalizes Vietnamese phone numbers and preserves leading zero in KhachHang sheet', () => {
      const { env, adminToken } = bootstrapShopEnv();

      const c1 = env.call('apiSaveCustomer', adminToken, {
        tenKH: 'Nguyễn Lan Anh',
        soDienThoai: '0901234567',
        nhomKH: 'VIP'
      });
      assert.equal(c1.ok, true);
      assert.equal(c1.data.SoDienThoai, '0901234567');

      const c2 = env.call('apiSaveCustomer', adminToken, {
        tenKH: 'Trần Minh',
        soDienThoai: '+84 912.345.678',
        nhomKH: 'Sỉ'
      });
      assert.equal(c2.ok, true);
      assert.equal(c2.data.SoDienThoai, '0912345678');

      // Duplicate normalized phone rejected
      const dupPhone = env.call('apiSaveCustomer', adminToken, {
        tenKH: 'Khách Trùng SĐT',
        soDienThoai: '+84 901-234-567',
        nhomKH: 'Lẻ'
      });
      assert.equal(dupPhone.ok, false);
      assert.equal(dupPhone.code, 'DUPLICATE_KEY');

      // Raw sheet readback confirms leading zero preserved as string
      const rawPhone = env.globals.SpreadsheetApp.getActiveSpreadsheet()
        .getSheetByName('KhachHang').getRange(2, 3, 2, 1).getValues();
      assert.equal(typeof rawPhone[0][0], 'string');
      assert.equal(rawPhone[0][0], '0901234567');
      assert.equal(rawPhone[1][0], '0912345678');

      const list = env.call('apiListCustomers', adminToken, { nhomKH: 'VIP' });
      assert.equal(list.ok, true);
      assert.equal(list.data.length, 1);
      assert.equal(list.data[0].TenKH, 'Nguyễn Lan Anh');
    });
  });

  describe('6. DriveService (Folder Cache, Private Upload, Orphan Cleanup, Trash Sync & Batch Fetch)', () => {
    let env, adminToken;

    beforeEach(() => {
      ({ env, adminToken } = bootstrapShopEnv());
      env.call('apiSaveProduct', adminToken, {
        maSP: 'SET01',
        tenSP: 'Set Áo Quần',
        giaBanNiemYet: 550000
      });
    });

    it('uploads private images, prevents public sharing, cleans orphan Drive files on sheet failure, syncs AnhDaiDien_ID on delete, and enforces batch max 8', () => {
      const b64Sample = Buffer.from('fake-webp-binary-data').toString('base64');

      const up1 = env.call('apiUploadProductImage', adminToken, {
        maSP: 'SET01',
        mimeType: 'image/webp',
        base64Data: 'data:image/webp;base64,' + b64Sample,
        loaiAnh: 'MauMac',
        thuTu: 1,
        setAsPrimary: true
      });
      assert.equal(up1.ok, true);
      assert.equal(up1.data.isPrimary, true);

      const up2 = env.call('apiUploadProductImage', adminToken, {
        maSP: 'SET01',
        mimeType: 'image/jpeg',
        base64Data: b64Sample,
        loaiAnh: 'ChiTietVai',
        thuTu: 2,
        setAsPrimary: false
      });
      assert.equal(up2.ok, true);

      // Assert zero public sharing calls
      const shareCalls = env.controls.driveCalls.filter((c) => c.op === 'setSharing');
      assert.equal(shareCalls.length, 0);

      // Verify /ERP_ThoiTrang/SET01/ folder created only once
      const folderCreates = env.controls.driveCalls.filter(
        (c) => c.op === 'createFolder' && c.name === 'SET01'
      );
      assert.equal(folderCreates.length, 1);

      // Orphan file cleanup when HinhAnh write fails
      const filesCountBefore = env.state.drive.filesById.size;
      env.controls.failOnSheetWrite = { sheetName: 'HinhAnh', op: 'setValues' };
      const failedUp = env.call('apiUploadProductImage', adminToken, {
        maSP: 'SET01',
        mimeType: 'image/jpeg',
        base64Data: b64Sample
      });
      env.controls.failOnSheetWrite = null;
      assert.equal(failedUp.ok, false);
      assert.equal(failedUp.code, 'WRITE_ROLLBACK');

      // Newly created orphan file must be trashed
      const filesArr = Array.from(env.state.drive.filesById.values());
      assert.equal(filesArr.length, filesCountBefore + 1);
      assert.equal(filesArr[filesArr.length - 1].isTrashed(), true);

      // Lazy batch fetch (valid + missing + max 8 cap)
      const batchOk = env.call('apiGetImagesBatch', adminToken, [up1.data.fileId, 'missing_id']);
      assert.equal(batchOk.ok, true);
      assert.ok(batchOk.data[up1.data.fileId].startsWith('data:image/webp;base64,'));
      assert.equal(batchOk.data.missing_id, null);

      const batchTooMany = env.call('apiGetImagesBatch', adminToken, new Array(9).fill(up1.data.fileId));
      assert.equal(batchTooMany.ok, false);
      assert.equal(batchTooMany.code, 'VALIDATION_ERROR');

      // Delete primary image -> trashes file & reassigns AnhDaiDien_ID to image 2
      const del1 = env.call('apiDeleteProductImage', adminToken, up1.data.image.ID_Anh);
      assert.equal(del1.ok, true);
      assert.equal(del1.data.nextPrimaryFileId, up2.data.fileId);
      assert.equal(env.globals.DriveApp.getFileById(up1.data.fileId).isTrashed(), true);
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].AnhDaiDien_ID, up2.data.fileId);
    });
  });

  describe('7. Chunked CacheService > 100 KB (Edge #12)', () => {
    it('chunks >100 KB catalog payloads across CacheService keys without throwing and applies RBAC post-cache', () => {
      const { env, adminToken, staffToken } = bootstrapShopEnv();

      // Seed 550 Vietnamese products directly into SanPham sheet (> 110 KB JSON)
      const ss = env.globals.SpreadsheetApp.getActiveSpreadsheet();
      const prodSheet = ss.getSheetByName('SanPham');
      const rows = [EXPECTED_SHEETS.SanPham];
      for (let i = 1; i <= 550; i++) {
        rows.push([
          'SP' + String(i).padStart(4, '0'),
          'Đầm Lụa Hoa Nhí Thời Trang Cao Cấp Mẫu Số ' + i + ' Phiên Bản Đặc Biệt',
          'Váy Đầm',
          'Hồng Pastel / Size M',
          350000 + i,
          180000,
          12,
          3,
          '',
          'DangBan',
          '2026-12-03T00:00:00Z'
        ]);
      }
      prodSheet.getRange(1, 1, rows.length, EXPECTED_SHEETS.SanPham.length).setValues(rows);

      // Admin call populates chunked cache
      const adminList = env.call('apiListProducts', adminToken, {});
      assert.equal(adminList.ok, true);
      assert.equal(adminList.data.length, 550);

      // Verify cache has multiple chunks all <= 102,400 bytes
      const metaRaw = env.globals.CacheService.getScriptCache().get('ERP_PROD_LIST_V1_meta');
      assert.ok(metaRaw, 'Chunked cache meta key must exist');
      const meta = JSON.parse(metaRaw);
      assert.ok(meta.count >= 2, 'Expected >= 2 chunks for >100 KB catalog');
      for (let c = 0; c < meta.count; c++) {
        const chunkVal = env.globals.CacheService.getScriptCache().get('ERP_PROD_LIST_V1_' + c);
        assert.ok(chunkVal && Buffer.byteLength(chunkVal, 'utf8') <= 100 * 1024);
      }

      // NhanVien reading warm Admin cache must STILL have GiaVonBinhQuan stripped
      const callsBefore = env.controls.sheetCalls.length;
      const staffList = env.call('apiListProducts', staffToken, {});
      assert.equal(staffList.ok, true);
      assert.equal(staffList.data.length, 550);
      assertNoForbiddenKeys(staffList.data);
      const sanPhamReads = env.controls.sheetCalls
        .slice(callsBefore)
        .filter((c) => c.sheet === 'SanPham' && c.op === 'getValues');
      assert.equal(sanPhamReads.length, 0, 'Staff list read should hit chunked cache');

      // Saving a product invalidates cache
      env.call('apiSaveProduct', adminToken, {
        maSP: 'SP0001',
        tenSP: 'Đầm Lụa Cập Nhật',
        giaBanNiemYet: 390000
      });
      assert.equal(env.globals.CacheService.getScriptCache().get('ERP_PROD_LIST_V1_meta'), null);
    });
  });

  describe('8. ArchiveService & doPost Hub-Spoke', () => {
    function canonicalizeForTest(val) {
      if (val === null || val === undefined) return 'null';
      if (typeof val !== 'object') return JSON.stringify(val);
      if (Array.isArray(val)) {
        return '[' + val.map((v) => (v === undefined ? 'null' : canonicalizeForTest(v))).join(',') + ']';
      }
      const keys = Object.keys(val).sort();
      const parts = [];
      for (const k of keys) {
        if (val[k] === undefined) continue;
        parts.push(JSON.stringify(k) + ':' + canonicalizeForTest(val[k]));
      }
      return '{' + parts.join(',') + '}';
    }

    function signDoPostPayload(payload, secret) {
      const bodyToSign = {};
      for (const k of Object.keys(payload)) {
        if (k === 'signature' || k === 'secret') continue;
        bodyToSign[k] = payload[k];
      }
      const bodyHash = crypto.createHash('sha256').update(canonicalizeForTest(bodyToSign), 'utf8').digest('hex');
      const sigInput = String(payload.timestamp) + ':' + String(payload.action) + ':' + bodyHash;
      return crypto.createHmac('sha256', secret).update(sigInput, 'utf8').digest('hex');
    }

    it('archives only settled 2025 DonBan and TonConLai==0 LoNhap to native Archive_ERP_2025 while keeping ScriptLock held on cold cache and deleting Sheet1', () => {
      const { env, adminToken } = bootstrapShopEnv();
      env.call('apiSaveProduct', adminToken, {
        maSP: 'QUAN01',
        tenSP: 'Quần Tây Ống Suông',
        giaBanNiemYet: 350000
      });

      // 2025 Lot 1 (qty 2, will be sold out -> TonConLai == 0)
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_2025_SETTLED',
        ngayNhap: '2025-05-10T08:00:00Z',
        maSP: 'QUAN01',
        soLuongNhap: 2,
        giaNhapDonVi: 120000
      });
      // 2025 Lot 2 (qty 5, partially sold -> TonConLai == 3 > 0, MUST NOT archive)
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_2025_OPEN',
        ngayNhap: '2025-06-15T08:00:00Z',
        maSP: 'QUAN01',
        soLuongNhap: 5,
        giaNhapDonVi: 130000
      });
      // 2025 Order consuming 3 units (2 from Lot 1 + 1 from Lot 2)
      env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'QUAN01',
        soLuong: 3,
        giaBanThucTe: 350000,
        ngayBan: '2025-07-01T10:00:00Z'
      });
      // 2026 Order (MUST remain active; stored near Jan 1 02:00 ICT boundary as Sheets Date)
      env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'QUAN01',
        soLuong: 1,
        giaBanThucTe: 360000,
        ngayBan: '2026-01-15T10:00:00Z'
      });

      // Ensure Drive folder cache & root property are cold before apiArchiveYear
      const cache = env.globals.CacheService.getScriptCache();
      cache.remove('ERP_DIR__Archive');
      cache.remove('ERP_ROOT_DIR');
      env.globals.PropertiesService.getScriptProperties().deleteProperty('ERP_ROOT_FOLDER_ID');

      const lockHistBefore = env.controls.lockHistory.length;
      const sheetCallsBefore = env.controls.sheetCalls.length;

      const archRes = env.call('apiArchiveYear', adminToken, 2025);
      assert.equal(archRes.ok, true);
      assert.equal(archRes.data.archivedOrders, 1);
      assert.equal(archRes.data.archivedLots, 1);
      assert.ok(archRes.data.archiveSpreadsheetId);
      assert.ok(archRes.data.exportXlsxUrl.includes('export?format=xlsx'));

      // Verify ScriptLock remained held continuously through DonBan/LoNhap writes & flush (no premature releaseLock)
      const archLockEvents = env.controls.lockHistory.slice(lockHistBefore);
      const waitLocks = archLockEvents.filter((e) => e.op === 'waitLock');
      const releaseLocks = archLockEvents.filter((e) => e.op === 'releaseLock');
      const flushes = archLockEvents.filter((e) => e.op === 'flush');
      assert.equal(waitLocks.length, 1, 'Expected exactly one waitLock for apiArchiveYear');
      assert.equal(releaseLocks.length, 1, 'Expected exactly one releaseLock at end of apiArchiveYear');
      assert.equal(archLockEvents[0].op, 'waitLock');
      assert.equal(archLockEvents[archLockEvents.length - 1].op, 'releaseLock');
      assert.equal(releaseLocks[0].flushedBeforeRelease, true);
      assert.ok(flushes.length >= 1 && flushes.every((f) => f.lockHeld === true));

      const archSheetWrites = env.controls.sheetCalls
        .slice(sheetCallsBefore)
        .filter((c) => (c.sheet === 'DonBan' || c.sheet === 'LoNhap') && c.op === 'setValues');
      assert.ok(archSheetWrites.length >= 2);
      for (const w of archSheetWrites) {
        assert.equal(w.lockHeld, true, `Sheet write on ${w.sheet} occurred after ScriptLock was released!`);
      }
      assert.equal(env.globals.LockService.getScriptLock().hasLock(), false);

      // Verify active DonBan only has 2026 order, active LoNhap still has LO_2025_OPEN
      const activeOrders = env.call('apiListSalesOrders', adminToken, {}).data;
      assert.equal(activeOrders.length, 1);
      assert.ok(activeOrders[0].NgayBan.startsWith('2026'));

      const activeLots = env.call('apiListPurchaseLots', adminToken, {}).data;
      assert.equal(activeLots.length, 1);
      assert.equal(activeLots[0].MaLo, 'LO_2025_OPEN');
      assert.equal(activeLots[0].TonConLai, 3);

      // Verify Archive_ERP_2025 spreadsheet contains archived rows and removed empty default Sheet1
      const archSs = env.globals.SpreadsheetApp.openById(archRes.data.archiveSpreadsheetId);
      assert.equal(archSs.getName(), 'Archive_ERP_2025');
      assert.equal(archSs.getSheetByName('Sheet1'), null, 'Default empty Sheet1 must be removed');
      assert.equal(archSs.getSheetByName('DonBan').getLastRow(), 2);
      assert.equal(archSs.getSheetByName('LoNhap').getLastRow(), 2);

      const urlRes = env.call('apiGetArchiveExportUrl', adminToken, 2025);
      assert.equal(urlRes.ok, true);
      assert.equal(urlRes.data.archiveSpreadsheetId, archRes.data.archiveSpreadsheetId);
    });

    it('protects depleted 2025 lots referenced by active 2026 orders, respects ICT Jan 1 Date cells, and deduplicates archive rows on retry', () => {
      const { env, adminToken } = bootstrapShopEnv();
      env.call('apiSaveProduct', adminToken, {
        maSP: 'AO02',
        tenSP: 'Áo Len Cổ Lọ',
        giaBanNiemYet: 400000
      });

      // 2025 lot consumed completely by an active 2026 order (created at 2026-01-01 02:00 ICT -> 2025-12-31T19:00:00Z)
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_2025_ACTIVE_REF',
        ngayNhap: '2025-11-15T08:00:00Z',
        maSP: 'AO02',
        soLuongNhap: 2,
        giaNhapDonVi: 150000
      });
      const ord2026 = env.call('apiCreateSalesOrder', adminToken, {
        maKH: 'KH_LE',
        maSP: 'AO02',
        soLuong: 2,
        giaBanThucTe: 400000,
        ngayBan: '2026-01-01T02:00:00+07:00'
      });
      assert.equal(ord2026.ok, true);

      // Simulate Sheets storing NgayBan as native Date object (which erpReadSheet reads as 2025-12-31T19:00:00.000Z)
      const orderSheet = env.globals.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('DonBan');
      const orderGrid = orderSheet.getRange(1, 1, 2, 15).getValues();
      orderGrid[1][1] = new Date('2025-12-31T19:00:00.000Z');
      orderSheet.getRange(1, 1, 2, 15).setValues(orderGrid);

      // Archiving 2025 must NOT archive the 2026 ICT order OR the depleted LO_2025_ACTIVE_REF lot it references
      const arch2025 = env.call('apiArchiveYear', adminToken, 2025);
      assert.equal(arch2025.ok, true);
      assert.equal(arch2025.data.archivedOrders, 0);
      assert.equal(arch2025.data.archivedLots, 0);
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data.length, 1);

      // Cancelling the 2026 order still finds LO_2025_ACTIVE_REF and restores its TonConLai to 2
      const cancel2026 = env.call('apiCancelSalesOrder', adminToken, ord2026.data.order.MaDon);
      assert.equal(cancel2026.ok, true);
      assert.equal(cancel2026.data.product.TonKho, 2);
      assert.equal(env.call('apiListPurchaseLots', adminToken, {}).data[0].TonConLai, 2);

      // Idempotent deduplication on retry after partial main-sheet failure (2024 data)
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_2024_DEDUP',
        ngayNhap: '2024-03-01T08:00:00Z',
        maSP: 'AO02',
        soLuongNhap: 1,
        giaNhapDonVi: 100000
      });
      env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_2024_DEDUP',
        maKH: 'KH_LE',
        maSP: 'AO02',
        soLuong: 1,
        giaBanThucTe: 300000,
        ngayBan: '2024-04-01T08:00:00Z'
      });

      // Force main-sheet write failure after Archive_ERP_2024 has been appended (2nd DonBan setValues)
      let donBanWrites = 0;
      env.controls.failOnSheetWrite = ({ sheetName, op }) => {
        if (sheetName === 'DonBan' && op === 'setValues') {
          donBanWrites++;
          return donBanWrites === 2;
        }
        return false;
      };
      const partialFail = env.call('apiArchiveYear', adminToken, 2024);
      env.controls.failOnSheetWrite = null;
      assert.equal(partialFail.ok, false);
      assert.equal(partialFail.code, 'WRITE_ROLLBACK');

      // Re-run archive 2024 -> succeeds without duplicating rows in Archive_ERP_2024
      const retryArch = env.call('apiArchiveYear', adminToken, 2024);
      assert.equal(retryArch.ok, true);
      assert.equal(retryArch.data.archivedOrders, 1);
      assert.equal(retryArch.data.archivedLots, 1);

      const arch2024Ss = env.globals.SpreadsheetApp.openById(retryArch.data.archiveSpreadsheetId);
      assert.equal(arch2024Ss.getSheetByName('DonBan').getLastRow(), 2, 'DonBan archive must not contain duplicate DH_2024_DEDUP');
      assert.equal(arch2024Ss.getSheetByName('LoNhap').getLastRow(), 2, 'LoNhap archive must not contain duplicate LO_2024_DEDUP');
    });

    it('deletes empty Sheet1 even when Archive_ERP_[Year] already existed prior to archiving', () => {
      const { env, adminToken } = bootstrapShopEnv();
      env.call('apiSaveProduct', adminToken, {
        maSP: 'QUAN02',
        tenSP: 'Quần Jean',
        giaBanNiemYet: 420000
      });
      env.call('apiCreatePurchaseLot', adminToken, {
        maLo: 'LO_2023_PRE',
        ngayNhap: '2023-03-01T08:00:00Z',
        maSP: 'QUAN02',
        soLuongNhap: 2,
        giaNhapDonVi: 150000
      });
      env.call('apiCreateSalesOrder', adminToken, {
        maDon: 'DH_2023_PRE',
        maKH: 'KH_LE',
        maSP: 'QUAN02',
        soLuong: 2,
        giaBanThucTe: 420000,
        ngayBan: '2023-04-01T08:00:00Z'
      });

      // Pre-create Archive_ERP_2023 inside /ERP_ThoiTrang/_Archive with default empty Sheet1
      const archFolder = env.call('driveGetOrCreateArchiveFolder');
      const preSs = env.globals.SpreadsheetApp.create('Archive_ERP_2023');
      const preFile = env.globals.DriveApp.getFileById(preSs.getId());
      preFile.moveTo(archFolder);
      assert.ok(preSs.getSheetByName('Sheet1'));

      const archRes = env.call('apiArchiveYear', adminToken, 2023);
      assert.equal(archRes.ok, true);
      assert.equal(archRes.data.archiveSpreadsheetId, preSs.getId());
      assert.equal(preSs.getSheetByName('Sheet1'), null, 'Pre-existing empty Sheet1 must be removed');
      assert.equal(preSs.getSheetByName('DonBan').getLastRow(), 2);
      assert.equal(preSs.getSheetByName('LoNhap').getLastRow(), 2);
    });

    it('authenticates doPost Hub-Spoke via secret or hardened HMAC (timestamp freshness + body binding) and rejects stale/tampered requests', () => {
      const { env, adminToken } = bootstrapShopEnv();
      const secret = 'super_secret_key_2026';
      env.globals.PropertiesService.getScriptProperties().setProperty('HUB_SPOKE_SECRET', secret);
      env.call('apiSaveProduct', adminToken, {
        maSP: 'SPOKE01',
        tenSP: 'Áo Khoác',
        giaBanNiemYet: 600000
      });
      env.call('apiCreatePurchaseLot', adminToken, {
        maSP: 'SPOKE01',
        soLuongNhap: 5,
        giaNhapDonVi: 250000
      });

      const badRes = env.call('doPost', {
        postData: { contents: JSON.stringify({ secret: 'wrong', action: 'ping' }) }
      });
      assert.equal(JSON.parse(badRes.getContent()).code, 'UNAUTHORIZED');

      const pingRes = env.call('doPost', {
        postData: { contents: JSON.stringify({ secret, action: 'ping' }) }
      });
      const pingJson = JSON.parse(pingRes.getContent());
      assert.equal(pingJson.ok, true);
      assert.equal(pingJson.data.pong, true);

      const prodRes = env.call('doPost', {
        postData: { contents: JSON.stringify({ secret, action: 'getProducts' }) }
      });
      const prodJson = JSON.parse(prodRes.getContent());
      assert.equal(prodJson.ok, true);
      assert.equal(prodJson.data[0].MaSP, 'SPOKE01');

      // Valid HMAC with fresh timestamp and body binding
      const validPayload = {
        action: 'recordSpokeSale',
        timestamp: env.controls.nowMs,
        order: {
          maKH: 'KH_LE',
          maSP: 'SPOKE01',
          soLuong: 1,
          giaBanThucTe: 600000
        }
      };
      validPayload.signature = signDoPostPayload(validPayload, secret);
      const hmacOk = JSON.parse(env.call('doPost', {
        postData: { contents: JSON.stringify(validPayload) }
      }).getContent());
      assert.equal(hmacOk.ok, true);
      assert.equal(hmacOk.data.order.SoLuong, 1);

      // Tampered body with original signature must be rejected
      const tamperedPayload = {
        action: 'recordSpokeSale',
        timestamp: validPayload.timestamp,
        order: {
          maKH: 'KH_LE',
          maSP: 'SPOKE01',
          soLuong: 4,
          giaBanThucTe: 600000
        },
        signature: validPayload.signature
      };
      const hmacTampered = JSON.parse(env.call('doPost', {
        postData: { contents: JSON.stringify(tamperedPayload) }
      }).getContent());
      assert.equal(hmacTampered.ok, false);
      assert.equal(hmacTampered.code, 'UNAUTHORIZED');

      // Stale timestamp (> 300000 ms old) even with mathematically valid signature must be rejected
      const stalePayload = {
        action: 'summary',
        timestamp: env.controls.nowMs - 301000,
        filter: { year: '2026' }
      };
      stalePayload.signature = signDoPostPayload(stalePayload, secret);
      const hmacStale = JSON.parse(env.call('doPost', {
        postData: { contents: JSON.stringify(stalePayload) }
      }).getContent());
      assert.equal(hmacStale.ok, false);
      assert.equal(hmacStale.code, 'UNAUTHORIZED');

      // Replayed HMAC recordSpokeSale within 300s window must be rejected and NOT double-deduct stock
      const replayPayload = {
        action: 'recordSpokeSale',
        timestamp: env.controls.nowMs,
        order: {
          maDon: 'SPOKE_REPLAY_01',
          maKH: 'KH_LE',
          maSP: 'SPOKE01',
          soLuong: 2,
          giaBanThucTe: 600000
        }
      };
      replayPayload.signature = signDoPostPayload(replayPayload, secret);
      const firstSpoke = JSON.parse(env.call('doPost', {
        postData: { contents: JSON.stringify(replayPayload) }
      }).getContent());
      assert.equal(firstSpoke.ok, true);
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 2);

      // Exact replay (even with uppercase signature) rejected by HMAC replay cache
      const exactReplay = Object.assign({}, replayPayload, {
        signature: replayPayload.signature.toUpperCase()
      });
      const secondSpoke = JSON.parse(env.call('doPost', {
        postData: { contents: JSON.stringify(exactReplay) }
      }).getContent());
      assert.equal(secondSpoke.ok, false);
      assert.equal(secondSpoke.code, 'UNAUTHORIZED');
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 2);

      // New timestamp + fresh signature with same MaDon is STILL blocked by DUPLICATE_KEY
      const reSignedDup = {
        action: 'recordSpokeSale',
        timestamp: env.controls.nowMs + 1000,
        order: replayPayload.order
      };
      reSignedDup.signature = signDoPostPayload(reSignedDup, secret);
      const thirdSpoke = JSON.parse(env.call('doPost', {
        postData: { contents: JSON.stringify(reSignedDup) }
      }).getContent());
      assert.equal(thirdSpoke.ok, false);
      assert.equal(thirdSpoke.code, 'DUPLICATE_KEY');
      assert.equal(env.call('apiListProducts', adminToken, {}).data[0].TonKho, 2);
    });
  });
});
