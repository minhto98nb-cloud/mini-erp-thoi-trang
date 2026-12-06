'use strict';

/**
 * Tier 3: Pairwise Cross-Feature Combinatorial E2E Tests (F1 - F10)
 * 22 unique pairwise tests merging Explorer 1's 12 backend pairs and Explorer 2's 14 full-stack pairs.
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

describe('Tier 3 — Pairwise Cross-Feature Combinations (F1 - F10)', () => {
  test('P01 (F1 x F2): initDatabase + apiManageUsers + apiLogin + doGet end-to-end bootstrap', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const res = env.call('apiManageUsers', adminToken, 'create', {
      email: 'cashier@shop.vn',
      hoTen: 'Thu Ngan',
      vaiTro: 'NhanVien',
      pin: '4321',
    });
    assert.equal(res.ok, true);

    const login = env.call('apiLogin', 'cashier@shop.vn', '4321');
    assert.equal(login.ok, true);
    const web = env.renderWebApp({});
    assert.ok(web.html.length > 200 && web.metaTags.length >= 3);
  });

  test('P02 (F2 x F3): Admin & NhanVien reading >100 KB chunked catalog cache with post-edit invalidation', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    const ss = env.spreadsheet.getActiveSpreadsheet().getSheetByName('SanPham');
    const desc = 'Vay Thoi Trang '.repeat(18);
    const rows = [];
    for (let i = 1; i <= 400; i++) {
      rows.push([`P2-${i}`, `SP ${i} ${desc}`, 'Vay', 'M', 300000, 123456, 5, 1, '', 'DangBan', '2026-12-01']);
    }
    ss.getRange(2, 1, rows.length, 11).setValues(rows);

    const adminList = env.call('apiListProducts', adminToken, '');
    assert.equal(adminList.ok, true);

    const staffList = env.call('apiListProducts', staffToken, '');
    assert.equal(staffList.ok, true);
    assert.deepEqual(deepHasAnyKey(staffList), []);
    assert.equal(JSON.stringify(staffList).includes('123456'), false);

    env.call('apiSaveProduct', adminToken, {
      maSP: 'P2-1',
      tenSP: 'SP 1 Updated',
      danhMuc: 'Vay',
      mauSize: 'M',
      giaBanNiemYet: 399000,
      tonToiThieu: 1,
      isUpdate: true,
    });
    const afterStaff = asArray(env.call('apiListProducts', staffToken, { search: 'SP 1 Updated' }).data, 'products', 'items');
    assert.equal(afterStaff.length >= 1, true);
    assert.equal(Number(pick(afterStaff[0], 'GiaBanNiemYet', 'giaBanNiemYet')), 399000);
  });

  test('P03 (F2 x F6): Admin imports lot with shipping fees -> NhanVien lot list strips all cost fields', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'P3-SKU', tenSP: 'Ao P3', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 320000, tonToiThieu: 2 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P3-SKU', soLuongNhap: 10, giaNhapDonVi: 115000, phiShipThue: 50000 });

    const staffLots = env.call('apiListPurchaseLots', staffToken, {});
    assert.equal(staffLots.ok, true);
    assert.deepEqual(deepHasAnyKey(staffLots), []);
    assert.equal(JSON.stringify(staffLots).includes('120000'), false);
    assert.equal(JSON.stringify(staffLots).includes('115000'), false);

    assert.equal(env.call('apiArchiveYear', staffToken, 2025).code, 'FORBIDDEN');
  });

  test('P04 (F2 x F7): NhanVien creates sales order (COGS/profit stripped) -> Admin views full profit & ChiTietLo', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P4-SKU', tenSP: 'Vay P4', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 450000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P4-SKU', soLuongNhap: 5, giaNhapDonVi: 170000, phiShipThue: 0 }).ok, true);

    const staffOrder = env.call('apiCreateSalesOrder', staffToken, { maKH: 'KH_LE', maSP: 'P4-SKU', soLuong: 2, giaBanThucTe: 450000, giamGiaPhiSan: 0 });
    assert.equal(staffOrder.ok, true);
    assert.deepEqual(deepHasAnyKey(staffOrder), []);
    const staffOrdObj = asArray(staffOrder.data, 'orders', 'items')[0] || staffOrder.data;
    assert.equal(pick(staffOrdObj, 'ChiTietLo', 'chiTietLo'), undefined);

    const adminOrders = env.call('apiListSalesOrders', adminToken, {});
    assert.equal(adminOrders.ok, true);
    const ord = asArray(adminOrders.data, 'orders', 'items')[0];
    assert.equal(Number(pick(ord, 'GiaVonApDung', 'giaVonApDung')), 170000);
    assert.equal(Number(pick(ord, 'LoiNhuan', 'loiNhuan')), 560000);
    const rawChiTiet = pick(ord, 'ChiTietLo', 'chiTietLo');
    assert.equal(typeof rawChiTiet, 'string');
    const parsedChiTiet = JSON.parse(rawChiTiet);
    assert.ok(Array.isArray(parsedChiTiet) && parsedChiTiet.length >= 1, 'Admin must receive valid JSON array ChiTietLo');
  });

  test('P05 (F3 x F4): Variant SKUs + multi-supplier links + XSS rejection + supplier delete isolation', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'VAY02-DO-S', tenSP: 'Vay Co Vuong', danhMuc: 'Vay', mauSize: 'Do - S', giaBanNiemYet: 380000, tonToiThieu: 2 });
    env.call('apiSaveProduct', adminToken, { maSP: 'VAY02-DEN-M', tenSP: 'Vay Co Vuong', danhMuc: 'Vay', mauSize: 'Den - M', giaBanNiemYet: 380000, tonToiThieu: 2 });

    assert.equal(env.call('apiSaveSupplier', adminToken, { maSp: 'VAY02-DO-S', tenShopXuong: 'Xuong 1', linkMua: 'https://1688.com/1', giaThamKhao: 120000 }).ok, true);
    assert.equal(env.call('apiSaveSupplier', adminToken, { maSp: 'VAY02-DO-S', tenShopXuong: 'Xuong 2', linkMua: 'https://taobao.com/2', giaThamKhao: 130000 }).ok, true);
    assert.equal(env.call('apiSaveSupplier', adminToken, { maSp: 'VAY02-DO-S', tenShopXuong: 'XSS', linkMua: 'javascript:alert(1)', giaThamKhao: 100000 }).code, 'VALIDATION_ERROR');

    const supId = sheetRowsAsObjects(env, 'NguonNhap')[0].ID_Nguon;
    assert.equal(env.call('apiDeleteSupplier', adminToken, supId).ok, true);
    assert.equal(sheetRowsAsObjects(env, 'SanPham').length, 2);
    assert.equal(sheetRowsAsObjects(env, 'NguonNhap').length, 1);
  });

  test('P06 (F3 x F5): Variant product + Drive gallery upload + primary image delete sync + cache invalidation', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'P6-VAR', tenSP: 'Ao Gallery', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 280000, tonToiThieu: 1 });
    env.call('apiListProducts', adminToken, ''); // warm cache

    const img = createSampleBase64Image('image/jpeg', 128);
    env.call('apiUploadProductImage', adminToken, { maSp: 'P6-VAR', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true });
    env.call('apiUploadProductImage', adminToken, { maSp: 'P6-VAR', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'BangSize', thuTu: 2, setAsPrimary: false });

    const cachedAfterUp = asArray(env.call('apiListProducts', adminToken, '').data, 'products', 'items')[0];
    const imgs = sheetRowsAsObjects(env, 'HinhAnh');
    assert.equal(pick(cachedAfterUp, 'AnhDaiDien_ID', 'anhDaiDienId'), imgs[0].FileID);

    env.call('apiDeleteProductImage', adminToken, imgs[0].ID_Anh);
    const afterDel = asArray(env.call('apiListProducts', adminToken, '').data, 'products', 'items')[0];
    assert.equal(pick(afterDel, 'AnhDaiDien_ID', 'anhDaiDienId'), imgs[1].FileID);
  });

  test('P07 (F5 x F2): Authenticated NhanVien uploads & fetches private Drive image batch vs UNAUTHORIZED caller', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'P7-IMG', tenSP: 'Ao P7', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 220000, tonToiThieu: 1 });
    const img = createSampleBase64Image('image/webp', 120);

    const up = env.call('apiUploadProductImage', staffToken, { maSp: 'P7-IMG', base64Data: img.dataUri, mimeType: 'image/webp', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true });
    assert.equal(up.ok, true);
    const fid = sheetRowsAsObjects(env, 'HinhAnh')[0].FileID;

    assert.equal(env.call('apiGetImagesBatch', 'invalid_token', [fid]).code, 'UNAUTHORIZED');
    const staffBatch = env.call('apiGetImagesBatch', staffToken, [fid]);
    assert.equal(staffBatch.ok, true);
    assert.ok(String(staffBatch.data[fid]).startsWith('data:image/webp;base64,'));
  });

  test('P08 (F6 x F7): Multi-lot import + partial FIFO depletion + cancel + re-import keeps GiaVonBinhQuan exact', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P8-FIFO', tenSP: 'Ao FIFO', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 350000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P8-FIFO', ngayNhap: '2026-10-01', soLuongNhap: 4, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P8-FIFO', ngayNhap: '2026-10-05', soLuongNhap: 6, giaNhapDonVi: 200000, phiShipThue: 0 }).ok, true);

    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P8-FIFO', soLuong: 6, giaBanThucTe: 350000, giamGiaPhiSan: 0 }).ok, true);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 4);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].GiaVonBinhQuan), 200000);

    const maDon = sheetRowsAsObjects(env, 'DonBan')[0].MaDon;
    assert.equal(env.call('apiCancelSalesOrder', adminToken, maDon).ok, true);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 10);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].GiaVonBinhQuan), 160000);

    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P8-FIFO', ngayNhap: '2026-10-10', soLuongNhap: 10, giaNhapDonVi: 120000, phiShipThue: 0 }).ok, true);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 20);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].GiaVonBinhQuan), 140000);
  });

  test('P09 (F7 x F8): +84 VIP customer normalization + multi-item order + cancellation order summary', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveCustomer', adminToken, { tenKH: 'VIP Khanh', soDienThoai: '+84 912 345 678', nhomKH: 'VIP' }).ok, true);
    const cust = sheetRowsAsObjects(env, 'KhachHang')[0];
    assert.strictEqual(cust.SoDienThoai, '0912345678');

    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P9-A', tenSP: 'Vay A', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 400000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P9-B', tenSP: 'Ao B', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P9-A', soLuongNhap: 5, giaNhapDonVi: 150000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P9-B', soLuongNhap: 5, giaNhapDonVi: 90000, phiShipThue: 0 }).ok, true);

    const multiOrd = env.call('apiCreateSalesOrder', adminToken, {
      maKH: cust.MaKH,
      tenKH: cust.TenKH,
      items: [
        { maSP: 'P9-A', soLuong: 1, giaBanThucTe: 400000, giamGiaPhiSan: 0 },
        { maSP: 'P9-B', soLuong: 2, giaBanThucTe: 250000, giamGiaPhiSan: 0 },
      ],
    });
    assert.equal(multiOrd.ok, true);
    const dbOrders = sheetRowsAsObjects(env, 'DonBan');
    assert.equal(dbOrders.length, 2);

    const maDonB = dbOrders.find((o) => o.MaSP === 'P9-B').MaDon;
    assert.equal(env.call('apiCancelSalesOrder', adminToken, maDonB).ok, true);

    const activeOrders = sheetRowsAsObjects(env, 'DonBan').filter((o) => o.MaKH === cust.MaKH && o.TrangThaiDon !== 'DaHuy');
    assert.equal(activeOrders.length, 1);

    const custList = asArray(env.call('apiListCustomers', adminToken, { search: '0912345678' }).data, 'customers', 'items');
    assert.equal(custList.length, 1);
    assert.equal(Number(pick(custList[0], 'soDon')), 1);
    assert.equal(Number(pick(custList[0], 'tongChiTieu')), 400000);
  });

  test('P10 (F7 x F9): Cancelled 2025 order restores lot TonConLai > 0 -> 2025 archive archives order but retains restored lot', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P10-SKU', tenSP: 'Ao P10', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P10-SKU', ngayNhap: '2025-08-01', soLuongNhap: 3, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P10-SKU', ngayBan: '2025-08-10', soLuong: 3, giaBanThucTe: 300000, giamGiaPhiSan: 0 }).ok, true);
    const maDon = sheetRowsAsObjects(env, 'DonBan')[0].MaDon;
    assert.equal(env.call('apiCancelSalesOrder', adminToken, maDon).ok, true);

    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    assert.equal(sheetRowsAsObjects(env, 'DonBan').length, 0, 'Cancelled 2025 order must be archived');
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 1, 'Restored lot with TonConLai=3 must stay active');
  });

  test('P11 (F6 x F9): Active prior-year lot retained after archive remains consumable via FIFO in current year', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P11-SKU', tenSP: 'Ao P11', danhMuc: 'Ao', mauSize: 'L', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P11-SKU', ngayNhap: '2025-01-10', soLuongNhap: 2, giaNhapDonVi: 90000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P11-SKU', ngayBan: '2025-02-01', soLuong: 2, giaBanThucTe: 300000, giamGiaPhiSan: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P11-SKU', ngayNhap: '2025-11-20', soLuongNhap: 4, giaNhapDonVi: 110000, phiShipThue: 0 }).ok, true);

    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    const sale2026 = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P11-SKU', ngayBan: '2026-01-15', soLuong: 2, giaBanThucTe: 300000, giamGiaPhiSan: 0 });
    assert.equal(sale2026.ok, true);
    assert.equal(Number(sheetRowsAsObjects(env, 'LoNhap')[0].TonConLai), 2);
    assert.equal(Number(sheetRowsAsObjects(env, 'DonBan')[0].GiaVonApDung), 110000);
  });

  test('P12 (F1 x F7): Authenticated Hub-Spoke doPost summary reflects sales order vs unauthorized rejection', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.setScriptProperties({ HUB_SPOKE_SECRET: 'spoke-key', API_SECRET: 'spoke-key' });
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P12-SKU', tenSP: 'Ao P12', danhMuc: 'Ao', mauSize: 'S', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P12-SKU', soLuongNhap: 5, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P12-SKU', soLuong: 2, giaBanThucTe: 250000, giamGiaPhiSan: 0 }).ok, true);

    const badPost = JSON.parse(env.call('doPost', { postData: { contents: JSON.stringify({ secret: 'bad', action: 'summary' }) }, parameter: {} }).getContent());
    assert.equal(badPost.ok, false);

    const okPost = JSON.parse(env.call('doPost', { postData: { contents: JSON.stringify({ secret: 'spoke-key', action: 'summary' }) }, parameter: {} }).getContent());
    assert.equal(okPost.ok, true);
  });

  test('P13 (F2 x F10): RBAC x SPA UI hides COGS/margin/Admin controls for NhanVien across views', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P13-SKU', tenSP: 'Dam P13', danhMuc: 'Vay', mauSize: 'M', giaBanNiemYet: 500000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P13-SKU', soLuongNhap: 5, giaNhapDonVi: 187654, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P13-SKU', soLuong: 1, giaBanThucTe: 500000, giamGiaPhiSan: 0 }).ok, true);

    const browser = createBrowserSession(env, { profile: 'ios-safari' });
    await browser.loginViaUI('staff@shop.vn', '5678');

    for (const pat of [/tổng quan|dashboard/i, /sản phẩm|product/i, /nhập lô|lot/i, /bán hàng|sale/i]) {
      const btn = browser.findTabButton(pat);
      assert.ok(btn, `Tab button matching ${pat} must exist`);
      btn.click();
      await browser.flushAsync();
      const leak = browser.assertNoCostOrProfitLeak(browser.document.body, ['187654', '312346']);
      assert.equal(leak.ok, true, `Sensitive leak on ${pat}: ${leak.leaked.join(', ')}`);
    }

    const adminEls = browser.document.querySelectorAll('[data-admin-only], .admin-only, #btn-archive-year, [data-action="open-users-modal"]');
    assert.equal(adminEls.every((el) => !browser.isVisible(el)), true);
    assert.equal(browser.document.querySelector('#btn-archive-year'), null);
    assert.equal(browser.document.querySelector('[data-action="open-users-modal"]'), null);
  });

  test('P14 (F5 x F10): Drive images x <canvas> iOS Safari JPEG fallback + Android WebP + delete primary sync', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P14-SKU', tenSP: 'Ao P14', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 300000, tonToiThieu: 1 }).ok, true);

    const ios = createBrowserSession(env, { profile: 'ios-safari' });
    await ios.loginViaUI('admin@shop.vn', '1234');
    ios.findTabButton(/sản phẩm|product/i).click();
    await ios.flushAsync();

    await ios.uploadImageViaUI({ name: 'ios.jpg', type: 'image/jpeg', width: 2000, height: 2000, size: 2_000_000 }, 'P14-SKU');

    const lastC = ios.canvasHistory[ios.canvasHistory.length - 1];
    assert.ok(lastC && lastC.toDataUrlCalls.some((c) => c.mime === 'image/jpeg' && Math.abs(c.quality - 0.82) < 0.01));
    assert.equal(sheetRowsAsObjects(env, 'HinhAnh').length, 1);

    const android = createBrowserSession(env, { profile: 'android-budget' });
    await android.loginViaUI('admin@shop.vn', '1234');
    android.findTabButton(/sản phẩm|product/i).click();
    await android.flushAsync();

    await android.uploadImageViaUI({ name: 'android.jpg', type: 'image/jpeg', width: 1600, height: 1200, size: 1_800_000 }, 'P14-SKU');

    const andC = android.canvasHistory[android.canvasHistory.length - 1];
    assert.ok(andC && andC.toDataUrlCalls.some((c) => c.mime === 'image/webp' && Math.abs(c.quality - 0.82) < 0.01));

    const imgs = sheetRowsAsObjects(env, 'HinhAnh');
    assert.equal(imgs.length, 2);
    assert.ok(env.inspectDrive().files.some((f) => f.mimeType === 'image/webp' && !f.trashed), 'Android WebP upload must persist to Drive');

    const primaryId = sheetRowsAsObjects(env, 'SanPham')[0].AnhDaiDien_ID;
    const primaryImg = imgs.find((r) => r.FileID === primaryId);
    const fallbackImg = imgs.find((r) => r.FileID !== primaryId);
    assert.ok(primaryImg && fallbackImg, 'Primary and fallback images must exist');

    const delBtn = android.document.querySelector(`[data-action="delete-image"][data-idanh="${primaryImg.ID_Anh}"]`);
    assert.ok(delBtn, 'Delete button for primary image must render in gallery modal');
    delBtn.click();
    await android.flushAsync();

    assert.equal(env.drive.getFileById(primaryImg.FileID).isTrashed(), true, 'Deleted primary Drive file must be trashed');
    assert.equal(sheetRowsAsObjects(env, 'SanPham')[0].AnhDaiDien_ID, fallbackImg.FileID, 'AnhDaiDien_ID must sync to remaining image');
    assert.equal(sheetRowsAsObjects(env, 'HinhAnh').length, 1);
  });

  test('P15 (F4 x F10): Suppliers x XSS / safe links inside SPA UI', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P15-SKU', tenSP: 'Vay P15', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 320000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiSaveSupplier', adminToken, { maSp: 'P15-SKU', tenShopXuong: 'Xuong An Toan <img src=x onerror="window.__xss=1">', linkMua: 'https://1688.com/safe', giaThamKhao: 110000 }).ok, true);
    const bad = env.call('apiSaveSupplier', adminToken, { maSp: 'P15-SKU', tenShopXuong: 'XSS', linkMua: 'javascript:alert(1)', giaThamKhao: 100000 });
    assert.equal(bad.code, 'VALIDATION_ERROR');

    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    browser.findTabButton(/nhập lô|nguồn|lot|supplier/i).click();
    await browser.flushAsync();

    const supSubtab = browser.document.querySelector('[data-subtab="suppliers"]');
    assert.ok(supSubtab, 'Suppliers subtab button must exist');
    supSubtab.click();
    await browser.flushAsync();

    const supPanel = browser.document.querySelector('#lots-suppliers-panel');
    assert.ok(supPanel && browser.isVisible(supPanel), 'Suppliers panel must be visible');
    const safeLink = supPanel.querySelector('a[href="https://1688.com/safe"]');
    assert.ok(safeLink, 'Safe https://1688.com/safe link must render in Suppliers UI');
    assert.equal(browser.assertXssSafe(browser.document.body).ok, true);
  });

  test('P16 (F7 x F10): Sales FIFO x Live Margin Estimator consistency before and after submit', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P16-SKU', tenSP: 'Ao P16', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P16-SKU', ngayNhap: '2026-11-01', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P16-SKU', ngayNhap: '2026-11-05', soLuongNhap: 5, giaNhapDonVi: 150000, phiShipThue: 0 }).ok, true);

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
    const discIn = salesRoot.querySelector('input[name*="giamGia" i], input[id*="giamGia" i], input[id*="discount" i]');
    assert.ok(skuSel, 'Sales SKU select must exist');
    assert.ok(qtyIn, 'Sales qty input must exist');
    assert.ok(priceIn, 'Sales price input must exist');
    assert.ok(discIn, 'Sales discount input must exist');

    skuSel.value = 'P16-SKU';
    skuSel.dispatchEvent({ type: 'change', bubbles: true });
    qtyIn.value = '4';
    qtyIn.dispatchEvent({ type: 'input', bubbles: true });
    priceIn.value = '250000';
    priceIn.dispatchEvent({ type: 'input', bubbles: true });
    discIn.value = '20000';
    discIn.dispatchEvent({ type: 'input', bubbles: true });
    await browser.flushAsync();

    // Net revenue = (250000 - 20000) * 4 = 920000
    assert.match(browser.getVisibleText(salesRoot), /920[.,]?000/);

    const salesForm = browser.document.querySelector('#sales-order-form');
    assert.ok(salesForm, 'Sales order form must exist');
    salesForm.dispatchEvent({ type: 'submit', bubbles: true });
    await browser.flushAsync();

    const dbOrders = sheetRowsAsObjects(env, 'DonBan');
    assert.equal(dbOrders.length, 1, 'Submitting #sales-order-form must persist DonBan row');
    assert.equal(Number(dbOrders[0].GiaVonApDung), 125000);
    assert.equal(Number(dbOrders[0].LoiNhuan), 420000);
  });

  test('P17 (F8 x F10): Customers +84 normalization & XSS escaping rendered in Customers & Sales tabs', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveCustomer', adminToken, {
      tenKH: 'Chi Lan VIP',
      soDienThoai: '+84 908 111 222',
      nhomKH: 'VIP',
      ghiChu: '<script>window.__xss=99</script>',
    });

    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('admin@shop.vn', '1234');
    browser.findTabButton(/khách hàng|customer/i).click();
    await browser.flushAsync();

    assert.match(browser.document.body.textContent, /0908111222/);
    assert.equal(browser.assertXssSafe(browser.document.body).ok, true);
  });

  test('P18 (F1 x F10): Fresh initDatabase + doGet SPA boots cleanly to Login UI', async () => {
    const { env } = bootstrapShopEnv();
    const browser = createBrowserSession(env, { profile: 'android-budget' });
    await browser.flushAsync();
    const emailInput = browser.document.querySelector('input[type="email"], input[name*="email" i]');
    assert.ok(emailInput && browser.isVisible(emailInput));
    assert.deepEqual(browser.uncaughtErrors, []);
  });

  test('P19 (F3 x F10): Low-stock variant SKU surfaces in Dashboard alert widget inside SPA', async () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'ALERT-VAR-S', tenSP: 'Vay Canh Bao', danhMuc: 'Vay', mauSize: 'Do - S', giaBanNiemYet: 300000, tonToiThieu: 5 });
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'ALERT-VAR-S', soLuongNhap: 2, giaNhapDonVi: 100000, phiShipThue: 0 });

    const browser = createBrowserSession(env, { profile: 'desktop' });
    await browser.loginViaUI('staff@shop.vn', '5678');
    assert.match(browser.document.body.textContent, /ALERT-VAR-S|Vay Canh Bao/);
  });

  test('P20 (F3 x F6): >100 KB chunked catalog cache invalidated after Purchase Lot import', () => {
    const { env, adminToken } = bootstrapShopEnv();
    const ss = env.spreadsheet.getActiveSpreadsheet().getSheetByName('SanPham');
    const pad = 'Mo ta chi tiet san pham '.repeat(14);
    const rows = [];
    for (let i = 1; i <= 380; i++) {
      rows.push([`P20-${i}`, `SP ${i} ${pad}`, 'Ao', 'M', 250000, 0, 0, 1, '', 'DangBan', '2026-12-01']);
    }
    ss.getRange(2, 1, rows.length, 11).setValues(rows);

    env.call('apiListProducts', adminToken, ''); // warm chunked cache
    env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P20-1', soLuongNhap: 12, giaNhapDonVi: 95000, phiShipThue: 0 });

    const after = asArray(env.call('apiListProducts', adminToken, { search: 'P20-1' }).data, 'products', 'items');
    const target = after.find((p) => pick(p, 'MaSP', 'maSP') === 'P20-1');
    assert.equal(Number(pick(target, 'TonKho', 'tonKho')), 12);
    assert.equal(Number(pick(target, 'GiaVonBinhQuan', 'giaVonBinhQuan')), 95000);
  });

  test('P21 (F4 x F6): Purchase lot referencing valid ID_Nguon succeeds while unknown ID_Nguon fails cleanly', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.call('apiSaveProduct', adminToken, { maSP: 'P21-SKU', tenSP: 'Ao P21', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 });
    env.call('apiSaveSupplier', adminToken, { maSp: 'P21-SKU', tenShopXuong: 'Xuong Chuan', linkMua: 'https://1688.com/ok', giaThamKhao: 90000 });
    const idNguon = sheetRowsAsObjects(env, 'NguonNhap')[0].ID_Nguon;

    const okLot = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P21-SKU', idNguon, soLuongNhap: 5, giaNhapDonVi: 90000, phiShipThue: 0 });
    assert.equal(okLot.ok, true);

    const badLot = env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P21-SKU', idNguon: 'NGUON-FAKE-999', soLuongNhap: 5, giaNhapDonVi: 90000, phiShipThue: 0 });
    assert.equal(badLot.ok, false);
    assert.ok(['NOT_FOUND', 'VALIDATION_ERROR'].includes(badLot.code));
  });

  test('P22 (F1 x F9): Hub-Spoke doPost summary query after yearly archiving succeeds without leaking PinHash', () => {
    const { env, adminToken } = bootstrapShopEnv();
    env.setScriptProperties({ HUB_SPOKE_SECRET: 'archive-sync-key', API_SECRET: 'archive-sync-key' });
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'P22-SKU', tenSP: 'Ao P22', danhMuc: 'Ao', mauSize: 'M', giaBanNiemYet: 250000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'P22-SKU', ngayNhap: '2025-05-01', soLuongNhap: 2, giaNhapDonVi: 90000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'P22-SKU', ngayBan: '2025-05-05', soLuong: 2, giaBanThucTe: 250000, giamGiaPhiSan: 0 }).ok, true);
    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);

    const out = env.call('doPost', {
      postData: { contents: JSON.stringify({ secret: 'archive-sync-key', action: 'summary' }), type: 'application/json' },
      parameter: {},
    });
    const text = out.getContent();
    const parsed = JSON.parse(text);
    assert.equal(parsed.ok, true);
    assert.deepEqual(deepHasAnyKey(parsed, ['PinHash', 'pinHash']), []);
  });
});
