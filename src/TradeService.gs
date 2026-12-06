/**
 * TradeService.gs — Atomic Purchase Lots (LoNhap), FIFO Sales Orders (DonBan), Cancellations & Customers (KhachHang)
 */

function tradeSyncProductFromLots(productRow, lotRows, legacyOpeningQty, legacyOpeningCost) {
  var maSp = String(productRow.MaSP || '').trim();
  var sumTon = 0;
  var sumVal = 0;

  for (var i = 0; i < lotRows.length; i++) {
    if (String(lotRows[i].MaSP || '').trim() === maSp) {
      var rem = erpToNumber(lotRows[i].TonConLai, 0);
      var cost = erpToNumber(lotRows[i].GiaVonThucTe, 0);
      if (rem > 0) {
        sumTon += rem;
        sumVal += rem * cost;
      }
    }
  }

  var legacyQty = Math.max(0, erpToNumber(legacyOpeningQty, 0));
  var legacyCost = Math.max(0, erpToNumber(legacyOpeningCost, 0));
  var totalTon = sumTon + legacyQty;
  var avgCost = totalTon <= 0 ? 0 : erpRound2((sumVal + legacyQty * legacyCost) / totalTon);

  productRow.TonKho = totalTon;
  productRow.GiaVonBinhQuan = avgCost;
  productRow.CapNhat = erpNowIso();
}

function tradeComputeLegacyOpeningForSku(productRow, lotRows) {
  var maSp = String(productRow.MaSP || '').trim();
  var sumLotTon = 0;
  for (var i = 0; i < lotRows.length; i++) {
    if (String(lotRows[i].MaSP || '').trim() === maSp) {
      sumLotTon += Math.max(0, erpToNumber(lotRows[i].TonConLai, 0));
    }
  }
  var curTon = erpToNumber(productRow.TonKho, 0);
  return {
    qty: Math.max(0, curTon - sumLotTon),
    cost: erpToNumber(productRow.GiaVonBinhQuan, 0)
  };
}

function apiCreatePurchaseLot(token, lotDto) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var dto = lotDto || {};
    var maSp = String(erpPickField(dto, ['maSp', 'maSP', 'MaSP'], '')).trim();
    var idNguon = String(erpPickField(dto, ['idNguon', 'ID_Nguon'], '')).trim();
    var soLuongNhap = Number(erpPickField(dto, ['soLuongNhap', 'SoLuongNhap'], 0));
    var giaNhapDonVi = Number(erpPickField(dto, ['giaNhapDonVi', 'GiaNhapDonVi'], 0));
    var phiShipThue = Number(erpPickField(dto, ['phiShipThue', 'PhiShip_Thue', 'phiShip_Thue'], 0));
    var ngayNhap = String(erpPickField(dto, ['ngayNhap', 'NgayNhap'], '')).trim() || erpNowIso();
    var ghiChu = String(erpPickField(dto, ['ghiChu', 'GhiChu'], '')).trim();

    if (!maSp) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã sản phẩm (MaSP) không được để trống');
    }
    if (!isFinite(soLuongNhap) || soLuongNhap <= 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Số lượng nhập phải lớn hơn 0');
    }
    if (!isFinite(giaNhapDonVi) || giaNhapDonVi < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Giá nhập đơn vị phải >= 0');
    }
    if (!isFinite(phiShipThue) || phiShipThue < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Phí ship / thuế phải >= 0');
    }

    return erpWithScriptLock(30000, function () {
      var prodSheet = erpGetSheet('SanPham');
      var lotSheet = erpGetSheet('LoNhap');
      var supSheet = erpGetSheet('NguonNhap');

      var prodSnap = erpSnapshotSheet(prodSheet);
      var lotSnap = erpSnapshotSheet(lotSheet);

      var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;
      var lotRows = erpReadSheet(lotSheet, ERP_SCHEMA.LoNhap).rows;
      var supRows = erpReadSheet(supSheet, ERP_SCHEMA.NguonNhap).rows;

      var prodIdx = -1;
      for (var i = 0; i < prodRows.length; i++) {
        if (String(prodRows[i].MaSP || '').trim().toUpperCase() === maSp.toUpperCase()) {
          prodIdx = i;
          break;
        }
      }
      if (prodIdx === -1) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy sản phẩm: ' + maSp);
      }

      if (idNguon) {
        var supFound = false;
        for (var s = 0; s < supRows.length; s++) {
          if (String(supRows[s].ID_Nguon || '').trim() === idNguon) {
            supFound = true;
            break;
          }
        }
        if (!supFound) {
          return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy nguồn nhập: ' + idNguon);
        }
      }

      var maLo = String(erpPickField(dto, ['maLo', 'MaLo'], '')).trim() || erpGenerateId('LO');
      for (var li = 0; li < lotRows.length; li++) {
        if (String(lotRows[li].MaLo || '').trim() === maLo) {
          return erpErr(ERP_ERROR_CODES.DUPLICATE_KEY, 'Mã lô đã tồn tại: ' + maLo);
        }
      }

      var prodRow = prodRows[prodIdx];
      var legacy = tradeComputeLegacyOpeningForSku(prodRow, lotRows);
      var giaVonThucTe = erpRound2((giaNhapDonVi * soLuongNhap + phiShipThue) / soLuongNhap);

      var newLot = {
        MaLo: maLo,
        NgayNhap: ngayNhap,
        MaSP: prodRow.MaSP,
        ID_Nguon: idNguon,
        SoLuongNhap: soLuongNhap,
        GiaNhapDonVi: erpRound2(giaNhapDonVi),
        PhiShip_Thue: erpRound2(phiShipThue),
        GiaVonThucTe: giaVonThucTe,
        TonConLai: soLuongNhap,
        GhiChu: ghiChu
      };
      lotRows.push(newLot);

      tradeSyncProductFromLots(prodRow, lotRows, legacy.qty, legacy.cost);

      try {
        erpWriteSheet(lotSheet, ERP_SCHEMA.LoNhap, lotRows);
        erpWriteSheet(prodSheet, ERP_SCHEMA.SanPham, prodRows);
        SpreadsheetApp.flush();
      } catch (writeErr) {
        try { erpRestoreSnapshot(lotSheet, lotSnap); } catch (r1) {}
        try { erpRestoreSnapshot(prodSheet, prodSnap); } catch (r2) {}
        try { SpreadsheetApp.flush(); } catch (r3) {}
        return erpErr(
          ERP_ERROR_CODES.WRITE_ROLLBACK,
          'Lỗi ghi dữ liệu nhập lô, đã khôi phục trạng thái trước giao dịch: ' +
            (writeErr && writeErr.message ? writeErr.message : String(writeErr))
        );
      }

      prodCacheInvalidate(PROD_CACHE_LIST_KEY);
      return erpOk(authFilterForRole({ lot: newLot, product: prodRow }, authRes.user.vaiTro));
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiListPurchaseLots(token, filter) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var f = filter || {};
    var maSp = String(erpPickField(f, ['maSp', 'maSP', 'MaSP'], '')).trim().toUpperCase();
    var onlyInStock = Boolean(erpPickField(f, ['onlyInStock'], false));

    var rows = erpReadSheet(erpGetSheet('LoNhap'), ERP_SCHEMA.LoNhap).rows;
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (maSp && String(r.MaSP || '').trim().toUpperCase() !== maSp) continue;
      if (onlyInStock && erpToNumber(r.TonConLai, 0) <= 0) continue;
      out.push(r);
    }

    return erpOk(authFilterForRole(out, authRes.user.vaiTro));
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function tradeCreateSalesOrderInternal(user, orderDto) {
  var dto = orderDto || {};
  var maKh = String(erpPickField(dto, ['maKh', 'maKH', 'MaKH'], '')).trim() || 'KH_LE';
  var tenKhOverride = String(erpPickField(dto, ['tenKh', 'tenKH', 'TenKH'], '')).trim();
  var ngayBan = String(erpPickField(dto, ['ngayBan', 'NgayBan'], '')).trim() || erpNowIso();
  var orderGhiChu = String(erpPickField(dto, ['ghiChu', 'GhiChu'], '')).trim();

  var rawItems = Array.isArray(dto.items) ? dto.items : [dto];
  if (rawItems.length === 0) {
    return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Đơn bán phải có ít nhất 1 sản phẩm');
  }

  var normalizedItems = [];
  for (var i = 0; i < rawItems.length; i++) {
    var it = rawItems[i] || {};
    var sku = String(erpPickField(it, ['maSp', 'maSP', 'MaSP'], '')).trim();
    var qty = Number(erpPickField(it, ['soLuong', 'SoLuong'], 0));
    var price = Number(erpPickField(it, ['giaBanThucTe', 'GiaBanThucTe'], 0));
    var disc = Number(erpPickField(it, ['giamGiaPhiSan', 'giamGia_PhiSan', 'GiamGia_PhiSan'], 0));
    var itemNote = String(erpPickField(it, ['ghiChu', 'GhiChu'], orderGhiChu)).trim();

    if (!sku) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Thiếu MaSP ở dòng hàng #' + (i + 1));
    }
    if (!isFinite(qty) || qty <= 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Số lượng bán phải lớn hơn 0');
    }
    if (!isFinite(price) || price < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Giá bán thực tế phải >= 0');
    }
    if (!isFinite(disc) || disc < 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Giảm giá / phí sàn phải >= 0');
    }

    normalizedItems.push({
      maSp: sku,
      soLuong: qty,
      giaBanThucTe: erpRound2(price),
      giamGiaPhiSan: erpRound2(disc),
      ghiChu: itemNote
    });
  }

  return erpWithScriptLock(30000, function () {
    var prodSheet = erpGetSheet('SanPham');
    var lotSheet = erpGetSheet('LoNhap');
    var custSheet = erpGetSheet('KhachHang');
    var orderSheet = erpGetSheet('DonBan');

    var prodSnap = erpSnapshotSheet(prodSheet);
    var lotSnap = erpSnapshotSheet(lotSheet);
    var orderSnap = erpSnapshotSheet(orderSheet);

    var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;
    var lotRows = erpReadSheet(lotSheet, ERP_SCHEMA.LoNhap).rows;
    var custRows = erpReadSheet(custSheet, ERP_SCHEMA.KhachHang).rows;
    var orderRows = erpReadSheet(orderSheet, ERP_SCHEMA.DonBan).rows;

    var baseOrderId = String(erpPickField(dto, ['maDon', 'MaDon'], '')).trim() || erpGenerateId('DH');
    var plannedOrderIds = [];
    for (var mId = 0; mId < normalizedItems.length; mId++) {
      var candMaDon = normalizedItems.length === 1
        ? baseOrderId
        : (baseOrderId + '-' + (mId + 1 < 10 ? '0' + (mId + 1) : String(mId + 1)));
      plannedOrderIds.push(candMaDon);
    }
    var existingOrderIdMap = {};
    for (var oi = 0; oi < orderRows.length; oi++) {
      var existingMaDon = String(orderRows[oi].MaDon || '').trim();
      if (existingMaDon) existingOrderIdMap[existingMaDon] = true;
    }
    for (var pi = 0; pi < plannedOrderIds.length; pi++) {
      if (Object.prototype.hasOwnProperty.call(existingOrderIdMap, plannedOrderIds[pi])) {
        return erpErr(ERP_ERROR_CODES.DUPLICATE_KEY, 'Mã đơn đã tồn tại: ' + plannedOrderIds[pi]);
      }
    }

    var resolvedCustomerName = tenKhOverride || 'Khách lẻ';
    var resolvedMaKh = maKh;
    if (maKh !== 'KH_LE') {
      var custRow = null;
      for (var c = 0; c < custRows.length; c++) {
        if (String(custRows[c].MaKH || '').trim() === maKh) {
          custRow = custRows[c];
          break;
        }
      }
      if (!custRow) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy khách hàng: ' + maKh);
      }
      resolvedCustomerName = String(custRow.TenKH || resolvedCustomerName);
    }

    var prodIndexByUpperSku = {};
    for (var p = 0; p < prodRows.length; p++) {
      prodIndexByUpperSku[String(prodRows[p].MaSP || '').trim().toUpperCase()] = p;
    }

    var requestedBySku = {};
    for (var k = 0; k < normalizedItems.length; k++) {
      var upperSku = normalizedItems[k].maSp.toUpperCase();
      if (!Object.prototype.hasOwnProperty.call(prodIndexByUpperSku, upperSku)) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy sản phẩm: ' + normalizedItems[k].maSp);
      }
      requestedBySku[upperSku] = (requestedBySku[upperSku] || 0) + normalizedItems[k].soLuong;
    }

    var reqSkus = Object.keys(requestedBySku);
    for (var r = 0; r < reqSkus.length; r++) {
      var pRowCheck = prodRows[prodIndexByUpperSku[reqSkus[r]]];
      var availTon = erpToNumber(pRowCheck.TonKho, 0);
      if (availTon < requestedBySku[reqSkus[r]]) {
        return erpErr(
          ERP_ERROR_CODES.INSUFFICIENT_STOCK,
          'Không đủ tồn kho cho ' + pRowCheck.MaSP + ' (tồn: ' + availTon + ', cần: ' + requestedBySku[reqSkus[r]] + ')'
        );
      }
    }

    var legacyBySku = {};
    for (var l = 0; l < reqSkus.length; l++) {
      var pRowLegacy = prodRows[prodIndexByUpperSku[reqSkus[l]]];
      legacyBySku[pRowLegacy.MaSP] = tradeComputeLegacyOpeningForSku(pRowLegacy, lotRows);
    }

    var createdOrders = [];

    for (var m = 0; m < normalizedItems.length; m++) {
      var item = normalizedItems[m];
      var prodRow = prodRows[prodIndexByUpperSku[item.maSp.toUpperCase()]];
      var canonicalSku = prodRow.MaSP;

      var candidateLots = [];
      for (var li = 0; li < lotRows.length; li++) {
        if (String(lotRows[li].MaSP || '').trim() === canonicalSku &&
            erpToNumber(lotRows[li].TonConLai, 0) > 0) {
          candidateLots.push({ lot: lotRows[li], rowIndex: li });
        }
      }
      candidateLots.sort(function (a, b) {
        var tA = erpParseDateMs(a.lot.NgayNhap);
        var tB = erpParseDateMs(b.lot.NgayNhap);
        if (tA !== tB) return tA - tB;
        return a.rowIndex - b.rowIndex;
      });

      var remaining = item.soLuong;
      var totalCogs = 0;
      var consumedLots = [];

      for (var ci = 0; ci < candidateLots.length && remaining > 0; ci++) {
        var lotRef = candidateLots[ci].lot;
        var lotAvail = erpToNumber(lotRef.TonConLai, 0);
        var take = Math.min(remaining, lotAvail);
        var unitCost = erpToNumber(lotRef.GiaVonThucTe, 0);

        lotRef.TonConLai = lotAvail - take;
        remaining -= take;
        totalCogs += take * unitCost;
        consumedLots.push({
          maLo: String(lotRef.MaLo),
          soLuong: take,
          giaVon: unitCost
        });
      }

      if (remaining > 0) {
        var leg = legacyBySku[canonicalSku];
        var legTake = Math.min(remaining, leg.qty);
        if (legTake > 0) {
          leg.qty -= legTake;
          remaining -= legTake;
          totalCogs += legTake * leg.cost;
          consumedLots.push({
            maLo: 'LEGACY_OPENING',
            soLuong: legTake,
            giaVon: leg.cost
          });
        }
      }

      if (remaining > 0) {
        return erpErr(ERP_ERROR_CODES.INSUFFICIENT_STOCK, 'Không đủ tồn kho lô hàng cho ' + canonicalSku);
      }

      var giaVonApDung = erpRound2(totalCogs / item.soLuong);
      var doanhThuThuan = (item.giaBanThucTe - item.giamGiaPhiSan) * item.soLuong;
      var loiNhuan = erpRound2((item.giaBanThucTe - item.giamGiaPhiSan - giaVonApDung) * item.soLuong);
      var bienLoiNhuan = doanhThuThuan <= 0 ? 0 : erpRound2((loiNhuan / doanhThuThuan) * 100);

      var maDon = plannedOrderIds[m];

      var newOrder = {
        MaDon: maDon,
        NgayBan: ngayBan,
        MaKH: resolvedMaKh,
        TenKH: resolvedCustomerName,
        MaSP: canonicalSku,
        SoLuong: item.soLuong,
        GiaBanThucTe: item.giaBanThucTe,
        GiamGia_PhiSan: item.giamGiaPhiSan,
        GiaVonApDung: giaVonApDung,
        LoiNhuan: loiNhuan,
        'BienLoiNhuan_%': bienLoiNhuan,
        NguoiTao: user.email,
        TrangThaiDon: 'HoanThanh',
        ChiTietLo: JSON.stringify(consumedLots),
        GhiChu: item.ghiChu
      };

      orderRows.push(newOrder);
      createdOrders.push(newOrder);
    }

    for (var sIdx = 0; sIdx < reqSkus.length; sIdx++) {
      var affectedProd = prodRows[prodIndexByUpperSku[reqSkus[sIdx]]];
      var legState = legacyBySku[affectedProd.MaSP];
      tradeSyncProductFromLots(affectedProd, lotRows, legState.qty, legState.cost);
    }

    try {
      erpWriteSheet(lotSheet, ERP_SCHEMA.LoNhap, lotRows);
      erpWriteSheet(prodSheet, ERP_SCHEMA.SanPham, prodRows);
      erpWriteSheet(orderSheet, ERP_SCHEMA.DonBan, orderRows);
      SpreadsheetApp.flush();
    } catch (writeErr) {
      try { erpRestoreSnapshot(lotSheet, lotSnap); } catch (r1) {}
      try { erpRestoreSnapshot(prodSheet, prodSnap); } catch (r2) {}
      try { erpRestoreSnapshot(orderSheet, orderSnap); } catch (r3) {}
      try { SpreadsheetApp.flush(); } catch (r4) {}
      return erpErr(
        ERP_ERROR_CODES.WRITE_ROLLBACK,
        'Lỗi ghi đơn bán hàng, đã khôi phục tồn kho: ' +
          (writeErr && writeErr.message ? writeErr.message : String(writeErr))
      );
    }

    prodCacheInvalidate(PROD_CACHE_LIST_KEY);
    return erpOk(authFilterForRole({ order: createdOrders[0], orders: createdOrders }, user.vaiTro));
  });
}

function apiCreateSalesOrder(token, orderDto) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;
    return tradeCreateSalesOrderInternal(authRes.user, orderDto);
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiCancelSalesOrder(token, maDon) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var cleanId = String(maDon || '').trim();
    if (!cleanId) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Thiếu mã đơn bán (MaDon)');
    }

    return erpWithScriptLock(30000, function () {
      var orderSheet = erpGetSheet('DonBan');
      var lotSheet = erpGetSheet('LoNhap');
      var prodSheet = erpGetSheet('SanPham');

      var orderSnap = erpSnapshotSheet(orderSheet);
      var lotSnap = erpSnapshotSheet(lotSheet);
      var prodSnap = erpSnapshotSheet(prodSheet);

      var orderRows = erpReadSheet(orderSheet, ERP_SCHEMA.DonBan).rows;
      var lotRows = erpReadSheet(lotSheet, ERP_SCHEMA.LoNhap).rows;
      var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;

      var orderIdx = -1;
      for (var i = 0; i < orderRows.length; i++) {
        if (String(orderRows[i].MaDon || '').trim() === cleanId) {
          orderIdx = i;
          break;
        }
      }
      if (orderIdx === -1) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy đơn bán: ' + cleanId);
      }

      var targetOrder = orderRows[orderIdx];
      if (String(targetOrder.TrangThaiDon || 'HoanThanh').trim() === 'DaHuy') {
        return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Đơn bán đã được hủy trước đó: ' + cleanId);
      }

      var prodRow = null;
      for (var p = 0; p < prodRows.length; p++) {
        if (String(prodRows[p].MaSP || '').trim() === String(targetOrder.MaSP || '').trim()) {
          prodRow = prodRows[p];
          break;
        }
      }

      var legacyState = prodRow ? tradeComputeLegacyOpeningForSku(prodRow, lotRows) : { qty: 0, cost: 0 };

      var chiTiet = [];
      try {
        if (targetOrder.ChiTietLo) {
          chiTiet = JSON.parse(String(targetOrder.ChiTietLo));
        }
      } catch (ignoreParse) {
        chiTiet = [];
      }

      if (Array.isArray(chiTiet) && chiTiet.length > 0) {
        for (var k = 0; k < chiTiet.length; k++) {
          var part = chiTiet[k];
          var restoreQty = erpToNumber(part.soLuong, 0);
          if (restoreQty <= 0) continue;
          if (part.maLo === 'LEGACY_OPENING') {
            legacyState.qty += restoreQty;
            if (legacyState.cost <= 0) legacyState.cost = erpToNumber(part.giaVon, 0);
          } else {
            for (var li = 0; li < lotRows.length; li++) {
              if (String(lotRows[li].MaLo || '').trim() === String(part.maLo || '').trim()) {
                lotRows[li].TonConLai = erpToNumber(lotRows[li].TonConLai, 0) + restoreQty;
                break;
              }
            }
          }
        }
      } else if (prodRow) {
        legacyState.qty += erpToNumber(targetOrder.SoLuong, 0);
        if (legacyState.cost <= 0) legacyState.cost = erpToNumber(targetOrder.GiaVonApDung, 0);
      }

      targetOrder.TrangThaiDon = 'DaHuy';
      if (prodRow) {
        tradeSyncProductFromLots(prodRow, lotRows, legacyState.qty, legacyState.cost);
      }

      try {
        erpWriteSheet(lotSheet, ERP_SCHEMA.LoNhap, lotRows);
        erpWriteSheet(prodSheet, ERP_SCHEMA.SanPham, prodRows);
        erpWriteSheet(orderSheet, ERP_SCHEMA.DonBan, orderRows);
        SpreadsheetApp.flush();
      } catch (writeErr) {
        try { erpRestoreSnapshot(lotSheet, lotSnap); } catch (r1) {}
        try { erpRestoreSnapshot(prodSheet, prodSnap); } catch (r2) {}
        try { erpRestoreSnapshot(orderSheet, orderSnap); } catch (r3) {}
        try { SpreadsheetApp.flush(); } catch (r4) {}
        return erpErr(
          ERP_ERROR_CODES.WRITE_ROLLBACK,
          'Lỗi hủy đơn hàng, đã khôi phục dữ liệu: ' +
            (writeErr && writeErr.message ? writeErr.message : String(writeErr))
        );
      }

      prodCacheInvalidate(PROD_CACHE_LIST_KEY);
      return erpOk(authFilterForRole({ order: targetOrder, product: prodRow }, authRes.user.vaiTro));
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiListSalesOrders(token, filter) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var f = filter || {};
    var maSp = String(erpPickField(f, ['maSp', 'maSP', 'MaSP'], '')).trim().toUpperCase();
    var maKh = String(erpPickField(f, ['maKh', 'maKH', 'MaKH'], '')).trim();
    var trangThaiDon = String(erpPickField(f, ['trangThaiDon', 'TrangThaiDon'], '')).trim();

    var rows = erpReadSheet(erpGetSheet('DonBan'), ERP_SCHEMA.DonBan).rows;
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (maSp && String(r.MaSP || '').trim().toUpperCase() !== maSp) continue;
      if (maKh && String(r.MaKH || '').trim() !== maKh) continue;
      if (trangThaiDon && String(r.TrangThaiDon || 'HoanThanh').trim() !== trangThaiDon) continue;
      out.push(r);
    }

    return erpOk(authFilterForRole(out, authRes.user.vaiTro));
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiSaveCustomer(token, customerDto) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var dto = customerDto || {};
    var maKh = String(erpPickField(dto, ['maKh', 'maKH', 'MaKH'], '')).trim();
    var tenKh = String(erpPickField(dto, ['tenKh', 'tenKH', 'TenKH'], '')).trim();
    var rawPhone = erpPickField(dto, ['soDienThoai', 'SoDienThoai', 'phone'], '');
    var phone = erpNormalizePhone(rawPhone);
    var nhomKh = String(erpPickField(dto, ['nhomKh', 'nhomKH', 'NhomKH'], 'Lẻ')).trim() || 'Lẻ';
    var ghiChu = String(erpPickField(dto, ['ghiChu', 'GhiChu'], '')).trim();

    if (!tenKh) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Tên khách hàng không được để trống');
    }
    if (!phone || !/^\d{9,11}$/.test(phone)) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Số điện thoại không hợp lệ (cần 9–11 chữ số)');
    }

    return erpWithScriptLock(30000, function () {
      var sheet = erpGetSheet('KhachHang');
      var rows = erpReadSheet(sheet, ERP_SCHEMA.KhachHang).rows;
      var existingIdx = -1;

      for (var i = 0; i < rows.length; i++) {
        var rowMaKh = String(rows[i].MaKH || '').trim();
        var rowPhone = erpNormalizePhone(rows[i].SoDienThoai);
        if (maKh && rowMaKh === maKh) {
          existingIdx = i;
        } else if (rowPhone && rowPhone === phone) {
          return erpErr(ERP_ERROR_CODES.DUPLICATE_KEY, 'Số điện thoại đã tồn tại ở khách hàng ' + rowMaKh);
        }
      }

      var savedRow = {
        MaKH: existingIdx !== -1 ? rows[existingIdx].MaKH : (maKh || erpGenerateId('KH')),
        TenKH: tenKh,
        SoDienThoai: phone,
        NhomKH: nhomKh,
        GhiChu: ghiChu
      };

      if (existingIdx !== -1) {
        rows[existingIdx] = savedRow;
      } else {
        rows.push(savedRow);
      }

      erpWriteSheet(sheet, ERP_SCHEMA.KhachHang, rows);
      return erpOk(savedRow);
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiListCustomers(token, query) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var q = query || {};
    var search = String(erpPickField(q, ['search', 'q'], '')).trim().toLowerCase();
    var nhomKh = String(erpPickField(q, ['nhomKh', 'nhomKH', 'NhomKH'], '')).trim();

    var custRows = erpReadSheet(erpGetSheet('KhachHang'), ERP_SCHEMA.KhachHang).rows;
    var orderRows = erpReadSheet(erpGetSheet('DonBan'), ERP_SCHEMA.DonBan).rows;

    var statsByKh = {};
    for (var o = 0; o < orderRows.length; o++) {
      var ord = orderRows[o];
      if (String(ord.TrangThaiDon || 'HoanThanh').trim() === 'DaHuy') continue;
      var cid = String(ord.MaKH || '').trim();
      if (!cid) continue;
      if (!statsByKh[cid]) statsByKh[cid] = { soDon: 0, tongChiTieu: 0 };
      statsByKh[cid].soDon += 1;
      var net = (erpToNumber(ord.GiaBanThucTe, 0) - erpToNumber(ord.GiamGia_PhiSan, 0)) * erpToNumber(ord.SoLuong, 0);
      statsByKh[cid].tongChiTieu = erpRound2(statsByKh[cid].tongChiTieu + net);
    }

    var out = [];
    for (var i = 0; i < custRows.length; i++) {
      var c = custRows[i];
      var phoneStr = erpNormalizePhone(c.SoDienThoai) || String(c.SoDienThoai || '');
      if (nhomKh && String(c.NhomKH || '').trim() !== nhomKh) continue;
      if (search) {
        var hay = (c.MaKH + ' ' + c.TenKH + ' ' + phoneStr + ' ' + c.NhomKH).toLowerCase();
        if (hay.indexOf(search) === -1) continue;
      }
      var st = statsByKh[String(c.MaKH || '').trim()] || { soDon: 0, tongChiTieu: 0 };
      out.push({
        MaKH: String(c.MaKH || ''),
        TenKH: String(c.TenKH || ''),
        SoDienThoai: phoneStr,
        NhomKH: String(c.NhomKH || ''),
        GhiChu: String(c.GhiChu || ''),
        soDon: st.soDon,
        tongChiTieu: st.tongChiTieu
      });
    }

    return erpOk(out);
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}
