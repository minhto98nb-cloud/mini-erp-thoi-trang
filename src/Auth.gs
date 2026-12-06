/**
 * Auth.gs — Hybrid Authentication (Email+PIN Token + Session SSO), RBAC & User Management
 */

var AUTH_DEFAULT_SALT = 'MINI_ERP_THOI_TRANG_SALT_V1';
var AUTH_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
var AUTH_CACHE_TTL_SEC = 21600;
var AUTH_SESS_PREFIX = 'ERP_SESS_';
var AUTH_PRUNE_THRESHOLD = 50;

var AUTH_ALWAYS_STRIP = ['PinHash'];
var AUTH_STAFF_STRIP = [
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
];

function authBytesToHex(bytes) {
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var h = (b & 0xff).toString(16);
    if (h.length === 1) h = '0' + h;
    hex += h;
  }
  return hex;
}

function authHashPin(email, pin) {
  var normEmail = String(email || '').trim().toLowerCase();
  var props = PropertiesService.getScriptProperties();
  var salt = (props ? props.getProperty('AUTH_SALT') : '') || AUTH_DEFAULT_SALT;
  var raw = normEmail + ':' + salt + ':' + String(pin === null || pin === undefined ? '' : pin);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  return authBytesToHex(digest);
}

function authConstantTimeEqual(a, b) {
  var strA = String(a === null || a === undefined ? '' : a);
  var strB = String(b === null || b === undefined ? '' : b);
  var maxLen = Math.max(strA.length, strB.length);
  var diff = strA.length ^ strB.length;
  for (var i = 0; i < maxLen; i++) {
    var ca = i < strA.length ? strA.charCodeAt(i) : 0;
    var cb = i < strB.length ? strB.charCodeAt(i) : 0;
    diff |= (ca ^ cb);
  }
  return diff === 0;
}

function authFindUserRow(email) {
  var normEmail = String(email || '').trim().toLowerCase();
  if (!normEmail) return null;
  var sheet = erpGetSheet('PhanQuyen');
  var rows = erpReadSheet(sheet, ERP_SCHEMA.PhanQuyen).rows;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].Email || '').trim().toLowerCase() === normEmail) {
      return rows[i];
    }
  }
  return null;
}

function authPruneExpiredSessions(props, nowMs) {
  if (!props || typeof props.getProperties !== 'function') return 0;
  var keyCount = typeof props.getKeys === 'function'
    ? props.getKeys().length
    : Object.keys(props.getProperties() || {}).length;
  if (keyCount <= AUTH_PRUNE_THRESHOLD) return 0;

  var allProps = props.getProperties() || {};
  var keys = Object.keys(allProps);
  if (keys.length <= AUTH_PRUNE_THRESHOLD) return 0;

  var pruned = 0;
  var cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e1) {}

  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k.indexOf(AUTH_SESS_PREFIX) !== 0) continue;
    var isExpired = false;
    try {
      var parsed = JSON.parse(allProps[k]);
      if (!parsed || !parsed.expiresAt || Number(parsed.expiresAt) <= nowMs) {
        isExpired = true;
      }
    } catch (e2) {
      isExpired = true;
    }
    if (isExpired) {
      try { props.deleteProperty(k); } catch (e3) {}
      if (cache) {
        try { cache.remove(k); } catch (e4) {}
      }
      pruned++;
    }
  }
  return pruned;
}

function authSaveSession(token, userObj) {
  var key = AUTH_SESS_PREFIX + token;
  var now = Date.now();
  var expiresAt = now + AUTH_SESSION_TTL_MS;
  var payload = JSON.stringify({
    email: userObj.email,
    hoTen: userObj.hoTen,
    vaiTro: userObj.vaiTro,
    expiresAt: expiresAt
  });
  try {
    CacheService.getScriptCache().put(key, payload, AUTH_CACHE_TTL_SEC);
  } catch (ignore) {}
  var props = PropertiesService.getScriptProperties();
  try {
    props.setProperty(key, payload);
  } catch (quotaErr) {
    authPruneExpiredSessions(props, now);
    props.setProperty(key, payload);
  }
  try {
    authPruneExpiredSessions(props, now);
  } catch (ignorePrune) {}
  return expiresAt;
}

function authDeleteSession(token) {
  if (!token) return;
  var key = AUTH_SESS_PREFIX + String(token).trim();
  try { CacheService.getScriptCache().remove(key); } catch (e1) {}
  try { PropertiesService.getScriptProperties().deleteProperty(key); } catch (e2) {}
}

function authReadSession(token) {
  var key = AUTH_SESS_PREFIX + String(token).trim();
  var raw = null;
  try {
    raw = CacheService.getScriptCache().get(key);
  } catch (e1) {}
  if (!raw) {
    try {
      raw = PropertiesService.getScriptProperties().getProperty(key);
    } catch (e2) {}
  }
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.expiresAt || Number(parsed.expiresAt) <= Date.now()) {
      authDeleteSession(token);
      return null;
    }
    return parsed;
  } catch (e3) {
    return null;
  }
}

function authResolveUser(token) {
  var hasExplicitToken = token !== undefined && token !== null && String(token).trim() !== '';

  if (hasExplicitToken) {
    var cleanToken = String(token).trim();
    var sess = authReadSession(cleanToken);
    if (!sess) {
      return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }
    var userRow = authFindUserRow(sess.email);
    if (!userRow || String(userRow.TrangThai || '').trim() !== 'Active') {
      authDeleteSession(cleanToken);
      return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Tài khoản đã bị khóa hoặc không tồn tại');
    }
    return {
      ok: true,
      user: {
        email: String(userRow.Email).trim(),
        hoTen: String(userRow.HoTen || '').trim(),
        vaiTro: String(userRow.VaiTro || '').trim()
      },
      authMode: 'token'
    };
  }

  var activeEmail = '';
  try {
    activeEmail = String(Session.getActiveUser().getEmail() || '').trim();
  } catch (e) {
    activeEmail = '';
  }

  if (!activeEmail) {
    return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Vui lòng đăng nhập bằng Email và mã PIN');
  }

  var ssoRow = authFindUserRow(activeEmail);
  if (!ssoRow || String(ssoRow.TrangThai || '').trim() !== 'Active') {
    return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Tài khoản không có quyền truy cập hệ thống');
  }

  return {
    ok: true,
    user: {
      email: String(ssoRow.Email).trim(),
      hoTen: String(ssoRow.HoTen || '').trim(),
      vaiTro: String(ssoRow.VaiTro || '').trim()
    },
    authMode: 'session'
  };
}

function authRequireRole(token, allowedRoles) {
  var authRes = authResolveUser(token);
  if (!authRes.ok) return authRes;
  if (allowedRoles && allowedRoles.length > 0) {
    if (allowedRoles.indexOf(authRes.user.vaiTro) === -1) {
      return erpErr(ERP_ERROR_CODES.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này');
    }
  }
  return authRes;
}

function authFilterForRole(payload, vaiTro) {
  var isAdmin = String(vaiTro || '') === 'Admin';
  var stripList = isAdmin ? AUTH_ALWAYS_STRIP : AUTH_STAFF_STRIP;

  function cloneAndFilter(node) {
    if (node === null || node === undefined) return node;
    if (erpIsDate(node)) return node.toISOString();
    if (typeof node !== 'object') return node;

    if (Array.isArray(node)) {
      var arrOut = [];
      for (var i = 0; i < node.length; i++) {
        arrOut.push(cloneAndFilter(node[i]));
      }
      return arrOut;
    }

    var objOut = {};
    var keys = Object.keys(node);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (stripList.indexOf(key) !== -1) continue;
      objOut[key] = cloneAndFilter(node[key]);
    }
    return objOut;
  }

  return cloneAndFilter(payload);
}

function apiLogin(email, pin) {
  try {
    var normEmail = String(email || '').trim().toLowerCase();
    var rawPin = String(pin === null || pin === undefined ? '' : pin);

    if (!normEmail || !rawPin) {
      return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Vui lòng nhập đầy đủ Email và mã PIN');
    }

    var userRow = authFindUserRow(normEmail);
    if (!userRow) {
      return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Email hoặc mã PIN không chính xác');
    }

    if (String(userRow.TrangThai || '').trim() !== 'Active') {
      return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Tài khoản đã bị khóa, vui lòng liên hệ Admin');
    }

    var expectedHash = String(userRow.PinHash || '').trim().toLowerCase();
    var actualHash = authHashPin(normEmail, rawPin);
    if (!expectedHash || !authConstantTimeEqual(actualHash, expectedHash)) {
      return erpErr(ERP_ERROR_CODES.UNAUTHORIZED, 'Email hoặc mã PIN không chính xác');
    }

    var token = Utilities.getUuid().replace(/-/g, '') + '_' + String(Date.now());
    var userObj = {
      email: String(userRow.Email).trim(),
      hoTen: String(userRow.HoTen || '').trim(),
      vaiTro: String(userRow.VaiTro || '').trim()
    };
    var expiresAt = authSaveSession(token, userObj);

    return erpOk({
      token: token,
      expiresAt: expiresAt,
      user: userObj
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiLogout(token) {
  try {
    authDeleteSession(token);
    return erpOk({ loggedOut: true });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiGetSessionInfo(token) {
  try {
    var authRes = authResolveUser(token);
    if (!authRes.ok) {
      return erpOk({
        authenticated: false,
        user: null,
        authMode: 'none'
      });
    }
    return erpOk({
      authenticated: true,
      user: authRes.user,
      authMode: authRes.authMode
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}

function apiManageUsers(token, action, userDto) {
  try {
    var authRes = authRequireRole(token, ['Admin']);
    if (!authRes.ok) return authRes;

    var act = String(action || 'list').trim();
    var dto = userDto || {};

    if (act === 'list') {
      var listSheet = erpGetSheet('PhanQuyen');
      var listRows = erpReadSheet(listSheet, ERP_SCHEMA.PhanQuyen).rows;
      return erpOk(authFilterForRole(listRows, 'Admin'));
    }

    return erpWithScriptLock(30000, function () {
      var sheet = erpGetSheet('PhanQuyen');
      var rows = erpReadSheet(sheet, ERP_SCHEMA.PhanQuyen).rows;
      var email = String(erpPickField(dto, ['email', 'Email'], '')).trim().toLowerCase();

      if (!email) {
        return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Email người dùng không được để trống');
      }

      var idx = -1;
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].Email || '').trim().toLowerCase() === email) {
          idx = i;
          break;
        }
      }

      function countActiveAdmins(excludeIdx) {
        var cnt = 0;
        for (var j = 0; j < rows.length; j++) {
          if (j === excludeIdx) continue;
          if (String(rows[j].VaiTro).trim() === 'Admin' &&
              String(rows[j].TrangThai).trim() === 'Active') {
            cnt++;
          }
        }
        return cnt;
      }

      if (act === 'create' || (act === 'save' && idx === -1)) {
        if (idx !== -1) {
          return erpErr(ERP_ERROR_CODES.DUPLICATE_KEY, 'Email đã tồn tại trong PhanQuyen: ' + email);
        }
        var hoTen = String(erpPickField(dto, ['hoTen', 'HoTen'], '')).trim();
        var vaiTro = String(erpPickField(dto, ['vaiTro', 'VaiTro'], 'NhanVien')).trim();
        var pin = String(erpPickField(dto, ['pin', 'Pin'], '')).trim();
        var trangThai = String(erpPickField(dto, ['trangThai', 'TrangThai'], 'Active')).trim();

        if (!hoTen) {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Họ tên không được để trống');
        }
        if (vaiTro !== 'Admin' && vaiTro !== 'NhanVien') {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Vai trò phải là Admin hoặc NhanVien');
        }
        if (pin.length < 4) {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã PIN phải có ít nhất 4 ký tự');
        }
        if (trangThai !== 'Active' && trangThai !== 'Locked') {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Trạng thái phải là Active hoặc Locked');
        }

        var newUser = {
          Email: email,
          HoTen: hoTen,
          VaiTro: vaiTro,
          PinHash: authHashPin(email, pin),
          TrangThai: trangThai
        };
        rows.push(newUser);
        erpWriteSheet(sheet, ERP_SCHEMA.PhanQuyen, rows);
        return erpOk(authFilterForRole(newUser, 'Admin'));
      }

      if (idx === -1) {
        return erpErr(ERP_ERROR_CODES.NOT_FOUND, 'Không tìm thấy người dùng: ' + email);
      }

      var target = rows[idx];

      if (act === 'update' || act === 'save') {
        var updName = erpPickField(dto, ['hoTen', 'HoTen'], undefined);
        var updRole = erpPickField(dto, ['vaiTro', 'VaiTro'], undefined);
        var updStatus = erpPickField(dto, ['trangThai', 'TrangThai'], undefined);
        var updPin = erpPickField(dto, ['pin', 'Pin'], undefined);

        var nextRole = updRole !== undefined ? String(updRole).trim() : String(target.VaiTro).trim();
        var nextStatus = updStatus !== undefined ? String(updStatus).trim() : String(target.TrangThai).trim();

        if (nextRole !== 'Admin' && nextRole !== 'NhanVien') {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Vai trò phải là Admin hoặc NhanVien');
        }
        if (nextStatus !== 'Active' && nextStatus !== 'Locked') {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Trạng thái phải là Active hoặc Locked');
        }
        if ((nextRole !== 'Admin' || nextStatus !== 'Active') && countActiveAdmins(idx) === 0) {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Không thể hạ quyền hoặc khóa Admin hoạt động cuối cùng');
        }
        if (updPin !== undefined && String(updPin).trim() !== '') {
          if (String(updPin).trim().length < 4) {
            return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã PIN mới phải có ít nhất 4 ký tự');
          }
          target.PinHash = authHashPin(email, String(updPin).trim());
        }
        if (updName !== undefined) target.HoTen = String(updName).trim() || target.HoTen;
        target.VaiTro = nextRole;
        target.TrangThai = nextStatus;
      } else if (act === 'lock') {
        if (countActiveAdmins(idx) === 0) {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Không thể khóa Admin hoạt động cuối cùng');
        }
        target.TrangThai = 'Locked';
      } else if (act === 'unlock') {
        target.TrangThai = 'Active';
      } else if (act === 'resetPin') {
        var newPin = String(erpPickField(dto, ['pin', 'Pin', 'newPin'], '')).trim();
        if (newPin.length < 4) {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Mã PIN mới phải có ít nhất 4 ký tự');
        }
        target.PinHash = authHashPin(email, newPin);
      } else if (act === 'delete') {
        if (countActiveAdmins(idx) === 0) {
          return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Không thể xóa Admin hoạt động cuối cùng');
        }
        rows.splice(idx, 1);
        erpWriteSheet(sheet, ERP_SCHEMA.PhanQuyen, rows);
        return erpOk({ deletedEmail: email });
      } else {
        return erpErr(ERP_ERROR_CODES.VALIDATION_ERROR, 'Hành động quản lý người dùng không hợp lệ: ' + act);
      }

      erpWriteSheet(sheet, ERP_SCHEMA.PhanQuyen, rows);
      return erpOk(authFilterForRole(target, 'Admin'));
    });
  } catch (err) {
    return erpErr(ERP_ERROR_CODES.INTERNAL_ERROR, err && err.message ? err.message : String(err));
  }
}
