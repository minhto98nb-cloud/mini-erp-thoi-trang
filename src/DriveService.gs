/**
 * DriveService.gs — Private Drive Storage (/ERP_ThoiTrang/[MaSP]/), Orphan Cleanup, Lazy Batch Base64
 */

var DRIVE_ROOT_NAME = 'ERP_ThoiTrang';
var DRIVE_ARCHIVE_FOLDER_NAME = '_Archive';
var DRIVE_ROOT_PROP_KEY = 'ERP_ROOT_FOLDER_ID';
var DRIVE_ALLOWED_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
var DRIVE_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
var DRIVE_MAX_BATCH_SIZE = 8;

function driveIsFolderActive(folder) {
  if (!folder) return false;
  if (typeof folder.isTrashed === 'function' && folder.isTrashed()) {
    return false;
  }
  return true;
}

function driveGetCachedFolder(cacheKey, propKey) {
  var folderId = '';
  try {
    folderId = CacheService.getScriptCache().get(cacheKey) || '';
  } catch (e1) {}
  if (!folderId && propKey) {
    try {
      folderId = PropertiesService.getScriptProperties().getProperty(propKey) || '';
    } catch (e2) {}
  }
  if (!folderId) return null;
  try {
    var folder = DriveApp.getFolderById(folderId);
    if (driveIsFolderActive(folder)) return folder;
  } catch (e3) {}
  return null;
}

function driveSaveFolderCache(cacheKey, propKey, folderId) {
  try {
    CacheService.getScriptCache().put(cacheKey, folderId, 21600);
  } catch (e1) {}
  if (propKey) {
    try {
      PropertiesService.getScriptProperties().setProperty(propKey, folderId);
    } catch (e2) {}
  }
}

function driveFindOrCreateChildFolder(parentFolder, childName) {
  var iter = parentFolder.getFoldersByName(childName);
  while (iter.hasNext()) {
    var candidate = iter.next();
    if (driveIsFolderActive(candidate)) {
      return candidate;
    }
  }
  return parentFolder.createFolder(childName);
}

function driveGetOrCreateRootFolder() {
  var cached = driveGetCachedFolder('ERP_ROOT_DIR', DRIVE_ROOT_PROP_KEY);
  if (cached) return cached;

  var lock = LockService.getScriptLock();
  var alreadyLocked = typeof lock.hasLock === 'function' && lock.hasLock();
  if (!alreadyLocked) lock.waitLock(10000);
  try {
    var doubleChecked = driveGetCachedFolder('ERP_ROOT_DIR', DRIVE_ROOT_PROP_KEY);
    if (doubleChecked) return doubleChecked;

    var rootParent = DriveApp.getRootFolder();
    var rootFolder = driveFindOrCreateChildFolder(rootParent, DRIVE_ROOT_NAME);
    driveSaveFolderCache('ERP_ROOT_DIR', DRIVE_ROOT_PROP_KEY, rootFolder.getId());
    return rootFolder;
  } finally {
    if (!alreadyLocked) lock.releaseLock();
  }
}

function driveGetOrCreateProductFolder(maSp) {
  var cleanSku = String(maSp || '').trim();
  var cacheKey = 'ERP_DIR_' + cleanSku;
  var cached = driveGetCachedFolder(cacheKey, null);
  if (cached) return cached;

  var rootFolder = driveGetOrCreateRootFolder();
  var lock = LockService.getScriptLock();
  var alreadyLocked = typeof lock.hasLock === 'function' && lock.hasLock();
  if (!alreadyLocked) lock.waitLock(10000);
  try {
    var doubleChecked = driveGetCachedFolder(cacheKey, null);
    if (doubleChecked) return doubleChecked;

    var prodFolder = driveFindOrCreateChildFolder(rootFolder, cleanSku);
    driveSaveFolderCache(cacheKey, null, prodFolder.getId());
    return prodFolder;
  } finally {
    if (!alreadyLocked) lock.releaseLock();
  }
}

function driveGetOrCreateArchiveFolder() {
  var cacheKey = 'ERP_DIR_' + DRIVE_ARCHIVE_FOLDER_NAME;
  var cached = driveGetCachedFolder(cacheKey, null);
  if (cached) return cached;

  var rootFolder = driveGetOrCreateRootFolder();
  var lock = LockService.getScriptLock();
  var alreadyLocked = typeof lock.hasLock === 'function' && lock.hasLock();
  if (!alreadyLocked) lock.waitLock(10000);
  try {
    var doubleChecked = driveGetCachedFolder(cacheKey, null);
    if (doubleChecked) return doubleChecked;

    var archFolder = driveFindOrCreateChildFolder(rootFolder, DRIVE_ARCHIVE_FOLDER_NAME);
    driveSaveFolderCache(cacheKey, null, archFolder.getId());
    return archFolder;
  } finally {
    if (!alreadyLocked) lock.releaseLock();
  }
}

function driveMimeToExt(mimeType) {
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/gif') return 'gif';
  return 'jpg';
}

function apiUploadProductImage(token, imageDto) {
  var createdFile = null;
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var dto = imageDto || {};
    var maSp = String(erpPickField(dto, ['maSp', 'maSP', 'MaSP'], '')).trim();
    var rawBase64 = String(erpPickField(dto, ['base64Data', 'dataUrl', 'base64'], '')).trim();
    var mimeType = String(erpPickField(dto, ['mimeType', 'contentType'], '')).trim().toLowerCase();
    var loaiAnh = String(erpPickField(dto, ['loaiAnh', 'LoaiAnh'], 'MauMac')).trim() || 'MauMac';
    var thuTu = erpToNumber(erpPickField(dto, ['thuTu', 'ThuTu'], 1), 1);
    var setAsPrimary = Boolean(erpPickField(dto, ['setAsPrimary'], false));

    if (!maSp) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã sản phẩm (MaSP) không được để trống');
    }

    var dataPrefixMatch = /^data:([^;]+);base64,(.*)$/i.exec(rawBase64);
    if (dataPrefixMatch) {
      if (!mimeType) mimeType = String(dataPrefixMatch[1] || '').trim().toLowerCase();
      rawBase64 = String(dataPrefixMatch[2] || '').trim();
    }

    if (DRIVE_ALLOWED_MIMES.indexOf(mimeType) === -1) {
      return erpErr(
        ERP_ERROR_CODES.VALIDATION_ERROR,
        'Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPEG, PNG, WebP, GIF)'
      );
    }

    if (!rawBase64) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Dữ liệu ảnh base64 không được để trống');
    }

    var prodSheetPre = erpGetSheet('SanPham');
    var prodRowsPre = erpReadSheet(prodSheetPre, ERP_SCHEMA.SanPham).rows;
    var matchedSku = '';
    for (var p = 0; p < prodRowsPre.length; p++) {
      if (String(prodRowsPre[p].MaSP || '').trim().toUpperCase() === maSp.toUpperCase()) {
        matchedSku = String(prodRowsPre[p].MaSP).trim();
        break;
      }
    }
    if (!matchedSku) {
      return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy sản phẩm: ' + maSp);
    }

    var decodedBytes;
    try {
      decodedBytes = Utilities.base64Decode(rawBase64);
    } catch (decodeErr) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Chuỗi ảnh Base64 không hợp lệ');
    }

    if (!decodedBytes || decodedBytes.length === 0) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Tệp ảnh rỗng');
    }
    if (decodedBytes.length > DRIVE_MAX_IMAGE_BYTES) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Kích thước ảnh vượt quá giới hạn 5 MB');
    }

    var fileName = matchedSku + '_' + Date.now() + '.' + driveMimeToExt(mimeType);
    var blob = Utilities.newBlob(decodedBytes, mimeType, fileName);

    var folder = driveGetOrCreateProductFolder(matchedSku);
    createdFile = folder.createFile(blob);
    var fileId = createdFile.getId();

    var lockRes = erpWithScriptLock(15000, function () {
      var prodSheet = erpGetSheet('SanPham');
      var imgSheet = erpGetSheet('HinhAnh');
      var prodSnap = erpSnapshotSheet(prodSheet);
      var imgSnap = erpSnapshotSheet(imgSheet);

      try {
        var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;
        var imgRows = erpReadSheet(imgSheet, ERP_SCHEMA.HinhAnh).rows;

        var prodIdx = -1;
        for (var i = 0; i < prodRows.length; i++) {
          if (String(prodRows[i].MaSP || '').trim() === matchedSku) {
            prodIdx = i;
            break;
          }
        }
        if (prodIdx === -1) {
          throw new Error('Sản phẩm không còn tồn tại: ' + matchedSku);
        }

        var newImgRow = {
          ID_Anh: erpGenerateId('IMG'),
          MaSP: matchedSku,
          LoaiAnh: loaiAnh,
          FileID: fileId,
          ThuTu: thuTu,
          NgayThem: erpNowIso()
        };
        imgRows.push(newImgRow);
        erpWriteSheet(imgSheet, ERP_SCHEMA.HinhAnh, imgRows);

        var updatedPrimary = false;
        if (setAsPrimary || !String(prodRows[prodIdx].AnhDaiDien_ID || '').trim()) {
          prodRows[prodIdx].AnhDaiDien_ID = fileId;
          prodRows[prodIdx].CapNhat = erpNowIso();
          erpWriteSheet(prodSheet, ERP_SCHEMA.SanPham, prodRows);
          updatedPrimary = true;
        }

        prodCacheInvalidate(PROD_CACHE_LIST_KEY);
        return erpOk({
          image: newImgRow,
          fileId: fileId,
          isPrimary: updatedPrimary
        });
      } catch (writeErr) {
        try { erpRestoreSnapshot(imgSheet, imgSnap); } catch (r1) {}
        try { erpRestoreSnapshot(prodSheet, prodSnap); } catch (r2) {}
        try { SpreadsheetApp.flush(); } catch (r3) {}
        return erpErr(
          ERP_ERROR_CODES.WRITE_ROLLBACK,
          'Lỗi ghi bảng HinhAnh, đã khôi phục dữ liệu: ' + (writeErr && writeErr.message ? writeErr.message : String(writeErr))
        );
      }
    });

    if (!lockRes.ok && createdFile) {
      try { createdFile.setTrashed(true); } catch (trashErr) {}
    }

    return lockRes;
  } catch (err) {
    if (createdFile) {
      try { createdFile.setTrashed(true); } catch (trashErr2) {}
    }
    return erpErr(ERP_ERROR_CODES.DRIVE_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiDeleteProductImage(token, idAnh) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var cleanId = String(idAnh || '').trim();
    if (!cleanId) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Thiếu ID_Anh cần xóa');
    }

    var lockRes = erpWithScriptLock(15000, function () {
      var imgSheet = erpGetSheet('HinhAnh');
      var prodSheet = erpGetSheet('SanPham');
      var imgSnap = erpSnapshotSheet(imgSheet);
      var prodSnap = erpSnapshotSheet(prodSheet);

      try {
        var imgRows = erpReadSheet(imgSheet, ERP_SCHEMA.HinhAnh).rows;
        var prodRows = erpReadSheet(prodSheet, ERP_SCHEMA.SanPham).rows;

        var targetIdx = -1;
        for (var i = 0; i < imgRows.length; i++) {
          if (String(imgRows[i].ID_Anh || '').trim() === cleanId) {
            targetIdx = i;
            break;
          }
        }
        if (targetIdx === -1) {
          return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy hình ảnh: ' + cleanId);
        }

        var removed = imgRows.splice(targetIdx, 1)[0];
        var maSp = String(removed.MaSP || '').trim();
        var deletedFileId = String(removed.FileID || '').trim();

        erpWriteSheet(imgSheet, ERP_SCHEMA.HinhAnh, imgRows);

        var nextPrimaryId = null;
        for (var p = 0; p < prodRows.length; p++) {
          if (String(prodRows[p].MaSP || '').trim() === maSp &&
              String(prodRows[p].AnhDaiDien_ID || '').trim() === deletedFileId) {
            var candidates = [];
            for (var c = 0; c < imgRows.length; c++) {
              if (String(imgRows[c].MaSP || '').trim() === maSp) {
                candidates.push(imgRows[c]);
              }
            }
            candidates.sort(function (a, b) {
              return erpToNumber(a.ThuTu, 9999) - erpToNumber(b.ThuTu, 9999);
            });
            nextPrimaryId = candidates.length > 0 ? String(candidates[0].FileID || '') : '';
            prodRows[p].AnhDaiDien_ID = nextPrimaryId;
            prodRows[p].CapNhat = erpNowIso();
            erpWriteSheet(prodSheet, ERP_SCHEMA.SanPham, prodRows);
            break;
          }
        }

        prodCacheInvalidate(PROD_CACHE_LIST_KEY);
        return erpOk({
          deletedId: cleanId,
          fileId: deletedFileId,
          maSp: maSp,
          nextPrimaryFileId: nextPrimaryId
        });
      } catch (writeErr) {
        try { erpRestoreSnapshot(imgSheet, imgSnap); } catch (r1) {}
        try { erpRestoreSnapshot(prodSheet, prodSnap); } catch (r2) {}
        try { SpreadsheetApp.flush(); } catch (r3) {}
        return erpErr(
          ERP_ERROR_CODES.WRITE_ROLLBACK,
          'Lỗi xóa hình ảnh, đã khôi phục dữ liệu: ' + (writeErr && writeErr.message ? writeErr.message : String(writeErr))
        );
      }
    });

    if (lockRes.ok && lockRes.data && lockRes.data.fileId) {
      try {
        var file = DriveApp.getFileById(lockRes.data.fileId);
        if (file) file.setTrashed(true);
      } catch (ignoreTrashErr) {}
    }

    return lockRes;
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.DRIVE_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiGetProductImages(token, maSp) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    var cleanSku = String(maSp || '').trim().toUpperCase();
    var rows = erpReadSheet(erpGetSheet('HinhAnh'), ERP_SCHEMA.HinhAnh).rows;
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      if (cleanSku && String(rows[i].MaSP || '').trim().toUpperCase() !== cleanSku) {
        continue;
      }
      out.push(rows[i]);
    }
    out.sort(function (a, b) {
      return erpToNumber(a.ThuTu, 9999) - erpToNumber(b.ThuTu, 9999);
    });
    return erpOk(out);
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiGetImagesBatch(token, fileIds) {
  try {
    var authRes = authRequireRole(token, ['Admin', 'NhanVien']);
    if (!authRes.ok) return authRes;

    if (!Array.isArray(fileIds)) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'fileIds phải là một mảng');
    }
    if (fileIds.length > DRIVE_MAX_BATCH_SIZE) {
      return erpErr(
        ERP_ERROR_CODES.VALIDATION_ERROR,
        'Mỗi lượt chỉ tải tối đa ' + DRIVE_MAX_BATCH_SIZE + ' ảnh'
      );
    }

    var result = {};
    for (var i = 0; i < fileIds.length; i++) {
      var fid = String(fileIds[i] || '').trim();
      if (!fid) continue;
      try {
        var file = DriveApp.getFileById(fid);
        if (!file || (typeof file.isTrashed === 'function' && file.isTrashed())) {
          result[fid] = null;
          continue;
        }
        var blob = file.getBlob();
        var mime = (blob && typeof blob.getContentType === 'function' && blob.getContentType()) ||
                   (typeof file.getMimeType === 'function' && file.getMimeType()) ||
                   'image/jpeg';
        var b64 = Utilities.base64Encode(blob.getBytes());
        result[fid] = 'data:' + mime + ';base64,' + b64;
      } catch (e) {
        result[fid] = null;
      }
    }

    return erpOk(result);
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.DRIVE_ERROR, err && err.message ? err.message : String(err));
  }
}
