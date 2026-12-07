/**
 * Code.gs — Bootstrap, Shared Utilities, Sheet I/O, Locking, Web Entry & Hub-Spoke API
 * Pure Google Apps Script V8 runtime (global namespace).
 */

var ERP_SCHEMA = {
  SanPham: [
    'MaSP',
    'TenSP',
    'DanhMuc',
    'MauSize',
    'GiaBanNiemYet',
    'GiaVonBinhQuan',
    'TonKho',
    'TonToiThieu',
    'AnhDaiDien_ID',
    'TrangThai',
    'CapNhat'
  ],
  HinhAnh: [
    'ID_Anh',
    'MaSP',
    'LoaiAnh',
    'FileID',
    'ThuTu',
    'NgayThem'
  ],
  NguonNhap: [
    'ID_Nguon',
    'MaSP',
    'TenShop_Xuong',
    'LinkMua',
    'GiaThamKhao',
    'GhiChu'
  ],
  LoNhap: [
    'MaLo',
    'NgayNhap',
    'MaSP',
    'ID_Nguon',
    'SoLuongNhap',
    'GiaNhapDonVi',
    'PhiShip_Thue',
    'GiaVonThucTe',
    'TonConLai',
    'GhiChu'
  ],
  KhachHang: [
    'MaKH',
    'TenKH',
    'SoDienThoai',
    'NhomKH',
    'GhiChu'
  ],
  DonBan: [
    'MaDon',
    'NgayBan',
    'MaKH',
    'TenKH',
    'MaSP',
    'SoLuong',
    'GiaBanThucTe',
    'GiamGia_PhiSan',
    'GiaVonApDung',
    'LoiNhuan',
    'BienLoiNhuan_%',
    'NguoiTao',
    'TrangThaiDon',
    'ChiTietLo',
    'GhiChu'
  ],
  PhanQuyen: [
    'Email',
    'HoTen',
    'VaiTro',
    'PinHash',
    'TrangThai'
  ]
};

var ERP_ERROR_CODES = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  DUPLICATE_KEY: 'DUPLICATE_KEY',
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  LOCK_TIMEOUT: 'LOCK_TIMEOUT',
  WRITE_ROLLBACK: 'WRITE_ROLLBACK',
  DRIVE_ERROR: 'DRIVE_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR'
};

var ERP_TIMEZONE = 'Asia/Ho_Chi_Minh';

function erpOk(data) {
  return { ok: true, data: data === undefined ? null : data };
}

function erpErr(code, message) {
  return {
    ok: false,
    code: code || ERP_ERROR_CODES.INTERNAL_ERROR,
    message: String(message || 'Đã xảy ra lỗi hệ thống')
  };
}

function erpIsDate(val) {
  return Object.prototype.toString.call(val) === '[object Date]';
}

function erpNowIso() {
  return new Date().toISOString();
}

function erpRound2(num) {
  var n = Number(num);
  if (!isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function erpToNumber(val, fallback) {
  if (val === '' || val === null || val === undefined) {
    return fallback !== undefined ? fallback : 0;
  }
  var n = Number(val);
  return isFinite(n) ? n : (fallback !== undefined ? fallback : 0);
}

function erpPickField(obj, keys, fallback) {
  if (!obj || typeof obj !== 'object') return fallback;
  for (var i = 0; i < keys.length; i++) {
    if (Object.prototype.hasOwnProperty.call(obj, keys[i]) && obj[keys[i]] !== undefined) {
      return obj[keys[i]];
    }
  }
  return fallback;
}

function erpGenerateId(prefix) {
  var p = String(prefix || 'ID').toUpperCase();
  var ts = Utilities.formatDate(new Date(), ERP_TIMEZONE, 'yyMMddHHmmss');
  var rand = Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
  return p + ts + '_' + rand;
}

function erpValidIctDateMs(y, m, d, hh, mm, ss, msPart) {
  if (!isFinite(y) || !isFinite(m) || !isFinite(d) ||
      !isFinite(hh) || !isFinite(mm) || !isFinite(ss)) {
    return 0;
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return 0;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return 0;
  var ms = isFinite(msPart) ? msPart : 0;
  var utcDt = new Date(Date.UTC(y, m - 1, d, hh, mm, ss, ms));
  if (!isFinite(utcDt.getTime()) ||
      utcDt.getUTCFullYear() !== y ||
      utcDt.getUTCMonth() !== (m - 1) ||
      utcDt.getUTCDate() !== d) {
    return 0;
  }
  return utcDt.getTime() - 7 * 3600 * 1000;
}

function erpParseDateMs(val) {
  if (erpIsDate(val)) {
    var t = val.getTime();
    return isFinite(t) ? t : 0;
  }
  if (typeof val === 'number' && isFinite(val)) return val;
  var s = String(val || '').trim();
  if (!s) return 0;

  var vnMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\sT](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (vnMatch) {
    var vnDay = Number(vnMatch[1]);
    var vnMonth = Number(vnMatch[2]);
    var vnYear = Number(vnMatch[3]);
    var vnHh = vnMatch[4] !== undefined ? Number(vnMatch[4]) : 0;
    var vnMm = vnMatch[5] !== undefined ? Number(vnMatch[5]) : 0;
    var vnSs = vnMatch[6] !== undefined ? Number(vnMatch[6]) : 0;
    if (vnDay >= 1 && vnDay <= 31 && vnMonth >= 1 && vnMonth <= 12) {
      return erpValidIctDateMs(vnYear, vnMonth, vnDay, vnHh, vnMm, vnSs, 0);
    }
    if (vnDay >= 1 && vnDay <= 12 && vnMonth >= 13 && vnMonth <= 31) {
      return erpValidIctDateMs(vnYear, vnDay, vnMonth, vnHh, vnMm, vnSs, 0);
    }
    return 0;
  }

  var isoLocalMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[\sT](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(s);
  if (isoLocalMatch) {
    var isoYear = Number(isoLocalMatch[1]);
    var isoMonth = Number(isoLocalMatch[2]);
    var isoDay = Number(isoLocalMatch[3]);
    var isoHh = isoLocalMatch[4] !== undefined ? Number(isoLocalMatch[4]) : 0;
    var isoMm = isoLocalMatch[5] !== undefined ? Number(isoLocalMatch[5]) : 0;
    var isoSs = isoLocalMatch[6] !== undefined ? Number(isoLocalMatch[6]) : 0;
    var isoMs = isoLocalMatch[7] !== undefined ? Number((isoLocalMatch[7] + '00').slice(0, 3)) : 0;
    return erpValidIctDateMs(isoYear, isoMonth, isoDay, isoHh, isoMm, isoSs, isoMs);
  }

  var parsed = Date.parse(s);
  return isFinite(parsed) ? parsed : 0;
}

function erpExtractYear(val) {
  if (erpIsDate(val)) {
    if (!isFinite(val.getTime())) return '';
    return Utilities.formatDate(val, ERP_TIMEZONE, 'yyyy');
  }
  var s = String(val || '').trim();
  if (!s) return '';
  if (/^\d{4}$/.test(s)) return s;
  var ms = erpParseDateMs(s);
  if (isFinite(ms) && ms > 0) {
    return Utilities.formatDate(new Date(ms), ERP_TIMEZONE, 'yyyy');
  }
  return '';
}

function erpCanonicalJson(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val !== 'object') return JSON.stringify(val);
  if (erpIsDate(val)) return JSON.stringify(val.toISOString());
  if (Array.isArray(val)) {
    var arrParts = [];
    for (var i = 0; i < val.length; i++) {
      arrParts.push(val[i] === undefined ? 'null' : erpCanonicalJson(val[i]));
    }
    return '[' + arrParts.join(',') + ']';
  }
  var keys = Object.keys(val).sort();
  var objParts = [];
  for (var k = 0; k < keys.length; k++) {
    var key = keys[k];
    if (val[key] === undefined) continue;
    objParts.push(JSON.stringify(key) + ':' + erpCanonicalJson(val[key]));
  }
  return '{' + objParts.join(',') + '}';
}

function erpNormalizePhone(raw) {
  var s = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!s) return '';
  if (s.charAt(0) === "'") s = s.slice(1);
  s = s.replace(/[\s.\-()]/g, '');
  if (s.indexOf('+84') === 0) {
    s = '0' + s.slice(3);
  } else if (s.indexOf('84') === 0 && s.length >= 10) {
    s = '0' + s.slice(2);
  }
  return s;
}

function erpGetSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var ssId = props ? props.getProperty('MASTER_SPREADSHEET_ID') : '';
  if (ssId) {
    return SpreadsheetApp.openById(ssId);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('Không tìm thấy Google Spreadsheet vận hành (MASTER_SPREADSHEET_ID)');
  }
  return active;
}

function erpGetSheet(name) {
  var ss = erpGetSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    throw new Error('Thiếu trang tính bắt buộc: ' + name + '. Vui lòng chạy initDatabase().');
  }
  return sheet;
}

function erpReadSheet(sheet, expectedHeaders) {
  var headers = expectedHeaders.slice();
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), headers.length);
  if (lastRow < 1) {
    return { headers: headers, rawMatrix: [], rows: [] };
  }
  var rawMatrix = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headerRow = rawMatrix[0] || [];
  var colIndexMap = {};
  for (var c = 0; c < headerRow.length; c++) {
    var hName = String(headerRow[c] || '').trim();
    if (hName) colIndexMap[hName] = c;
  }

  var rows = [];
  for (var r = 1; r < rawMatrix.length; r++) {
    var rowArr = rawMatrix[r];
    var isEmpty = true;
    for (var k = 0; k < rowArr.length; k++) {
      if (rowArr[k] !== '' && rowArr[k] !== null && rowArr[k] !== undefined) {
        isEmpty = false;
        break;
      }
    }
    if (isEmpty) continue;

    var obj = {};
    for (var h = 0; h < headers.length; h++) {
      var colName = headers[h];
      var idx = Object.prototype.hasOwnProperty.call(colIndexMap, colName) ? colIndexMap[colName] : h;
      var cellVal = idx < rowArr.length ? rowArr[idx] : '';
      if (erpIsDate(cellVal)) {
        cellVal = cellVal.toISOString();
      }
      obj[colName] = cellVal === undefined || cellVal === null ? '' : cellVal;
    }
    rows.push(obj);
  }

  return { headers: headers, rawMatrix: rawMatrix, rows: rows };
}

function erpWriteSheet(sheet, headers, rowObjects) {
  var matrix = [headers.slice()];
  for (var i = 0; i < rowObjects.length; i++) {
    var obj = rowObjects[i] || {};
    var rowArr = [];
    for (var c = 0; c < headers.length; c++) {
      var colName = headers[c];
      var val = obj[colName];
      if (val === undefined || val === null) val = '';
      if (colName === 'SoDienThoai' && val !== '') {
        val = String(val);
      }
      rowArr.push(val);
    }
    matrix.push(rowArr);
  }

  if (sheet.getName() === 'KhachHang' && matrix.length > 0) {
    var phoneColRange = sheet.getRange(1, 3, Math.max(matrix.length, 2), 1);
    if (typeof phoneColRange.setNumberFormat === 'function') {
      phoneColRange.setNumberFormat('@');
    }
  }

  sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);

  var existingLastRow = sheet.getLastRow();
  if (existingLastRow > matrix.length) {
    var clearRows = existingLastRow - matrix.length;
    var clearWidth = Math.max(sheet.getLastColumn(), headers.length);
    sheet.getRange(matrix.length + 1, 1, clearRows, clearWidth).clearContent();
  }
}

function erpSnapshotSheet(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 0 || lastCol <= 0) {
    return { lastRow: 0, lastCol: 0, values: [] };
  }
  return {
    lastRow: lastRow,
    lastCol: lastCol,
    values: sheet.getRange(1, 1, lastRow, lastCol).getValues()
  };
}

function erpRestoreSnapshot(sheet, snapshot) {
  if (!snapshot || snapshot.lastRow <= 0 || snapshot.lastCol <= 0) {
    if (sheet.getLastRow() > 0 && sheet.getLastColumn() > 0) {
      sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).clearContent();
    }
    return;
  }
  if (sheet.getName() === 'KhachHang') {
    var phoneCol = sheet.getRange(1, 3, Math.max(snapshot.lastRow, 2), 1);
    if (typeof phoneCol.setNumberFormat === 'function') {
      phoneCol.setNumberFormat('@');
    }
  }
  sheet.getRange(1, 1, snapshot.lastRow, snapshot.lastCol).setValues(snapshot.values);
  var currentLastRow = sheet.getLastRow();
  if (currentLastRow > snapshot.lastRow) {
    var width = Math.max(sheet.getLastColumn(), snapshot.lastCol);
    sheet.getRange(snapshot.lastRow + 1, 1, currentLastRow - snapshot.lastRow, width).clearContent();
  }
}

function erpWithScriptLock(timeoutMs, fn) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(timeoutMs || 30000);
  } catch (lockErr) {
    return erpErr(
      ERP_ERROR_CODES.LOCK_TIMEOUT,
      'Hệ thống đang bận xử lý giao dịch khác, vui lòng thử lại sau giây lát.'
    );
  }

  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  var template = HtmlService.createTemplateFromFile('Index');
  var output = template.evaluate();
  output.setTitle('Mini-ERP Thời Trang Serverless');
  output.addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
  output.addMetaTag('apple-mobile-web-app-capable', 'yes');
  output.addMetaTag('mobile-web-app-capable', 'yes');
  if (typeof HtmlService !== 'undefined' &&
      HtmlService.XFrameOptionsMode &&
      typeof output.setXFrameOptionsMode === 'function') {
    output.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return output;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(String(filename || '')).getContent();
}

function initDatabase(options) {
  var opts = options || {};
  var ss = erpGetSpreadsheet();
  var sheetNames = Object.keys(ERP_SCHEMA);

  for (var i = 0; i < sheetNames.length; i++) {
    var sName = sheetNames[i];
    var expectedHeaders = ERP_SCHEMA[sName];
    var sheet = ss.getSheetByName(sName);
    if (!sheet) {
      sheet = ss.insertSheet(sName);
    }

    var lastRow = sheet.getLastRow();
    if (lastRow === 0) {
      sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    } else {
      var existingCols = Math.max(sheet.getLastColumn(), expectedHeaders.length);
      var firstRow = sheet.getRange(1, 1, 1, existingCols).getValues()[0];
      var needsHeaderUpdate = false;
      for (var c = 0; c < expectedHeaders.length; c++) {
        if (String(firstRow[c] || '').trim() !== expectedHeaders[c]) {
          needsHeaderUpdate = true;
          break;
        }
      }
      if (needsHeaderUpdate) {
        sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
      }
    }

    if (typeof sheet.setFrozenRows === 'function') {
      sheet.setFrozenRows(1);
    }

    if (sName === 'KhachHang') {
      var phoneFormatRange = sheet.getRange('C:C');
      if (typeof phoneFormatRange.setNumberFormat === 'function') {
        phoneFormatRange.setNumberFormat('@');
      }
    }
  }

  var authSheet = ss.getSheetByName('PhanQuyen');
  var authData = erpReadSheet(authSheet, ERP_SCHEMA.PhanQuyen);
  var seededAdminEmail = null;

  if (authData.rows.length === 0) {
    var props = PropertiesService.getScriptProperties();
    var activeEmail = '';
    var effectiveEmail = '';
    try { activeEmail = Session.getActiveUser().getEmail() || ''; } catch (e1) {}
    try { effectiveEmail = Session.getEffectiveUser().getEmail() || ''; } catch (e2) {}

    var adminEmail = String(
      opts.adminEmail || opts.email || activeEmail || effectiveEmail || 'admin@local.erp'
    ).trim().toLowerCase();
    var adminName = String(opts.adminName || opts.hoTen || 'Quản trị viên').trim();
    var adminPin = String(
      opts.adminPin || opts.pin || (props ? props.getProperty('INITIAL_ADMIN_PIN') : '') || '123456'
    );

    var seededRow = {
      Email: adminEmail,
      HoTen: adminName,
      VaiTro: 'Admin',
      PinHash: authHashPin(adminEmail, adminPin),
      TrangThai: 'Active'
    };
    erpWriteSheet(authSheet, ERP_SCHEMA.PhanQuyen, [seededRow]);
    seededAdminEmail = adminEmail;
  }

  SpreadsheetApp.flush();

  return erpOk({
    sheets: sheetNames,
    seededAdminEmail: seededAdminEmail,
    initializedAt: erpNowIso()
  });
}

function apiInitDatabase(token, options) {
  try {
    var ss = erpGetSpreadsheet();
    var authSheet = ss.getSheetByName('PhanQuyen');
    var hasExistingUsers = false;
    if (authSheet && authSheet.getLastRow() >= 2) {
      var existing = erpReadSheet(authSheet, ERP_SCHEMA.PhanQuyen);
      hasExistingUsers = existing.rows.length > 0;
    }

    if (hasExistingUsers) {
      var authRes = authRequireRole(token, ['Admin']);
      if (!authRes.ok) return authRes;
    }

    return initDatabase(options);
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function erpGetPublicRpcMap() {
  return {
    apiGetSessionInfo: typeof apiGetSessionInfo === 'function' ? apiGetSessionInfo : null,
    apiLogin: typeof apiLogin === 'function' ? apiLogin : null,
    apiLogout: typeof apiLogout === 'function' ? apiLogout : null,
    apiManageUsers: typeof apiManageUsers === 'function' ? apiManageUsers : null,
    apiGetBootstrapData: typeof apiGetBootstrapData === 'function' ? apiGetBootstrapData : null,
    apiGetDashboard: typeof apiGetDashboard === 'function' ? apiGetDashboard : null,
    apiArchiveYear: typeof apiArchiveYear === 'function' ? apiArchiveYear : null,
    apiSaveProduct: typeof apiSaveProduct === 'function' ? apiSaveProduct : null,
    apiDeleteProduct: typeof apiDeleteProduct === 'function' ? apiDeleteProduct : null,
    apiSaveSupplier: typeof apiSaveSupplier === 'function' ? apiSaveSupplier : null,
    apiDeleteSupplier: typeof apiDeleteSupplier === 'function' ? apiDeleteSupplier : null,
    apiGetProductImages: typeof apiGetProductImages === 'function' ? apiGetProductImages : null,
    apiUploadProductImage: typeof apiUploadProductImage === 'function' ? apiUploadProductImage : null,
    apiDeleteProductImage: typeof apiDeleteProductImage === 'function' ? apiDeleteProductImage : null,
    apiGetImagesBatch: typeof apiGetImagesBatch === 'function' ? apiGetImagesBatch : null,
    apiCreatePurchaseLot: typeof apiCreatePurchaseLot === 'function' ? apiCreatePurchaseLot : null,
    apiListPurchaseLots: typeof apiListPurchaseLots === 'function' ? apiListPurchaseLots : null,
    apiCreateSalesOrder: typeof apiCreateSalesOrder === 'function' ? apiCreateSalesOrder : null,
    apiCancelSalesOrder: typeof apiCancelSalesOrder === 'function' ? apiCancelSalesOrder : null,
    apiListSalesOrders: typeof apiListSalesOrders === 'function' ? apiListSalesOrders : null,
    apiListCustomers: typeof apiListCustomers === 'function' ? apiListCustomers : null,
    apiSaveCustomer: typeof apiSaveCustomer === 'function' ? apiSaveCustomer : null
  };
}

function doPost(e) {
  var responseObj;
  try {
    var rawBody = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
    if (!rawBody) {
      responseObj = erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Thiếu nội dung JSON trong yêu cầu POST');
      return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
    }

    var payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (parseErr) {
      responseObj = erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Dữ liệu JSON không hợp lệ');
      return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
    }

    if (payload && typeof payload.rpc === 'string' && payload.rpc.trim()) {
      var rpcName = payload.rpc.trim();
      var rpcMap = erpGetPublicRpcMap();
      var rpcFn = Object.prototype.hasOwnProperty.call(rpcMap, rpcName) ? rpcMap[rpcName] : null;
      if (typeof rpcFn !== 'function') {
        responseObj = erpErr(ERP_ERROR_CODES.FORBIDDEN, 'RPC không được phép: ' + rpcName);
        return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
      }
      var rpcArgs = Array.isArray(payload.args) ? payload.args : [];
      responseObj = rpcFn.apply(null, rpcArgs);
      return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
    }

    var expectedSecret = PropertiesService.getScriptProperties().getProperty('HUB_SPOKE_SECRET') || '';
    if (!expectedSecret) {
      responseObj = erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'HUB_SPOKE_SECRET chưa được cấu hình');
      return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
    }

    var providedSecret = payload && payload.secret ? String(payload.secret) : '';
    var authorized = providedSecret && authConstantTimeEqual(providedSecret, expectedSecret);

    if (!authorized && payload && payload.signature && payload.action) {
      var tsRaw = payload.timestamp;
      var tsNum = Number(tsRaw);
      var hasValidTs = tsRaw !== undefined &&
        tsRaw !== null &&
        String(tsRaw).trim() !== '' &&
        isFinite(tsNum) &&
        tsNum > 0 &&
        Math.abs(Date.now() - tsNum) <= 300000;
      if (hasValidTs) {
        var bodyToSign = {};
        var pKeys = Object.keys(payload);
        for (var pk = 0; pk < pKeys.length; pk++) {
          var pKey = pKeys[pk];
          if (pKey === 'signature' || pKey === 'secret') continue;
          bodyToSign[pKey] = payload[pKey];
        }
        var canonicalBody = erpCanonicalJson(bodyToSign);
        var bodyDigest = Utilities.computeDigest(
          Utilities.DigestAlgorithm.SHA_256,
          canonicalBody,
          Utilities.Charset.UTF_8
        );
        var bodyHashHex = authBytesToHex(bodyDigest);
        var sigInput = String(tsRaw) + ':' + String(payload.action) + ':' + bodyHashHex;
        var rawSig = Utilities.computeHmacSha256Signature(sigInput, expectedSecret);
        var computedHex = authBytesToHex(rawSig);
        if (authConstantTimeEqual(String(payload.signature).toLowerCase(), computedHex)) {
          var replayKey = 'DOPOST_SIG_' + computedHex;
          var replayLock = LockService.getScriptLock();
          try {
            replayLock.waitLock(10000);
          } catch (replayLockErr) {
            responseObj = erpErr(ERP_ERROR_CODES.LOCK_TIMEOUT, 'Hệ thống đang bận xác thực yêu cầu, vui lòng thử lại');
            return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
          }
          try {
            var replayCache = CacheService.getScriptCache();
            if (replayCache.get(replayKey)) {
              authorized = false;
            } else {
              replayCache.put(replayKey, '1', 360);
              authorized = true;
            }
          } finally {
            replayLock.releaseLock();
          }
        }
      }
    }

    if (!authorized) {
      responseObj = erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Xác thực Hub-Spoke thất bại');
      return ContentService.createTextOutput(JSON.stringify(responseObj)).setMimeType(ContentService.MimeType.JSON);
    }

    var action = String(payload.action || 'ping');
    var serviceUser = { email: 'hub-spoke@system', hoTen: 'Hub-Spoke', vaiTro: 'Admin' };

    if (action === 'ping') {
      responseObj = erpOk({ pong: true, time: erpNowIso() });
    } else if (action === 'getProducts') {
      var prodSheet = erpGetSheet('SanPham');
      var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;
      var role = payload.role === 'NhanVien' ? 'NhanVien' : 'Admin';
      responseObj = erpOk(authFilterForRole(prodRows, role));
    } else if (action === 'summary') {
      responseObj = prodBuildDashboard(serviceUser, payload.filter || {});
    } else if (action === 'recordSpokeSale') {
      responseObj = tradeCreateSalesOrderInternal(serviceUser, payload.order || payload);
    } else {
      responseObj = erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Hành động doPost không được hỗ trợ: ' + action);
    }
  } catch (err) {
    responseObj = erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }

  return ContentService.createTextOutput(JSON.stringify(responseObj))
    .setMimeType(ContentService.MimeType.JSON);
}
