/**
 * ArchiveService.gs — Admin-Only Yearly Archiving of Settled DonBan & LoNhap (TonConLai == 0)
 */

function archFindSpreadsheetInFolder(folder, name) {
  var iter = folder.getFilesByName(name);
  while (iter.hasNext()) {
    var f = iter.next();
    if (typeof f.isTrashed === 'function' && f.isTrashed()) continue;
    return f;
  }
  return null;
}

function archAppendRowsToArchiveSheet(archiveSs, sheetName, headers, newRows, idField) {
  if (!newRows || newRows.length === 0) return;
  var sheet = archiveSs.getSheetByName(sheetName);
  if (!sheet) {
    sheet = archiveSs.insertSheet(sheetName);
  }
  var existingRows = [];
  if (sheet.getLastRow() >= 1) {
    existingRows = erpReadSheet(sheet, headers).rows;
  }
  var keyField = idField || headers[0];
  var seen = {};
  for (var i = 0; i < existingRows.length; i++) {
    var existingId = String(existingRows[i][keyField] || '').trim();
    if (existingId) {
      seen[existingId] = true;
    }
  }
  var merged = existingRows.slice();
  for (var j = 0; j < newRows.length; j++) {
    var row = newRows[j];
    var rowId = String(row[keyField] || '').trim();
    if (rowId && Object.prototype.hasOwnProperty.call(seen, rowId)) {
      continue;
    }
    if (rowId) {
      seen[rowId] = true;
    }
    merged.push(row);
  }
  erpWriteSheet(sheet, headers, merged);
}

function archBuildUrls(ssId) {
  return {
    archiveSpreadsheetId: ssId,
    archiveUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/edit',
    exportXlsxUrl: 'https://docs.google.com/spreadsheets/d/' + ssId + '/export?format=xlsx'
  };
}

function apiArchiveYear(token, year) {
  try {
    var authRes = authRequireRole(token, ['Admin']);
    if (!authRes.ok) return authRes;

    var yearStr = String(year || '').trim();
    if (!/^\d{4}$/.test(yearStr)) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Năm lưu trữ phải là 4 chữ số (ví dụ: 2025)');
    }
    var yearNum = Number(yearStr);

    return erpWithScriptLock(30000, function () {
      var orderSheet = erpGetSheet('DonBan');
      var lotSheet = erpGetSheet('LoNhap');

      var orderSnap = erpSnapshotSheet(orderSheet);
      var lotSnap = erpSnapshotSheet(lotSheet);

      var orderRows = erpReadSheet(orderSheet, ERP_SCHEMA.DonBan).rows;
      var lotRows = erpReadSheet(lotSheet, ERP_SCHEMA.LoNhap).rows;

      var archivedOrders = [];
      var keptOrders = [];
      for (var i = 0; i < orderRows.length; i++) {
        var o = orderRows[i];
        if (erpExtractYear(o.NgayBan) === yearStr) {
          archivedOrders.push(o);
        } else {
          keptOrders.push(o);
        }
      }

      var protectedLotIds = {};
      for (var ko = 0; ko < keptOrders.length; ko++) {
        var keptOrd = keptOrders[ko];
        var status = String(keptOrd.TrangThaiDon || 'HoanThanh').trim();
        if (status !== 'HoanThanh' || !keptOrd.ChiTietLo) continue;
        try {
          var lotParts = JSON.parse(String(keptOrd.ChiTietLo));
          if (Array.isArray(lotParts)) {
            for (var lp = 0; lp < lotParts.length; lp++) {
              var refMaLo = lotParts[lp] && lotParts[lp].maLo ? String(lotParts[lp].maLo).trim() : '';
              if (refMaLo && refMaLo !== 'LEGACY_OPENING') {
                protectedLotIds[refMaLo] = true;
              }
            }
          }
        } catch (ignoreParseChiTiet) {}
      }

      var archivedLots = [];
      var keptLots = [];
      for (var j = 0; j < lotRows.length; j++) {
        var l = lotRows[j];
        var lotYear = erpExtractYear(l.NgayNhap);
        var rem = erpToNumber(l.TonConLai, 0);
        var maLo = String(l.MaLo || '').trim();
        var isProtected = maLo && Object.prototype.hasOwnProperty.call(protectedLotIds, maLo);
        if (lotYear === yearStr && rem === 0 && !isProtected) {
          archivedLots.push(l);
        } else {
          keptLots.push(l);
        }
      }

      if (archivedOrders.length === 0 && archivedLots.length === 0) {
        return erpOk({
          year: yearNum,
          archivedOrders: 0,
          archivedLots: 0,
          archiveSpreadsheetId: null,
          archiveUrl: null,
          exportXlsxUrl: null
        });
      }

      var archiveName = 'Archive_ERP_' + yearStr;
      var archiveFolder = driveGetOrCreateArchiveFolder();
      var existingFile = archFindSpreadsheetInFolder(archiveFolder, archiveName);
      var archiveSs;

      if (existingFile) {
        archiveSs = SpreadsheetApp.openById(existingFile.getId());
      } else {
        archiveSs = SpreadsheetApp.create(archiveName);
        try {
          var createdDriveFile = DriveApp.getFileById(archiveSs.getId());
          if (createdDriveFile && typeof createdDriveFile.moveTo === 'function') {
            createdDriveFile.moveTo(archiveFolder);
          }
        } catch (ignoreMoveErr) {}
      }

      archAppendRowsToArchiveSheet(archiveSs, 'DonBan', ERP_SCHEMA.DonBan, archivedOrders, 'MaDon');
      archAppendRowsToArchiveSheet(archiveSs, 'LoNhap', ERP_SCHEMA.LoNhap, archivedLots, 'MaLo');

      try {
        var defaultSheet = archiveSs.getSheetByName('Sheet1');
        if (defaultSheet &&
            defaultSheet.getLastRow() === 0 &&
            typeof archiveSs.getSheets === 'function' &&
            archiveSs.getSheets().length > 1 &&
            typeof archiveSs.deleteSheet === 'function') {
          archiveSs.deleteSheet(defaultSheet);
        }
      } catch (ignoreDelSheet1) {}

      try {
        erpWriteSheet(orderSheet, ERP_SCHEMA.DonBan, keptOrders);
        erpWriteSheet(lotSheet, ERP_SCHEMA.LoNhap, keptLots);
        SpreadsheetApp.flush();
      } catch (writeErr) {
        try { erpRestoreSnapshot(orderSheet, orderSnap); } catch (r1) {}
        try { erpRestoreSnapshot(lotSheet, lotSnap); } catch (r2) {}
        try { SpreadsheetApp.flush(); } catch (r3) {}
        return erpErr(
          ERP_ERROR_CODES.WRITE_ROLLBACK,
          'Lỗi cập nhật bảng chính khi lưu trữ năm ' + yearStr + ', đã khôi phục dữ liệu: ' +
            (writeErr && writeErr.message ? writeErr.message : String(writeErr))
        );
      }

      prodCacheInvalidate(PROD_CACHE_LIST_KEY);
      var urls = archBuildUrls(archiveSs.getId());
      return erpOk({
        year: yearNum,
        archivedOrders: archivedOrders.length,
        archivedLots: archivedLots.length,
        archiveSpreadsheetId: urls.archiveSpreadsheetId,
        archiveUrl: urls.archiveUrl,
        exportXlsxUrl: urls.exportXlsxUrl
      });
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiGetArchiveExportUrl(token, year) {
  try {
    var authRes = authRequireRole(token, ['Admin']);
    if (!authRes.ok) return authRes;

    var yearStr = String(year || '').trim();
    if (!/^\d{4}$/.test(yearStr)) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Năm lưu trữ phải là 4 chữ số');
    }

    var archiveFolder = driveGetOrCreateArchiveFolder();
    var archiveName = 'Archive_ERP_' + yearStr;
    var existingFile = archFindSpreadsheetInFolder(archiveFolder, archiveName);
    if (!existingFile) {
      return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Chưa có tệp lưu trữ cho năm ' + yearStr);
    }

    var urls = archBuildUrls(existingFile.getId());
    return erpOk({
      year: Number(yearStr),
      archiveSpreadsheetId: urls.archiveSpreadsheetId,
      archiveUrl: urls.archiveUrl,
      exportXlsxUrl: urls.exportXlsxUrl
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}
