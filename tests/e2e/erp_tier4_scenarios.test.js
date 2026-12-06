'use strict';

/**
 * Tier 4: Real-World Fashion Retail End-to-End Scenarios (6 Scenarios)
 * Exercises full cross-feature workflows across Backend GAS VM & Frontend Mobile/Desktop Browser VM.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const {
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

describe('Tier 4 — Real-World Fashion Retail Workloads', () => {
  test('Scenario 1: Full Shop Day Lifecycle (Setup -> Staff Login -> Variants/Suppliers -> Multi-Lot -> Sales -> Cancel -> Low-Stock -> Archive)', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();

    // 1. Admin creates 2 color/size variants and suppliers
    assert.equal(env.call('apiSaveProduct', adminToken, {
      maSP: 'VAY01-DO-S',
      tenSP: 'Vay Lua Co Vuong',
      danhMuc: 'Vay',
      mauSize: 'Do - S',
      giaBanNiemYet: 420000,
      tonToiThieu: 3,
    }).ok, true);
    assert.equal(env.call('apiSaveProduct', adminToken, {
      maSP: 'VAY01-DEN-M',
      tenSP: 'Vay Lua Co Vuong',
      danhMuc: 'Vay',
      mauSize: 'Den - M',
      giaBanNiemYet: 420000,
      tonToiThieu: 3,
    }).ok, true);

    assert.equal(env.call('apiSaveSupplier', adminToken, {
      maSp: 'VAY01-DO-S',
      tenShopXuong: 'Xuong May Ha Noi',
      linkMua: 'https://1688.com/offer/vay01',
      giaThamKhao: 150000,
    }).ok, true);
    const idNguon = sheetRowsAsObjects(env, 'NguonNhap')[0].ID_Nguon;

    // 2. Admin imports 2025 settled lot + 2026 active lot
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'VAY01-DO-S',
      idNguon,
      ngayNhap: '2025-11-01',
      soLuongNhap: 4,
      giaNhapDonVi: 150000,
      phiShipThue: 40000, // GiaVonThucTe = 160000
    }).ok, true);

    assert.equal(env.call('apiCreateSalesOrder', adminToken, {
      maKH: 'KH_LE',
      tenKH: 'Khach Cu 2025',
      maSP: 'VAY01-DO-S',
      ngayBan: '2025-11-15',
      soLuong: 4,
      giaBanThucTe: 420000,
      giamGiaPhiSan: 20000,
    }).ok, true);

    assert.equal(env.call('apiCreatePurchaseLot', adminToken, {
      maSp: 'VAY01-DO-S',
      idNguon,
      ngayNhap: '2026-11-20',
      soLuongNhap: 5,
      giaNhapDonVi: 170000,
      phiShipThue: 50000, // GiaVonThucTe = 180000
    }).ok, true);

    // 3. Staff logs in, creates VIP customer with +84 phone, places order & cancels mistaken order
    assert.equal(env.call('apiSaveCustomer', staffToken, {
      tenKH: 'Chi Linh VIP',
      soDienThoai: '+84 912.345.678',
      nhomKH: 'VIP',
    }).ok, true);
    const maKH = sheetRowsAsObjects(env, 'KhachHang')[0].MaKH;
    assert.strictEqual(sheetRowsAsObjects(env, 'KhachHang')[0].SoDienThoai, '0912345678');

    const badOrder = env.call('apiCreateSalesOrder', staffToken, {
      maKH,
      maSP: 'VAY01-DO-S',
      ngayBan: '2026-12-01',
      soLuong: 4,
      giaBanThucTe: 400000,
      giamGiaPhiSan: 0,
    });
    assert.equal(badOrder.ok, true);
    assert.deepEqual(deepHasAnyKey(badOrder), []);

    const maDonBad = sheetRowsAsObjects(env, 'DonBan').find((o) => String(o.NgayBan).startsWith('2026')).MaDon;
    assert.equal(env.call('apiCancelSalesOrder', staffToken, maDonBad).ok, true);

    // Re-order 3 units -> leaves TonKho = 2 (<= TonToiThieu = 3 -> triggers low-stock alert)
    assert.equal(env.call('apiCreateSalesOrder', staffToken, {
      maKH,
      maSP: 'VAY01-DO-S',
      ngayBan: '2026-12-02',
      soLuong: 3,
      giaBanThucTe: 400000,
      giamGiaPhiSan: 10000,
    }).ok, true);

    const dash = env.call('apiGetDashboard', staffToken, {});
    assert.equal(dash.ok, true);
    assert.deepEqual(deepHasAnyKey(dash), []);
    const lowCodes = (dash.data.lowStockProducts || []).map((p) => pick(p, 'MaSP', 'maSP'));
    assert.equal(lowCodes.includes('VAY01-DO-S'), true);

    // 4. Admin archives 2025 settled records cleanly
    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 1);
    assert.equal(Number(sheetRowsAsObjects(env, 'LoNhap')[0].TonConLai), 2);
  });

  test('Scenario 2: Multi-Variant Fashion Launch with Drive Gallery, Primary Fallback Sync & Lazy Batch Fetching', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();

    env.call('apiSaveProduct', adminToken, { maSP: 'DAM-TET-DO', tenSP: 'Dam Tet Do', danhMuc: 'Vay', mauSize: 'Do - M', giaBanNiemYet: 680000, tonToiThieu: 2 });
    env.call('apiSaveProduct', adminToken, { maSP: 'DAM-TET-VANG', tenSP: 'Dam Tet Vang', danhMuc: 'Vay', mauSize: 'Vang - M', giaBanNiemYet: 680000, tonToiThieu: 2 });

    const img = createSampleBase64Image('image/jpeg', 256);
    env.call('apiUploadProductImage', adminToken, { maSp: 'DAM-TET-DO', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'AnhMau', thuTu: 1, setAsPrimary: true });
    env.call('apiUploadProductImage', adminToken, { maSp: 'DAM-TET-DO', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'ChiTietVai', thuTu: 2, setAsPrimary: false });
    env.call('apiUploadProductImage', adminToken, { maSp: 'DAM-TET-DO', base64Data: img.dataUri, mimeType: 'image/jpeg', loaiAnh: 'BangSize', thuTu: 3, setAsPrimary: false });

    const imgsBefore = sheetRowsAsObjects(env, 'HinhAnh');
    assert.equal(imgsBefore.length, 3);
    assert.equal(sheetRowsAsObjects(env, 'SanPham').find((p) => p.MaSP === 'DAM-TET-DO').AnhDaiDien_ID, imgsBefore[0].FileID);

    // Delete primary image -> Drive file trashed + AnhDaiDien_ID reassigned to img 2
    assert.equal(env.call('apiDeleteProductImage', adminToken, imgsBefore[0].ID_Anh).ok, true);
    assert.equal(env.drive.getFileById(imgsBefore[0].FileID).isTrashed(), true);
    assert.equal(sheetRowsAsObjects(env, 'SanPham').find((p) => p.MaSP === 'DAM-TET-DO').AnhDaiDien_ID, imgsBefore[1].FileID);

    // Staff fetches remaining 2 gallery images lazily in batch
    const meta = asArray(env.call('apiGetProductImages', staffToken, 'DAM-TET-DO').data, 'images', 'items');
    assert.equal(meta.length, 2);
    const fids = meta.map((m) => pick(m, 'FileID', 'fileId'));
    const batch = env.call('apiGetImagesBatch', staffToken, fids);
    assert.equal(batch.ok, true);
    for (const fid of fids) {
      assert.ok(String(batch.data[fid]).startsWith('data:image/jpeg;base64,'));
      assert.equal(env.drive.getFileById(fid).getSharingAccess(), 'PRIVATE');
    }
  });

  test('Scenario 3: Multi-Lot FIFO Cost Fluctuation, Promotional Voucher/Loss Handling & Order Reversal', () => {
    const { env, adminToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'COAT-01', tenSP: 'Ao Mang To', danhMuc: 'Ao', mauSize: 'L', giaBanNiemYet: 450000, tonToiThieu: 2 }).ok, true);

    // Lot A: 4 units @ 100k + 40k ship = 110k/unit
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'COAT-01', ngayNhap: '2026-10-01', soLuongNhap: 4, giaNhapDonVi: 100000, phiShipThue: 40000 }).ok, true);
    // Lot B: 6 units @ 160k + 0 ship = 160k/unit
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'COAT-01', ngayNhap: '2026-10-15', soLuongNhap: 6, giaNhapDonVi: 160000, phiShipThue: 0 }).ok, true);

    const kolCust = env.call('apiSaveCustomer', adminToken, { tenKH: 'KOL Voucher', soDienThoai: '0903334455', nhomKH: 'VIP' });
    assert.equal(kolCust.ok, true);
    const kolMaKH = pick(kolCust.data, 'MaKH', 'maKH', 'maKh') || sheetRowsAsObjects(env, 'KhachHang')[0].MaKH;

    // Split FIFO sale: 6 units (4 from A @ 110k + 2 from B @ 160k -> GiaVonApDung = (440k + 320k)/6 = 126666.67)
    const splitSale = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'COAT-01', soLuong: 6, giaBanThucTe: 400000, giamGiaPhiSan: 0 });
    assert.equal(splitSale.ok, true);
    const ord1 = sheetRowsAsObjects(env, 'DonBan')[0];
    assert.ok(Math.abs(Number(ord1.GiaVonApDung) - 126667) <= 1);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 4);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].GiaVonBinhQuan), 160000);

    // 100% Voucher sale on remaining stock
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: kolMaKH, maSP: 'COAT-01', soLuong: 1, giaBanThucTe: 400000, giamGiaPhiSan: 400000 }).ok, true);
    const ord2 = sheetRowsAsObjects(env, 'DonBan')[1];
    assert.equal(Number(ord2.LoiNhuan), -160000);
    assert.equal(Number(ord2['BienLoiNhuan_%']), 0);

    // Discount exceeding selling price (clearance loss)
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'COAT-01', soLuong: 1, giaBanThucTe: 100000, giamGiaPhiSan: 150000 }).ok, true);
    const ord3 = sheetRowsAsObjects(env, 'DonBan')[2];
    assert.equal(Number(ord3.LoiNhuan), -210000);
    assert.ok(Number(ord3['BienLoiNhuan_%']) <= 0);

    // Cancel split order 1 -> Lot A restored to 4, Lot B restored to 4 (6 - 2 sold in ord2/ord3)
    assert.equal(env.call('apiCancelSalesOrder', adminToken, ord1.MaDon).ok, true);
    const lotsAfter = sheetRowsAsObjects(env, 'LoNhap');
    assert.equal(Number(lotsAfter[0].TonConLai), 4);
    assert.equal(Number(lotsAfter[1].TonConLai), 4);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 8);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].GiaVonBinhQuan), 135000);
  });

  test('Scenario 4: Strict Staff Isolation & Concurrent Last-Unit Checkout Protection via ScriptLock', () => {
    const { env, adminToken, staffToken } = bootstrapShopEnv();
    assert.equal(env.call('apiSaveProduct', adminToken, { maSP: 'LAST-1', tenSP: 'Vay Gioi Han', danhMuc: 'Vay', mauSize: 'S', giaBanNiemYet: 890000, tonToiThieu: 1 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'LAST-1', soLuongNhap: 1, giaNhapDonVi: 345678, phiShipThue: 0 }).ok, true);

    // Staff blocked from Admin actions & sees zero COGS across all reads
    assert.equal(env.call('apiManageUsers', staffToken, 'create', { email: 'x@shop.vn', hoTen: 'X', vaiTro: 'Admin', pin: '1234' }).code, 'FORBIDDEN');
    assert.equal(env.call('apiArchiveYear', staffToken, 2025).code, 'FORBIDDEN');
    for (const res of [
      env.call('apiGetBootstrapData', staffToken),
      env.call('apiGetDashboard', staffToken, {}),
      env.call('apiListProducts', staffToken, ''),
      env.call('apiListPurchaseLots', staffToken, {}),
    ]) {
      assert.deepEqual(deepHasAnyKey(res), []);
      assert.equal(JSON.stringify(res).includes('345678'), false);
    }

    // Lock contention rejected cleanly
    env.locks.scriptLocked = true;
    const lockedRes = env.call('apiCreateSalesOrder', staffToken, { maKH: 'KH_LE', maSP: 'LAST-1', soLuong: 1, giaBanThucTe: 890000, giamGiaPhiSan: 0 });
    env.locks.scriptLocked = false;
    assert.equal(lockedRes.code, 'LOCK_TIMEOUT');

    // First checkout buys last unit; second checkout sees flushed TonKho=0 -> INSUFFICIENT_STOCK
    const flushBefore = env.stats.flushCount;
    const first = env.call('apiCreateSalesOrder', staffToken, { maKH: 'KH_LE', maSP: 'LAST-1', soLuong: 1, giaBanThucTe: 890000, giamGiaPhiSan: 0 });
    assert.equal(first.ok, true);
    assert.ok(env.stats.flushCount > flushBefore);

    const second = env.call('apiCreateSalesOrder', staffToken, { maKH: 'KH_LE', maSP: 'LAST-1', soLuong: 1, giaBanThucTe: 890000, giamGiaPhiSan: 0 });
    assert.equal(second.ok, false);
    assert.equal(second.code, 'INSUFFICIENT_STOCK');
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 0);
  });

  test('Scenario 5: Mobile Field Operations (iOS Safari + Budget Android + Canvas Fallback + Keyboard UX + Hub-Spoke doPost)', async () => {
    const { env } = bootstrapShopEnv();
    env.setScriptProperties({ HUB_SPOKE_SECRET: 'mobile-hub-secret', API_SECRET: 'mobile-hub-secret' });

    // 1. Verify doGet meta tags & responsive mobile CSS rules
    const web = env.renderWebApp({});
    const metaMap = Object.fromEntries(web.metaTags.map((m) => [m.name, m.content]));
    assert.ok(
      metaMap.viewport &&
      /width=device-width/i.test(metaMap.viewport) &&
      /initial-scale=1/i.test(metaMap.viewport) &&
      /viewport-fit=cover/i.test(metaMap.viewport),
      'viewport meta must include width=device-width, initial-scale=1, and viewport-fit=cover'
    );
    assert.equal(metaMap['apple-mobile-web-app-capable'], 'yes');
    assert.equal(metaMap['mobile-web-app-capable'], 'yes');

    const ast = parseCssRules(web.extracted.stylesText);
    assert.ok(ast.findRules({ mediaRegex: /max-width:\s*768px/i }).length > 0);
    assert.match(web.extracted.stylesText, /env\(safe-area-inset-bottom/i);
    const inputFontRules = ast.findRules({ selectorRegex: /\b(input|select|textarea)\b/i, prop: 'font-size' });
    assert.ok(inputFontRules.length > 0, 'Input font-size CSS rule required');
    for (const r of inputFontRules) {
      const px = ast.getNumericPx(r.declarations['font-size']);
      if (px !== null) assert.ok(px >= 16, `Input font-size ${px}px must be >= 16px`);
    }
    const tapTargetRules = ast.findRules({ prop: 'min-height' });
    assert.ok(tapTargetRules.some((r) => (ast.getNumericPx(r.declarations['min-height']) || 0) >= 44), 'Tap target min-height >= 44px required');
    assert.ok(ast.findRules({ prop: 'touch-action', valueRegex: /manipulation/i }).length > 0, 'touch-action: manipulation required');

    // 2. Admin on iOS Safari uploads 12MP photo -> WebP falls back to JPEG 0.82
    const ios = createBrowserSession(env, { profile: 'ios-safari' });
    await ios.loginViaUI('admin@shop.vn', '1234');
    const adminTok = ios.localStorage.getItem('erp_session_token') || ios.localStorage.getItem('erp_token');
    assert.ok(adminTok, 'Admin session token must persist in localStorage');
    assert.equal(env.call('apiSaveProduct', adminTok, {
      maSP: 'DAM-LUA-M',
      tenSP: 'Dam Lua Cao Cap',
      danhMuc: 'Vay',
      mauSize: 'Kem - M',
      giaBanNiemYet: 350000,
      tonToiThieu: 2,
    }).ok, true);

    const refreshBtn = ios.document.querySelector('#btn-refresh-all');
    if (refreshBtn) {
      refreshBtn.click();
      await ios.flushAsync();
    }
    ios.findTabButton(/sản phẩm|product/i).click();
    await ios.flushAsync();
    await ios.uploadImageViaUI({ name: 'iphone_photo.jpg', type: 'image/jpeg', width: 3024, height: 4032, size: 4_200_000 }, 'DAM-LUA-M');

    const iosCanvas = ios.canvasHistory[ios.canvasHistory.length - 1];
    assert.ok(iosCanvas && iosCanvas.maxWidth <= 1000);
    assert.ok(iosCanvas.toDataUrlCalls.some((c) => c.mime === 'image/jpeg' && Math.abs(c.quality - 0.82) < 0.01));
    assert.equal(iosCanvas.finalWidth, 0);
    assert.equal(ios.blobUrlStats.revoked, ios.blobUrlStats.created);

    // Admin imports lot (5 units @ 180k + 100k ship = 200k COGS)
    assert.equal(env.call('apiCreatePurchaseLot', adminTok, {
      maSp: 'DAM-LUA-M',
      soLuongNhap: 5,
      giaNhapDonVi: 180000,
      phiShipThue: 100000,
    }).ok, true);

    // 3. Staff on Budget Android opens Install Guide, logs in, uploads 48MP photo, checks keyboard nav-hide & live preview
    const android = createBrowserSession(env, { profile: 'android-budget' });
    await android.loginViaUI('staff@shop.vn', '5678');

    const guide = android.openInstallGuideViaUI();
    assert.ok(guide && android.isVisible(guide));
    assert.match(guide.textContent, /safari/i);
    assert.match(guide.textContent, /android|chrome/i);

    android.findTabButton(/sản phẩm|product/i).click();
    await android.flushAsync();
    await android.uploadImageViaUI({ name: '48mp.jpg', type: 'image/jpeg', width: 8000, height: 6000, size: 12_000_000 }, 'DAM-LUA-M');
    assert.ok(android.createdBitmaps.length > 0, 'Budget Android must invoke createImageBitmap for 48MP photo');
    assert.equal(android.createdBitmaps.every((b) => b.closed === true), true, 'All ImageBitmaps must be closed');

    // Sales tab + Virtual keyboard open -> bottom nav hides
    android.findTabButton(/bán hàng|đơn|sale/i).click();
    await android.flushAsync();

    const bottomNav = android.document.querySelector('.bottom-nav, nav[data-mobile-nav], nav.mobile-nav, [id*="bottom-nav" i]');
    assert.ok(bottomNav, 'Mobile bottom navigation bar must exist');

    const salesRoot = android.document.querySelector('#sales-order-form') || android.document.querySelector('#tab-sales');
    assert.ok(salesRoot, 'Sales form/tab must exist');
    const qtyIn = salesRoot.querySelector('input[name*="soLuong" i], input[id*="qty" i], input[id*="soLuong" i]');
    const priceIn = salesRoot.querySelector('input[name*="giaBan" i], input[id*="giaBan" i], input[id*="price" i]');
    const discIn = salesRoot.querySelector('input[name*="giamGia" i], input[id*="giamGia" i], input[id*="discount" i]');
    const skuSel = salesRoot.querySelector('select[name*="maSP" i], select[id*="sale" i][id*="sp" i], select[id*="masp" i], select[data-field="maSP"]');
    assert.ok(skuSel, 'Sales SKU select must exist');
    assert.ok(qtyIn, 'Sales qty input must exist');
    assert.ok(priceIn, 'Sales price input must exist');
    assert.ok(discIn, 'Sales discount input must exist');

    skuSel.value = 'DAM-LUA-M';
    skuSel.dispatchEvent({ type: 'change', bubbles: true });
    qtyIn.focus();
    android.simulateKeyboardOpen(0.4);
    await android.flushAsync();
    const navHidden = !android.isVisible(bottomNav) || android.document.body.classList.contains('keyboard-open') || bottomNav.classList.contains('keyboard-hidden');
    assert.equal(navHidden, true);

    qtyIn.value = '2';
    qtyIn.dispatchEvent({ type: 'input', bubbles: true });
    priceIn.value = '350000';
    priceIn.dispatchEvent({ type: 'input', bubbles: true });
    discIn.value = '20000';
    discIn.dispatchEvent({ type: 'input', bubbles: true });
    await android.flushAsync();

    // Revenue = (350k - 20k) * 2 = 660k; profit = 260k must NOT leak to Staff
    const salesText = android.getVisibleText(android.document.querySelector('#tab-sales') || android.document.body);
    assert.match(salesText, /660[.,]?000/);
    assert.equal(android.assertNoCostOrProfitLeak(android.document.body, ['200000', '200,000', '260000', '260,000']).ok, true);

    qtyIn.blur();
    android.simulateKeyboardClose();
    await android.flushAsync();
    assert.equal(android.isVisible(bottomNav) && !android.document.body.classList.contains('keyboard-open'), true);

    // Backend sales order execution & Hub-Spoke doPost sync check
    const staffTok = android.localStorage.getItem('erp_session_token') || env.call('apiLogin', 'staff@shop.vn', '5678').data.token;
    const orderRes = env.call('apiCreateSalesOrder', staffTok, {
      maKH: 'KH_LE',
      maSP: 'DAM-LUA-M',
      soLuong: 2,
      giaBanThucTe: 350000,
      giamGiaPhiSan: 20000,
    });
    assert.equal(orderRes.ok, true);
    assert.deepEqual(deepHasAnyKey(orderRes), []);

    const dbOrder = sheetRowsAsObjects(env, 'DonBan')[0];
    assert.equal(Number(dbOrder.GiaVonApDung), 200000);
    assert.equal(Number(dbOrder.LoiNhuan), 260000);
    assert.ok(Math.abs(Number(dbOrder['BienLoiNhuan_%']) - 39.39) <= 0.05);
    assert.equal(Number(sheetRowsAsObjects(env, 'SanPham')[0].TonKho), 3);

    const badHub = JSON.parse(env.call('doPost', { postData: { contents: JSON.stringify({ secret: 'wrong', action: 'summary' }) }, parameter: {} }).getContent());
    assert.equal(badHub.ok, false);
    const okHub = JSON.parse(env.call('doPost', { postData: { contents: JSON.stringify({ secret: 'mobile-hub-secret', action: 'summary' }) }, parameter: {} }).getContent());
    assert.equal(okHub.ok, true);
  });

  test('Scenario 6: Catalog Scale (>100 KB Chunked Cache) & Multi-Year Archiving Continuity', () => {
    const { env, adminToken } = bootstrapShopEnv();

    // Seed 420 SKUs (> 100 KB JSON) directly into SanPham
    const ss = env.spreadsheet.getActiveSpreadsheet().getSheetByName('SanPham');
    const pad = 'Dam thiet ke thoi trang cao cap '.repeat(10);
    const rows = [];
    for (let i = 1; i <= 420; i++) {
      rows.push([`SCALE-${String(i).padStart(4, '0')}`, `Mau ${i} ${pad}`, 'Vay', 'M', 390000, 0, 0, 2, '', 'DangBan', '2025-01-01']);
    }
    ss.getRange(2, 1, rows.length, 11).setValues(rows);

    // Read full catalog -> chunked CacheService (< 100 KB/key)
    const listed = env.call('apiListProducts', adminToken, '');
    assert.equal(listed.ok, true);
    assert.equal(asArray(listed.data, 'products', 'items').length, 420);
    for (const sz of Object.values(env.inspectCache().sizesBytes)) {
      assert.ok(sz <= 102400);
    }

    // Add 2025 settled lot + 2025 unsettled lot for SCALE-0001
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'SCALE-0001', ngayNhap: '2025-03-01', soLuongNhap: 3, giaNhapDonVi: 120000, phiShipThue: 0 }).ok, true);
    assert.equal(env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'SCALE-0001', ngayBan: '2025-04-01', soLuong: 3, giaBanThucTe: 390000, giamGiaPhiSan: 0 }).ok, true);
    assert.equal(env.call('apiCreatePurchaseLot', adminToken, { maSp: 'SCALE-0001', ngayNhap: '2025-11-15', soLuongNhap: 6, giaNhapDonVi: 150000, phiShipThue: 0 }).ok, true);

    // Archive 2025 -> settled lot & 2025 order moved; unsettled 2025 lot retained
    assert.equal(env.call('apiArchiveYear', adminToken, 2025).ok, true);
    assert.equal(sheetRowsAsObjects(env, 'DonBan').length, 0);
    assert.equal(sheetRowsAsObjects(env, 'LoNhap').length, 1);
    assert.equal(Number(sheetRowsAsObjects(env, 'LoNhap')[0].TonConLai), 6);

    // 2026 FIFO sale consumes retained 2025 lot seamlessly
    const sale2026 = env.call('apiCreateSalesOrder', adminToken, { maKH: 'KH_LE', maSP: 'SCALE-0001', ngayBan: '2026-02-10', soLuong: 4, giaBanThucTe: 400000, giamGiaPhiSan: 0 });
    assert.equal(sale2026.ok, true);
    assert.equal(Number(sheetRowsAsObjects(env, 'LoNhap')[0].TonConLai), 2);
    assert.equal(Number(sheetRowsAsObjects(env, 'DonBan')[0].GiaVonApDung), 150000);
    assert.equal(Number(sheetRowsAsObjects(env, 'DonBan')[0].LoiNhuan), 1000000);
  });
});
