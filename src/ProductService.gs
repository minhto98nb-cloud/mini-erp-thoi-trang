/**
 * ProductService.gs — Chunked CacheService, SanPham Catalog, NguonNhap Suppliers, Dashboard & Bootstrap
 */

var PROD_CACHE_LIST_KEY = 'ERP_PROD_LIST_V1';
var PROD_CACHE_CHUNK_BYTES = 85000;
var PROD_CACHE_TTL_SEC = 900;

function prodUtf8ByteLength(str) {
  var s = String(str || '');
  var bytes = 0;
  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function prodSplitUtf8Chunks(str, maxBytes) {
  var s = String(str || '');
  var limit = maxBytes || PROD_CACHE_CHUNK_BYTES;
  var chunks = [];
  var start = 0;
  var currentBytes = 0;

  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i);
    var charBytes = 1;
    var step = 1;
    if (code <= 0x7f) {
      charBytes = 1;
    } else if (code <= 0x7ff) {
      charBytes = 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      charBytes = 4;
      step = 2;
    } else {
      charBytes = 3;
    }

    if (currentBytes + charBytes > limit && i > start) {
      chunks.push(s.slice(start, i));
      start = i;
      currentBytes = 0;
    }
    currentBytes += charBytes;
    if (step === 2) i++;
  }

  if (start < s.length || chunks.length === 0) {
    chunks.push(s.slice(start));
  }
  return chunks;
}

function prodCachePutJson(baseKey, data, ttlSec) {
  try {
    var cache = CacheService.getScriptCache();
    var json = JSON.stringify(data);
    var chunks = prodSplitUtf8Chunks(json, PROD_CACHE_CHUNK_BYTES);
    var ttl = ttlSec || PROD_CACHE_TTL_SEC;

    prodCacheInvalidate(baseKey);

    var meta = JSON.stringify({ count: chunks.length, updatedAt: Date.now() });
    if (typeof cache.putAll === 'function') {
      var batchMap = {};
      batchMap[baseKey + '_meta'] = meta;
      for (var i = 0; i < chunks.length; i++) {
        batchMap[baseKey + '_' + i] = chunks[i];
      }
      cache.putAll(batchMap, ttl);
    } else {
      cache.put(baseKey + '_meta', meta, ttl);
      for (var j = 0; j < chunks.length; j++) {
        cache.put(baseKey + '_' + j, chunks[j], ttl);
      }
    }
    return chunks.length;
  } catch (err) {
    return 0;
  }
}

function prodCacheGetJson(baseKey) {
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(baseKey + '_meta');
    if (!metaRaw) return null;
    var meta = JSON.parse(metaRaw);
    if (!meta || !meta.count || meta.count < 1) return null;

    var keys = [];
    for (var i = 0; i < meta.count; i++) {
      keys.push(baseKey + '_' + i);
    }

    var valuesMap = null;
    if (typeof cache.getAll === 'function') {
      valuesMap = cache.getAll(keys);
    } else {
      valuesMap = {};
      for (var j = 0; j < keys.length; j++) {
        valuesMap[keys[j]] = cache.get(keys[j]);
      }
    }

    var joined = '';
    for (var k = 0; k < keys.length; k++) {
      var part = valuesMap[keys[k]];
      if (part === null || part === undefined) {
        return null;
      }
      joined += part;
    }
    return JSON.parse(joined);
  } catch (err) {
    return null;
  }
}

function prodCacheInvalidate(baseKey) {
  try {
    var cache = CacheService.getScriptCache();
    var targetKey = baseKey || PROD_CACHE_LIST_KEY;
    var metaRaw = cache.get(targetKey + '_meta');
    var keysToRemove = [targetKey + '_meta'];

    if (metaRaw) {
      try {
        var meta = JSON.parse(metaRaw);
        var cnt = meta && meta.count ? Number(meta.count) : 0;
        for (var i = 0; i < cnt; i++) {
          keysToRemove.push(targetKey + '_' + i);
        }
      } catch (ignore) {}
    } else {
      for (var j = 0; j < 10; j++) {
        keysToRemove.push(targetKey + '_' + j);
      }
    }

    if (typeof cache.removeAll === 'function') {
      cache.removeAll(keysToRemove);
    } else {
      for (var k = 0; k < keysToRemove.length; k++) {
        cache.remove(keysToRemove[k]);
      }
    }
  } catch (ignoreAll) {}
}

function prodGetAllCachedOrSheet() {
  var cached = prodCacheGetJson(PROD_CACHE_LIST_KEY);
  if (Array.isArray(cached)) {
    return cached;
  }
  var sheet = erpGetSheet('SanPham');
  var rows = erpReadSheet(sheet, ERP_SCHEMA.SanPham).rows;
  prodCachePutJson(PROD_CACHE_LIST_KEY, rows, PROD_CACHE_TTL_SEC);
  return rows;
}

function prodEnrichProduct(row) {
  var tonKho = erpToNumber(row.TonKho, 0);
  var tonToiThieu = erpToNumber(row.TonToiThieu, 0);
  return {
    MaSP: String(row.MaSP || ''),
    TenSP: String(row.TenSP || ''),
    DanhMuc: String(row.DanhMuc || ''),
    MauSize: String(row.MauSize || ''),
    GiaBanNiemYet: erpToNumber(row.GiaBanNiemYet, 0),
    GiaVonBinhQuan: erpToNumber(row.GiaVonBinhQuan, 0),
    TonKho: tonKho,
    TonToiThieu: tonToiThieu,
    AnhDaiDien_ID: String(row.AnhDaiDien_ID || ''),
    TrangThai: String(row.TrangThai || 'DangBan'),
    CapNhat: String(row.CapNhat || ''),
    isLowStock: tonKho <= tonToiThieu
  };
}

function apiListProducts(token, query) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var q = query || {};
    var search = String(erpPickField(q, ['search', 'q'], '')).trim().toLowerCase();
    var danhMuc = String(erpPickField(q, ['danhMuc', 'DanhMuc'], '')).trim().toLowerCase();
    var trangThai = String(erpPickField(q, ['trangThai', 'TrangThai'], '')).trim();
    var lowStockOnly = Boolean(erpPickField(q, ['lowStockOnly'], false));

    var rawRows = prodGetAllCachedOrSheet();
    var out = [];

    for (var i = 0; i < rawRows.length; i++) {
      var item = prodEnrichProduct(rawRows[i]);
      if (search) {
        var hay = (item.MaSP + ' ' + item.TenSP + ' ' + item.MauSize + ' ' + item.DanhMuc).toLowerCase();
        if (hay.indexOf(search) === -1) continue;
      }
      if (danhMuc && item.DanhMuc.toLowerCase() !== danhMuc) continue;
      if (trangThai && item.TrangThai !== trangThai) continue;
      if (lowStockOnly && !item.isLowStock) continue;
      out.push(item);
    }

    return erpOk(authFilterForRole(out, authRes.user.vaiTro));
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiSaveProduct(token, productDto) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var dto = productDto || {};
    var maSp = String(erpPickField(dto, ['maSp', 'maSP', 'MaSP'], '')).trim();
    var tenSp = String(erpPickField(dto, ['tenSp', 'tenSP', 'TenSP'], '')).trim();
    var danhMuc = String(erpPickField(dto, ['danhMuc', 'DanhMuc'], '')).trim();
    var mauSize = String(erpPickField(dto, ['mauSize', 'MauSize'], '')).trim();
    var giaBanRaw = erpPickField(dto, ['giaBanNiemYet', 'GiaBanNiemYet'], 0);
    var tonToiThieuRaw = erpPickField(dto, ['tonToiThieu', 'TonToiThieu'], 0);
    var trangThai = String(erpPickField(dto, ['trangThai', 'TrangThai'], 'DangBan')).trim() || 'DangBan';
    var mode = String(erpPickField(dto, ['mode'], '')).trim().toLowerCase();

    if (!maSp) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã sản phẩm (MaSP) không được để trống');
    }
    if (!tenSp) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Tên sản phẩm (TenSP) không được để trống');
    }

    var giaBan = Number(giaBanRaw);
    var tonToiThieu = Number(tonToiThieuRaw);
    if (!isFinite(giaBan) || giaBan < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Giá bán niêm yết phải là số >= 0');
    }
    if (!isFinite(tonToiThieu) || tonToiThieu < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Tồn tối thiểu phải là số >= 0');
    }

    return erpWithScriptLock(30000, function () {
      var sheet = erpGetSheet('SanPham');
      var rows = erpReadSheet(sheet, ERP_SCHEMA.SanPham).rows;
      var existingIdx = -1;
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].MaSP || '').trim().toUpperCase() === maSp.toUpperCase()) {
          existingIdx = i;
          break;
        }
      }

      if ((mode === 'create' || mode === 'duplicate') && existingIdx !== -1) {
        return erpErr(ERP_ERROR_CODES.DUPLICATE_KEY, 'Mã sản phẩm đã tồn tại: ' + maSp);
      }
      if (mode === 'update' && existingIdx === -1) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy sản phẩm: ' + maSp);
      }

      var savedRow;
      if (existingIdx === -1) {
        savedRow = {
          MaSP: maSp,
          TenSP: tenSp,
          DanhMuc: danhMuc,
          MauSize: mauSize,
          GiaBanNiemYet: erpRound2(giaBan),
          GiaVonBinhQuan: 0,
          TonKho: 0,
          TonToiThieu: Math.round(tonToiThieu),
          AnhDaiDien_ID: String(erpPickField(dto, ['anhDaiDienId', 'AnhDaiDien_ID'], '')).trim(),
          TrangThai: trangThai,
          CapNhat: erpNowIso()
        };
        rows.push(savedRow);
      } else {
        var cur = rows[existingIdx];
        var explicitImg = erpPickField(dto, ['anhDaiDienId', 'AnhDaiDien_ID'], undefined);
        savedRow = {
          MaSP: cur.MaSP,
          TenSP: tenSp,
          DanhMuc: danhMuc,
          MauSize: mauSize,
          GiaBanNiemYet: erpRound2(giaBan),
          GiaVonBinhQuan: erpToNumber(cur.GiaVonBinhQuan, 0),
          TonKho: erpToNumber(cur.TonKho, 0),
          TonToiThieu: Math.round(tonToiThieu),
          AnhDaiDien_ID: explicitImg !== undefined ? String(explicitImg || '').trim() : String(cur.AnhDaiDien_ID || ''),
          TrangThai: trangThai,
          CapNhat: erpNowIso()
        };
        rows[existingIdx] = savedRow;
      }

      erpWriteSheet(sheet, ERP_SCHEMA.SanPham, rows);
      prodCacheInvalidate(PROD_CACHE_LIST_KEY);

      return erpOk(authFilterForRole(prodEnrichProduct(savedRow), authRes.user.vaiTro));
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function prodIsSafeHttpUrl(url) {
  var s = String(url || '').trim();
  if (!s) return true;
  return /^https?:\/\/[^\s]+$/i.test(s);
}

function apiListSuppliers(token, maSp) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var sheet = erpGetSheet('NguonNhap');
    var rows = erpReadSheet(sheet, ERP_SCHEMA.NguonNhap).rows;
    var filterSku = String(maSp || '').trim().toUpperCase();
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      if (filterSku && String(rows[i].MaSP || '').trim().toUpperCase() !== filterSku) {
        continue;
      }
      out.push(rows[i]);
    }
    return erpOk(authFilterForRole(out, authRes.user.vaiTro));
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiSaveSupplier(token, supplierDto) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var dto = supplierDto || {};
    var idNguon = String(erpPickField(dto, ['idNguon', 'ID_Nguon'], '')).trim();
    var maSp = String(erpPickField(dto, ['maSp', 'maSP', 'MaSP'], '')).trim();
    var tenShop = String(erpPickField(dto, ['tenShopXuong', 'TenShop_Xuong', 'tenShop'], '')).trim();
    var linkMua = String(erpPickField(dto, ['linkMua', 'LinkMua'], '')).trim();
    var giaThamKhao = Number(erpPickField(dto, ['giaThamKhao', 'GiaThamKhao'], 0));
    var ghiChu = String(erpPickField(dto, ['ghiChu', 'GhiChu'], '')).trim();
    var mode = String(erpPickField(dto, ['mode'], '')).trim().toLowerCase();

    if (!maSp) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã sản phẩm (MaSP) không được để trống');
    }
    if (!tenShop) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Tên shop / xưởng không được để trống');
    }
    if (!isFinite(giaThamKhao) || giaThamKhao < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Giá tham khảo phải là số >= 0');
    }
    if (!prodIsSafeHttpUrl(linkMua)) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'LinkMua chỉ chấp nhận đường dẫn http:// hoặc https://');
    }

    return erpWithScriptLock(30000, function () {
      var prodSheet = erpGetSheet('SanPham');
      var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;
      var matchedSku = '';
      for (var p = 0; p < prodRows.length; p++) {
        if (String(prodRows[p].MaSP || '').trim().toUpperCase() === maSp.toUpperCase()) {
          matchedSku = String(prodRows[p].MaSP).trim();
          break;
        }
      }
      if (!matchedSku) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy sản phẩm: ' + maSp);
      }

      var supSheet = erpGetSheet('NguonNhap');
      var rows = erpReadSheet(supSheet, ERP_SCHEMA.NguonNhap).rows;
      var existingIdx = -1;
      if (idNguon) {
        for (var i = 0; i < rows.length; i++) {
          if (String(rows[i].ID_Nguon || '').trim() === idNguon) {
            existingIdx = i;
            break;
          }
        }
      }

      if (mode === 'update' && existingIdx === -1) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy nguồn nhập: ' + idNguon);
      }

      var savedRow = {
        ID_Nguon: existingIdx !== -1 ? rows[existingIdx].ID_Nguon : (idNguon || erpGenerateId('NN')),
        MaSP: matchedSku,
        TenShop_Xuong: tenShop,
        LinkMua: linkMua,
        GiaThamKhao: erpRound2(giaThamKhao),
        GhiChu: ghiChu
      };

      if (existingIdx !== -1) {
        rows[existingIdx] = savedRow;
      } else {
        rows.push(savedRow);
      }

      erpWriteSheet(supSheet, ERP_SCHEMA.NguonNhap, rows);
      return erpOk(authFilterForRole(savedRow, authRes.user.vaiTro));
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiDeleteSupplier(token, idNguon) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var cleanId = String(idNguon || '').trim();
    if (!cleanId) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Thiếu ID_Nguon cần xóa');
    }

    return erpWithScriptLock(30000, function () {
      var supSheet = erpGetSheet('NguonNhap');
      var rows = erpReadSheet(supSheet, ERP_SCHEMA.NguonNhap).rows;
      var foundIdx = -1;
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].ID_Nguon || '').trim() === cleanId) {
          foundIdx = i;
          break;
        }
      }
      if (foundIdx === -1) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy nguồn nhập: ' + cleanId);
      }

      rows.splice(foundIdx, 1);
      erpWriteSheet(supSheet, ERP_SCHEMA.NguonNhap, rows);
      return erpOk({ deletedId: cleanId });
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function prodParseDateBoundMs(val, isEndOfDay) {
  if (!val) return 0;
  var ms = erpParseDateMs(val);
  if (!ms) return 0;
  if (isEndOfDay && typeof val === 'string') {
    var s = val.trim();
    if (/^(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{1,2}-\d{1,2})$/.test(s)) {
      return ms + (24 * 3600 * 1000 - 1);
    }
  }
  return ms;
}

function prodBuildDashboard(user, filter) {
  var f = filter || {};
  var fromMs = f.fromDate ? prodParseDateBoundMs(f.fromDate, false) : 0;
  var toMs = f.toDate ? prodParseDateBoundMs(f.toDate, true) : 0;

  var prodRows = prodGetAllCachedOrSheet();
  var orderRows = erpReadSheet(erpGetSheet('DonBan'), ERP_SCHEMA.DonBan).rows;

  var lowStockProducts = [];
  var tongTonKho = 0;
  var prodNameMap = {};
  for (var p = 0; p < prodRows.length; p++) {
    var prod = prodEnrichProduct(prodRows[p]);
    prodNameMap[prod.MaSP] = prod.TenSP;
    tongTonKho += prod.TonKho;
    if (prod.isLowStock && prod.TrangThai !== 'NgungBan') {
      lowStockProducts.push(prod);
    }
  }

  var doanhThu = 0;
  var tongVon = 0;
  var loiNhuan = 0;
  var soDon = 0;
  var topMap = {};

  for (var i = 0; i < orderRows.length; i++) {
    var o = orderRows[i];
    if (String(o.TrangThaiDon || 'HoanThanh').trim() === 'DaHuy') continue;

    if (fromMs || toMs) {
      var ms = erpParseDateMs(o.NgayBan);
      if (!ms || (fromMs && ms < fromMs) || (toMs && ms > toMs)) continue;
    }

    var qty = erpToNumber(o.SoLuong, 0);
    var price = erpToNumber(o.GiaBanThucTe, 0);
    var disc = erpToNumber(o.GiamGia_PhiSan, 0);
    var cogs = erpToNumber(o.GiaVonApDung, 0);
    var profit = erpToNumber(o.LoiNhuan, 0);
    var netRev = (price - disc) * qty;

    soDon++;
    doanhThu += netRev;
    tongVon += cogs * qty;
    loiNhuan += profit;

    var sku = String(o.MaSP || '');
    if (!topMap[sku]) {
      topMap[sku] = {
        MaSP: sku,
        TenSP: prodNameMap[sku] || sku,
        soLuongBan: 0,
        doanhThu: 0,
        loiNhuan: 0
      };
    }
    topMap[sku].soLuongBan += qty;
    topMap[sku].doanhThu += netRev;
    topMap[sku].loiNhuan += profit;
  }

  var topProducts = [];
  var topKeys = Object.keys(topMap);
  for (var t = 0; t < topKeys.length; t++) {
    var entry = topMap[topKeys[t]];
    entry.doanhThu = erpRound2(entry.doanhThu);
    entry.loiNhuan = erpRound2(entry.loiNhuan);
    topProducts.push(entry);
  }
  topProducts.sort(function (a, b) { return b.soLuongBan - a.soLuongBan; });
  if (topProducts.length > 10) topProducts = topProducts.slice(0, 10);

  doanhThu = erpRound2(doanhThu);
  tongVon = erpRound2(tongVon);
  loiNhuan = erpRound2(loiNhuan);
  var bienLoiNhuan = doanhThu <= 0 ? 0 : erpRound2((loiNhuan / doanhThu) * 100);

  var dashboard = {
    doanhThu: doanhThu,
    soDon: soDon,
    tongSanPham: prodRows.length,
    tongTonKho: tongTonKho,
    tongVon: tongVon,
    loiNhuan: loiNhuan,
    bienLoiNhuan: bienLoiNhuan,
    lowStockProducts: lowStockProducts,
    topProducts: topProducts
  };

  return erpOk(authFilterForRole(dashboard, user.vaiTro));
}

function apiGetDashboard(token, filter) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;
    return prodBuildDashboard(authRes.user, filter);
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiGetBootstrapData(token) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var user = authRes.user;
    var dashRes = prodBuildDashboard(user, {});
    if (!dashRes.ok) return dashRes;

    var rawProducts = prodGetAllCachedOrSheet();
    var products = [];
    for (var i = 0; i < rawProducts.length; i++) {
      products.push(prodEnrichProduct(rawProducts[i]));
    }

    var customers = erpReadSheet(erpGetSheet('KhachHang'), ERP_SCHEMA.KhachHang).rows;
    var suppliers = erpReadSheet(erpGetSheet('NguonNhap'), ERP_SCHEMA.NguonNhap).rows;
    var orders = erpReadSheet(erpGetSheet('DonBan'), ERP_SCHEMA.DonBan).rows;
    var lots = erpReadSheet(erpGetSheet('LoNhap'), ERP_SCHEMA.LoNhap).rows;

    var recentOrders = orders.slice().reverse().slice(0, 50);
    var recentLots = lots.slice().reverse().slice(0, 50);

    var bundle = {
      user: user,
      dashboard: dashRes.data,
      products: products,
      customers: customers,
      suppliers: suppliers,
      recentOrders: recentOrders,
      recentLots: recentLots
    };

    return erpOk(authFilterForRole(bundle, user.vaiTro));
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}
