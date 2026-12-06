'use strict';

/**
 * Opaque-Box E2E Test Harness for "MINI-ERP THỜI TRANG SERVERLESS"
 * Zero external dependencies — built strictly on Node.js built-ins (node:vm, node:fs, node:path, node:crypto).
 *
 * Emulates:
 * 1. Backend Google Apps Script V8 runtime (SpreadsheetApp, DriveApp, LockService, CacheService,
 *    PropertiesService, Session, Utilities, HtmlService + scriptlets, ContentService, Logger, ScriptApp, UrlFetchApp).
 * 2. Frontend Browser DOM / CSS AST / Canvas / Mobile Viewport (`desktop`, `ios-safari`, `android-budget`)
 *    and JSON-cloning `google.script.run` RPC bridge.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const DEFAULT_SRC_DIR = path.resolve(__dirname, '..', '..', 'src');

const ALLOWED_META_TAGS = new Set([
  'viewport',
  'mobile-web-app-capable',
  'apple-mobile-web-app-capable',
  'google-site-verification',
]);

const VOID_HTML_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const SENSITIVE_RBAC_KEYS = [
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
];

function deepClone(val) {
  if (val === undefined) return undefined;
  return JSON.parse(JSON.stringify(val));
}

function toSignedInt8Array(buf) {
  const arr = new Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    arr[i] = b > 127 ? b - 256 : b;
  }
  return arr;
}

function fromSignedInt8Array(arr) {
  const buf = Buffer.alloc(arr.length);
  for (let i = 0; i < arr.length; i++) {
    buf[i] = ((arr[i] % 256) + 256) % 256;
  }
  return buf;
}

function decodeHtmlEntities(str) {
  return String(str)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeHtmlStr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function colLettersToIndex(letters) {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx;
}

function parseA1Notation(a1, maxRows, maxCols) {
  const str = String(a1).trim();
  const bangIdx = str.indexOf('!');
  const ref = bangIdx >= 0 ? str.slice(bangIdx + 1) : str;
  const parts = ref.split(':');

  function parsePart(part, isEnd) {
    const m = /^([A-Za-z]+)?(\d+)?$/.exec(part.trim());
    if (!m || (!m[1] && !m[2])) {
      throw new Error(`Invalid A1 notation: ${a1}`);
    }
    const col = m[1] ? colLettersToIndex(m[1]) : (isEnd ? Math.max(1, maxCols) : 1);
    const row = m[2] ? Number(m[2]) : (isEnd ? Math.max(1, maxRows) : 1);
    return { row, col };
  }

  const start = parsePart(parts[0], false);
  const end = parts[1] ? parsePart(parts[1], true) : { ...start };
  return {
    row: start.row,
    col: start.col,
    numRows: Math.max(1, end.row - start.row + 1),
    numCols: Math.max(1, end.col - start.col + 1),
  };
}

function createBlob(data, contentType = 'application/octet-stream', name = 'blob') {
  let bytes;
  if (Array.isArray(data)) {
    bytes = fromSignedInt8Array(data);
  } else if (Buffer.isBuffer(data)) {
    bytes = Buffer.from(data);
  } else {
    bytes = Buffer.from(String(data ?? ''), 'utf8');
  }
  let mime = String(contentType || 'application/octet-stream');
  let blobName = String(name || 'blob');

  const blob = {
    getBytes() {
      return toSignedInt8Array(bytes);
    },
    setBytes(int8Arr) {
      bytes = fromSignedInt8Array(int8Arr);
      return blob;
    },
    getDataAsString(charset = 'utf8') {
      const enc = String(charset).toLowerCase().includes('ascii') ? 'ascii' : 'utf8';
      return bytes.toString(enc);
    },
    setDataFromString(str, charset = 'utf8') {
      const enc = String(charset).toLowerCase().includes('ascii') ? 'ascii' : 'utf8';
      bytes = Buffer.from(String(str), enc);
      return blob;
    },
    getContentType() {
      return mime;
    },
    setContentType(ct) {
      mime = String(ct);
      return blob;
    },
    setContentTypeFromExtension() {
      if (blobName.endsWith('.png')) mime = 'image/png';
      else if (blobName.endsWith('.webp')) mime = 'image/webp';
      else if (blobName.endsWith('.jpg') || blobName.endsWith('.jpeg')) mime = 'image/jpeg';
      else if (blobName.endsWith('.pdf')) mime = 'application/pdf';
      return blob;
    },
    getName() {
      return blobName;
    },
    setName(n) {
      blobName = String(n);
      return blob;
    },
    copyBlob() {
      return createBlob(Buffer.from(bytes), mime, blobName);
    },
    getAs(newMime) {
      return createBlob(Buffer.from(bytes), newMime, blobName);
    },
    _getSize() {
      return bytes.length;
    },
    _isGasBlob: true,
  };
  return blob;
}

function createIterator(items) {
  let index = 0;
  return {
    hasNext() {
      return index < items.length;
    },
    next() {
      if (index >= items.length) {
        throw new Error('Cannot retrieve the next object: iterator has reached the end.');
      }
      return items[index++];
    },
  };
}

function createGasEnvironment(options = {}) {
  const srcDir = path.resolve(options.srcDir || DEFAULT_SRC_DIR);
  if (!fs.existsSync(srcDir)) {
    throw new Error(
      `[E2E Harness] Missing source directory: "${srcDir}". ` +
      `Cannot run E2E suite without mini_erp_thoi_trang/src/ implementation files.`
    );
  }

  const gsFiles = fs.readdirSync(srcDir)
    .filter((f) => f.endsWith('.gs'))
    .sort((a, b) => a.localeCompare(b));

  if (gsFiles.length === 0) {
    throw new Error(
      `[E2E Harness] No .gs files found in "${srcDir}". ` +
      `Expected Code.gs, Auth.gs, ProductService.gs, DriveService.gs, TradeService.gs, ArchiveService.gs.`
    );
  }

  let currentNowMs = options.nowMs !== undefined
    ? Number(options.nowMs)
    : Date.parse('2026-12-03T09:00:00.000Z');
  let activeUserEmail = options.activeUser !== undefined ? String(options.activeUser) : '';
  let effectiveUserEmail = options.effectiveUser !== undefined ? String(options.effectiveUser) : 'owner@shop.vn';

  const stats = {
    flushCount: 0,
    cacheHits: 0,
    cacheWrites: 0,
    lockTimeouts: 0,
    sheetReadCount: 0,
    sheetWriteCount: 0,
    singleCellCalls: 0,
  };

  const locksState = {
    scriptLocked: false,
    userLocked: false,
    documentLocked: false,
    holder: null,
    timeline: [],
  };

  const hooks = {
    beforeSheetWrite: options.beforeSheetWrite || null,
    onUrlFetch: options.onUrlFetch || null,
  };

  const logs = [];
  let nextSheetId = 1;
  let nextIdSeq = 1;
  const genId = (prefix) => `${prefix}_${nextIdSeq++}`;

  // --- DriveApp Implementation ---
  const driveNodes = new Map();
  const rootFolder = createFolderNode('My Drive', 'drive_root', null);

  function createFolderNode(name, id = genId('fld'), parent = null) {
    const node = {
      id,
      type: 'folder',
      name: String(name),
      trashed: false,
      parents: parent ? [parent] : [],
      childrenFolders: [],
      childrenFiles: [],
      sharingAccess: 'PRIVATE',
      sharingPermission: 'NONE',
      createdAt: new Date(currentNowMs),
      updatedAt: new Date(currentNowMs),
    };
    driveNodes.set(id, node);

    const api = {
      _node: node,
      getId: () => node.id,
      getName: () => node.name,
      setName(n) { node.name = String(n); node.updatedAt = new Date(currentNowMs); return api; },
      getFolders: () => createIterator(node.childrenFolders.filter((c) => !c.trashed).map((c) => c.api)),
      getFoldersByName: (n) => createIterator(
        node.childrenFolders.filter((c) => !c.trashed && c.name === String(n)).map((c) => c.api)
      ),
      createFolder(n) {
        const child = createFolderNode(n, genId('fld'), node);
        node.childrenFolders.push(child);
        return child.api;
      },
      getFiles: () => createIterator(node.childrenFiles.filter((f) => !f.trashed).map((f) => f.api)),
      getFilesByName: (n) => createIterator(
        node.childrenFiles.filter((f) => !f.trashed && f.name === String(n)).map((f) => f.api)
      ),
      createFile(blobOrName, content, mimeType) {
        let blob;
        if (blobOrName && blobOrName._isGasBlob) {
          blob = blobOrName.copyBlob();
        } else {
          blob = createBlob(content ?? '', mimeType || 'text/plain', String(blobOrName || 'untitled'));
        }
        const fileNode = createFileNode(blob, node);
        node.childrenFiles.push(fileNode);
        return fileNode.api;
      },
      addFile(fileApi) {
        const fNode = fileApi._node;
        if (!node.childrenFiles.includes(fNode)) node.childrenFiles.push(fNode);
        if (!fNode.parents.includes(node)) fNode.parents.push(node);
        return api;
      },
      removeFile(fileApi) {
        const fNode = fileApi._node;
        node.childrenFiles = node.childrenFiles.filter((f) => f !== fNode);
        fNode.parents = fNode.parents.filter((p) => p !== node);
        return api;
      },
      setTrashed(flag) { node.trashed = Boolean(flag); return api; },
      isTrashed: () => node.trashed,
      getParents: () => createIterator(node.parents.map((p) => p.api)),
      getUrl: () => `https://drive.google.com/drive/folders/${node.id}`,
    };
    node.api = api;
    return node;
  }

  function createFileNode(blob, parent = rootFolder, fixedId = null) {
    const id = fixedId || genId('file');
    const node = {
      id,
      type: 'file',
      name: blob.getName(),
      mimeType: blob.getContentType(),
      blob: blob.copyBlob(),
      trashed: false,
      parents: parent ? [parent] : [],
      sharingAccess: 'PRIVATE',
      sharingPermission: 'NONE',
      createdAt: new Date(currentNowMs),
      updatedAt: new Date(currentNowMs),
    };
    driveNodes.set(id, node);

    const api = {
      _node: node,
      getId: () => node.id,
      getName: () => node.name,
      setName(n) { node.name = String(n); node.blob.setName(n); node.updatedAt = new Date(currentNowMs); return api; },
      getMimeType: () => node.mimeType,
      getSize: () => node.blob._getSize(),
      getBlob: () => node.blob.copyBlob(),
      setTrashed(flag) { node.trashed = Boolean(flag); node.updatedAt = new Date(currentNowMs); return api; },
      isTrashed: () => node.trashed,
      moveTo(destFolderApi) {
        const destNode = destFolderApi._node;
        for (const p of node.parents) {
          p.childrenFiles = p.childrenFiles.filter((f) => f !== node);
        }
        node.parents = [destNode];
        if (!destNode.childrenFiles.includes(node)) {
          destNode.childrenFiles.push(node);
        }
        node.updatedAt = new Date(currentNowMs);
        return api;
      },
      getParents: () => createIterator(node.parents.map((p) => p.api)),
      getUrl: () => `https://drive.google.com/file/d/${node.id}/view`,
      setSharing(access, perm) {
        node.sharingAccess = access;
        node.sharingPermission = perm;
        return api;
      },
      getSharingAccess: () => node.sharingAccess,
      getSharingPermission: () => node.sharingPermission,
      getDateCreated: () => new Date(node.createdAt.getTime()),
      getLastUpdated: () => new Date(node.updatedAt.getTime()),
    };
    node.api = api;
    return node;
  }

  const DriveApp = {
    Access: {
      PRIVATE: 'PRIVATE',
      ANYONE_WITH_LINK: 'ANYONE_WITH_LINK',
      ANYONE: 'ANYONE',
      DOMAIN: 'DOMAIN',
      DOMAIN_WITH_LINK: 'DOMAIN_WITH_LINK',
    },
    Permission: {
      NONE: 'NONE',
      VIEW: 'VIEW',
      EDIT: 'EDIT',
      COMMENT: 'COMMENT',
    },
    getRootFolder: () => rootFolder.api,
    getFileById(id) {
      const node = driveNodes.get(String(id));
      if (!node || node.type !== 'file') {
        throw new Error(`No item with the given ID could be found: ${id}`);
      }
      return node.api;
    },
    getFolderById(id) {
      const node = driveNodes.get(String(id));
      if (!node || node.type !== 'folder') {
        throw new Error(`No folder with the given ID could be found: ${id}`);
      }
      return node.api;
    },
    getFoldersByName(name) {
      const matches = [];
      for (const n of driveNodes.values()) {
        if (n.type === 'folder' && !n.trashed && n.name === String(name)) matches.push(n.api);
      }
      return createIterator(matches);
    },
    getFilesByName(name) {
      const matches = [];
      for (const n of driveNodes.values()) {
        if (n.type === 'file' && !n.trashed && n.name === String(name)) matches.push(n.api);
      }
      return createIterator(matches);
    },
    createFile(blobOrName, content, mimeType) {
      return rootFolder.api.createFile(blobOrName, content, mimeType);
    },
  };

  // --- SpreadsheetApp Implementation ---
  const spreadsheets = new Map();

  function coerceSheetCell(val, numberFormat) {
    if (val === null || val === undefined) return '';
    if (val instanceof Date) return new Date(val.getTime());
    if (typeof val === 'number' || typeof val === 'boolean') return val;
    const str = String(val);
    if (numberFormat === '@') {
      return str.startsWith("'") ? str.slice(1) : str;
    }
    if (str.startsWith("'")) {
      return str.slice(1);
    }
    if (/^0\d+$/.test(str)) {
      return Number(str);
    }
    return str;
  }

  function createSheetObject(parentSs, name) {
    const sheetState = {
      id: nextSheetId++,
      name: String(name),
      data: [], // 0-indexed array of rows
      formats: [], // 0-indexed 2D array of format strings (default '')
      colFormats: new Map(), // 1-indexed col -> default format (e.g. '@')
      frozenRows: 0,
      maxRows: 1000,
      maxCols: 26,
    };

    function ensureCell(r0, c0) {
      while (sheetState.data.length <= r0) sheetState.data.push([]);
      while (sheetState.formats.length <= r0) sheetState.formats.push([]);
      const row = sheetState.data[r0];
      const fmtRow = sheetState.formats[r0];
      while (row.length <= c0) row.push('');
      while (fmtRow.length <= c0) {
        const col1 = fmtRow.length + 1;
        fmtRow.push(sheetState.colFormats.get(col1) || '');
      }
      if (r0 + 1 > sheetState.maxRows) sheetState.maxRows = r0 + 1;
      if (c0 + 1 > sheetState.maxCols) sheetState.maxCols = c0 + 1;
    }

    function getLastRow() {
      for (let r = sheetState.data.length - 1; r >= 0; r--) {
        if (sheetState.data[r].some((v) => v !== '' && v !== null && v !== undefined)) {
          return r + 1;
        }
      }
      return 0;
    }

    function getLastColumn() {
      let maxC = 0;
      for (let r = 0; r < sheetState.data.length; r++) {
        const row = sheetState.data[r];
        for (let c = row.length - 1; c >= 0; c--) {
          if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
            if (c + 1 > maxC) maxC = c + 1;
            break;
          }
        }
      }
      return maxC;
    }

    function makeRange(startRow, startCol, numRows, numCols) {
      if (startRow < 1 || startCol < 1 || numRows < 1 || numCols < 1) {
        throw new Error(`Invalid range coordinates: (${startRow}, ${startCol}, ${numRows}, ${numCols})`);
      }
      const rangeApi = {
        getRow: () => startRow,
        getColumn: () => startCol,
        getNumRows: () => numRows,
        getNumColumns: () => numCols,
        getValues() {
          stats.sheetReadCount++;
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const rowArr = [];
            const r0 = startRow - 1 + r;
            const srcRow = sheetState.data[r0] || [];
            for (let c = 0; c < numCols; c++) {
              const v = srcRow[startCol - 1 + c];
              rowArr.push(v === undefined ? '' : (v instanceof Date ? new Date(v.getTime()) : v));
            }
            out.push(rowArr);
          }
          return out;
        },
        getValue() {
          stats.singleCellCalls++;
          return rangeApi.getValues()[0][0];
        },
        setValues(values) {
          if (!Array.isArray(values) || values.length !== numRows) {
            throw new Error(
              `The number of rows in the data (${values ? values.length : 'null'}) does not match the number of rows in the range (${numRows}).`
            );
          }
          for (let r = 0; r < numRows; r++) {
            if (!Array.isArray(values[r]) || values[r].length !== numCols) {
              throw new Error(
                `The number of columns in row ${r} (${values[r] ? values[r].length : 'null'}) does not match range (${numCols}).`
              );
            }
          }
          if (typeof hooks.beforeSheetWrite === 'function') {
            hooks.beforeSheetWrite(sheetState.name, startRow, startCol, values);
          }
          stats.sheetWriteCount++;
          for (let r = 0; r < numRows; r++) {
            const r0 = startRow - 1 + r;
            for (let c = 0; c < numCols; c++) {
              const c0 = startCol - 1 + c;
              ensureCell(r0, c0);
              const fmt = sheetState.formats[r0][c0] || sheetState.colFormats.get(c0 + 1) || '';
              sheetState.data[r0][c0] = coerceSheetCell(values[r][c], fmt);
            }
          }
          return rangeApi;
        },
        setValue(v) {
          stats.singleCellCalls++;
          return rangeApi.setValues([[v]]);
        },
        getNumberFormat() {
          const r0 = startRow - 1;
          const c0 = startCol - 1;
          return (sheetState.formats[r0] && sheetState.formats[r0][c0]) || sheetState.colFormats.get(startCol) || '';
        },
        getNumberFormats() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const r0 = startRow - 1 + r;
            const rowOut = [];
            for (let c = 0; c < numCols; c++) {
              const c0 = startCol - 1 + c;
              rowOut.push((sheetState.formats[r0] && sheetState.formats[r0][c0]) || sheetState.colFormats.get(c0 + 1) || '');
            }
            out.push(rowOut);
          }
          return out;
        },
        setNumberFormat(fmt) {
          const f = String(fmt || '');
          const isWholeCol = numRows >= sheetState.maxRows - startRow + 1 || numRows >= 900;
          for (let c = 0; c < numCols; c++) {
            if (isWholeCol) sheetState.colFormats.set(startCol + c, f);
          }
          for (let r = 0; r < numRows; r++) {
            const r0 = startRow - 1 + r;
            if (r0 >= sheetState.formats.length && isWholeCol) break;
            for (let c = 0; c < numCols; c++) {
              const c0 = startCol - 1 + c;
              ensureCell(r0, c0);
              sheetState.formats[r0][c0] = f;
            }
          }
          return rangeApi;
        },
        setNumberFormats(fmtGrid) {
          if (!Array.isArray(fmtGrid) || fmtGrid.length !== numRows) {
            throw new Error('NumberFormats row count mismatch');
          }
          for (let r = 0; r < numRows; r++) {
            if (!Array.isArray(fmtGrid[r]) || fmtGrid[r].length !== numCols) {
              throw new Error('NumberFormats column count mismatch');
            }
            const r0 = startRow - 1 + r;
            for (let c = 0; c < numCols; c++) {
              const c0 = startCol - 1 + c;
              ensureCell(r0, c0);
              sheetState.formats[r0][c0] = String(fmtGrid[r][c] || '');
            }
          }
          return rangeApi;
        },
        clearContent() {
          for (let r = 0; r < numRows; r++) {
            const r0 = startRow - 1 + r;
            if (!sheetState.data[r0]) continue;
            for (let c = 0; c < numCols; c++) {
              const c0 = startCol - 1 + c;
              if (c0 < sheetState.data[r0].length) sheetState.data[r0][c0] = '';
            }
          }
          return rangeApi;
        },
        setFontWeight: () => rangeApi,
        setBackground: () => rangeApi,
        setFontColor: () => rangeApi,
        setHorizontalAlignment: () => rangeApi,
        setWrap: () => rangeApi,
      };
      return rangeApi;
    }

    const sheetApi = {
      _state: sheetState,
      getName: () => sheetState.name,
      setName(n) { sheetState.name = String(n); return sheetApi; },
      getSheetId: () => sheetState.id,
      getParent: () => parentSs,
      getLastRow,
      getLastColumn,
      getMaxRows: () => sheetState.maxRows,
      getMaxColumns: () => sheetState.maxCols,
      getDataRange() {
        const lr = getLastRow();
        const lc = getLastColumn();
        if (lr === 0 || lc === 0) return makeRange(1, 1, 1, 1);
        return makeRange(1, 1, lr, lc);
      },
      getRange(rowOrA1, col, numRows = 1, numCols = 1) {
        if (typeof rowOrA1 === 'string') {
          const parsed = parseA1Notation(rowOrA1, Math.max(sheetState.maxRows, getLastRow()), Math.max(sheetState.maxCols, getLastColumn()));
          return makeRange(parsed.row, parsed.col, parsed.numRows, parsed.numCols);
        }
        return makeRange(Number(rowOrA1), Number(col), Number(numRows), Number(numCols));
      },
      appendRow(arr) {
        if (!Array.isArray(arr)) throw new Error('appendRow expects an array');
        const nextRow = getLastRow() + 1;
        makeRange(nextRow, 1, 1, arr.length).setValues([arr]);
        return sheetApi;
      },
      deleteRow(rowPosition) {
        return sheetApi.deleteRows(rowPosition, 1);
      },
      deleteRows(rowPosition, howMany) {
        const r0 = Number(rowPosition) - 1;
        const count = Number(howMany);
        if (r0 < 0 || count < 1) throw new Error('Invalid deleteRows parameters');
        if (r0 < sheetState.data.length) {
          sheetState.data.splice(r0, count);
          sheetState.formats.splice(r0, count);
        }
        return sheetApi;
      },
      clear() {
        sheetState.data = [];
        sheetState.formats = [];
        sheetState.colFormats.clear();
        return sheetApi;
      },
      clearContents() {
        sheetState.data = [];
        return sheetApi;
      },
      setFrozenRows(n) { sheetState.frozenRows = Number(n); return sheetApi; },
      autoResizeColumn() { return sheetApi; },
    };

    return sheetApi;
  }

  function createSpreadsheetObject(name, id = genId('ss'), registerInDrive = true) {
    const sheets = [];
    const ssApi = {
      getId: () => id,
      getName: () => name,
      rename(n) {
        name = String(n);
        if (driveNodes.has(id)) driveNodes.get(id).api.setName(name);
        return ssApi;
      },
      getUrl: () => `https://docs.google.com/spreadsheets/d/${id}/edit`,
      getSheets: () => [...sheets],
      getSheetByName(n) {
        return sheets.find((s) => s.getName() === String(n)) || null;
      },
      insertSheet(n, idx) {
        const sheetName = n !== undefined && n !== null ? String(n) : `Sheet${sheets.length + 1}`;
        if (sheets.some((s) => s.getName() === sheetName)) {
          throw new Error(`A sheet with the name "${sheetName}" already exists.`);
        }
        const s = createSheetObject(ssApi, sheetName);
        if (typeof idx === 'number' && idx >= 0 && idx <= sheets.length) {
          sheets.splice(idx, 0, s);
        } else {
          sheets.push(s);
        }
        return s;
      },
      deleteSheet(sheetOrName) {
        const target = typeof sheetOrName === 'string'
          ? ssApi.getSheetByName(sheetOrName)
          : sheetOrName;
        if (!target) throw new Error('Sheet not found');
        if (sheets.length <= 1) throw new Error('Cannot delete the only sheet in spreadsheet');
        const idx = sheets.indexOf(target);
        if (idx >= 0) sheets.splice(idx, 1);
      },
      toast() {},
    };
    sheets.push(createSheetObject(ssApi, 'Sheet1'));
    spreadsheets.set(id, ssApi);
    if (registerInDrive) {
      const blob = createBlob('', 'application/vnd.google-apps.spreadsheet', name);
      const fNode = createFileNode(blob, rootFolder, id);
      rootFolder.childrenFiles.push(fNode);
    }
    return ssApi;
  }

  let activeSpreadsheet = createSpreadsheetObject('MiniERP_DB', 'ss_main', true);

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => activeSpreadsheet,
    getActive: () => activeSpreadsheet,
    setActiveSpreadsheet(ss) { activeSpreadsheet = ss; },
    openById(id) {
      const ss = spreadsheets.get(String(id));
      if (!ss) throw new Error(`Spreadsheet not found: ${id}`);
      return ss;
    },
    create(name) {
      return createSpreadsheetObject(String(name || 'Untitled spreadsheet'), genId('ss'), true);
    },
    flush() {
      stats.flushCount++;
      locksState.timeline.push({ event: 'flush', time: currentNowMs });
    },
  };

  // --- LockService Implementation ---
  locksState.heldByExecution = { scriptLocked: false, userLocked: false, documentLocked: false };
  function makeLock(typeKey) {
    return {
      waitLock(timeoutMs) {
        void timeoutMs;
        if (locksState[typeKey]) {
          stats.lockTimeouts++;
          throw new Error('Lock timeout: Could not obtain lock');
        }
        locksState[typeKey] = true;
        locksState.heldByExecution[typeKey] = true;
        locksState.holder = typeKey;
        locksState.timeline.push({ event: 'acquire', time: currentNowMs });
      },
      tryLock(timeoutMs) {
        void timeoutMs;
        if (locksState[typeKey]) return false;
        locksState[typeKey] = true;
        locksState.heldByExecution[typeKey] = true;
        locksState.holder = typeKey;
        locksState.timeline.push({ event: 'acquire', time: currentNowMs });
        return true;
      },
      hasLock: () => Boolean(locksState[typeKey] && locksState.heldByExecution[typeKey]),
      releaseLock() {
        if (locksState[typeKey] && locksState.heldByExecution[typeKey]) {
          locksState.heldByExecution[typeKey] = false;
          locksState[typeKey] = false;
          locksState.holder = null;
          locksState.timeline.push({ event: 'release', time: currentNowMs });
        }
      },
    };
  }

  const LockService = {
    getScriptLock: () => makeLock('scriptLocked'),
    getUserLock: () => makeLock('userLocked'),
    getDocumentLock: () => makeLock('documentLocked'),
  };

  // --- CacheService Implementation ---
  function createCacheStore() {
    const entries = new Map(); // preserves insertion order for FIFO eviction

    function evictExpired() {
      for (const [k, rec] of entries.entries()) {
        if (currentNowMs >= rec.expiresAt) {
          entries.delete(k);
        }
      }
    }

    function putOne(key, value, expirationInSeconds = 600) {
      const k = String(key);
      if (k.length > 250) {
        throw new Error(`Argument too large: key (length ${k.length} > 250)`);
      }
      const v = String(value);
      const byteLen = Buffer.byteLength(v, 'utf8');
      if (byteLen > 102400) {
        throw new Error(`Argument too large: value (bytes ${byteLen} > 102400)`);
      }
      evictExpired();
      const ttl = Math.min(21600, Math.max(1, Number(expirationInSeconds) || 600));
      if (entries.has(k)) entries.delete(k);
      while (entries.size >= 1000) {
        const oldestKey = entries.keys().next().value;
        entries.delete(oldestKey);
      }
      entries.set(k, { value: v, expiresAt: currentNowMs + ttl * 1000 });
      stats.cacheWrites++;
    }

    function getOne(key) {
      const k = String(key);
      const rec = entries.get(k);
      if (!rec) return null;
      if (currentNowMs >= rec.expiresAt) {
        entries.delete(k);
        return null;
      }
      stats.cacheHits++;
      return rec.value;
    }

    return {
      _entries: entries,
      get: (k) => getOne(k),
      put: (k, v, ttl) => putOne(k, v, ttl),
      getAll(keys) {
        const res = {};
        for (const k of keys || []) {
          const val = getOne(k);
          if (val !== null) res[String(k)] = val;
        }
        return res;
      },
      putAll(map, ttl) {
        for (const [k, v] of Object.entries(map || {})) {
          putOne(k, v, ttl);
        }
      },
      remove(k) { entries.delete(String(k)); },
      removeAll(keys) {
        for (const k of keys || []) entries.delete(String(k));
      },
    };
  }

  const scriptCache = createCacheStore();
  const userCache = createCacheStore();
  const documentCache = createCacheStore();

  const CacheService = {
    getScriptCache: () => scriptCache,
    getUserCache: () => userCache,
    getDocumentCache: () => documentCache,
  };

  // --- PropertiesService Implementation ---
  function createPropertiesStore() {
    const store = new Map();

    function checkQuotas(nextMap) {
      let total = 0;
      for (const [k, v] of nextMap.entries()) {
        const vb = Buffer.byteLength(v, 'utf8');
        if (vb > 9216) {
          throw new Error(`Argument too large: property "${k}" exceeds 9 KB (${vb} bytes)`);
        }
        total += Buffer.byteLength(k, 'utf8') + vb;
      }
      if (total > 512000) {
        throw new Error(`PropertiesService total storage exceeds 500 KB (${total} bytes)`);
      }
    }

    const propsApi = {
      getProperty: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
      setProperty(k, v) {
        const next = new Map(store);
        next.set(String(k), String(v));
        checkQuotas(next);
        store.set(String(k), String(v));
        return propsApi;
      },
      getProperties() {
        const out = {};
        for (const [k, v] of store.entries()) out[k] = v;
        return out;
      },
      setProperties(obj, deleteAllOthers = false) {
        const next = deleteAllOthers ? new Map() : new Map(store);
        for (const [k, v] of Object.entries(obj || {})) {
          next.set(String(k), String(v));
        }
        checkQuotas(next);
        store.clear();
        for (const [k, v] of next.entries()) store.set(k, v);
        return propsApi;
      },
      deleteProperty(k) { store.delete(String(k)); return propsApi; },
      deleteAllProperties() { store.clear(); return propsApi; },
      getKeys: () => Array.from(store.keys()),
    };
    return propsApi;
  }

  const scriptProperties = createPropertiesStore();
  const userProperties = createPropertiesStore();
  const documentProperties = createPropertiesStore();

  const PropertiesService = {
    getScriptProperties: () => scriptProperties,
    getUserProperties: () => userProperties,
    getDocumentProperties: () => documentProperties,
  };

  // --- Session Implementation ---
  const Session = {
    getActiveUser: () => ({ getEmail: () => activeUserEmail }),
    getEffectiveUser: () => ({ getEmail: () => effectiveUserEmail }),
    getScriptTimeZone: () => 'Asia/Ho_Chi_Minh',
    getActiveUserLocale: () => 'vi',
  };

  // --- Utilities Implementation ---
  function inputToBuffer(input, charset = 'utf8') {
    if (Array.isArray(input)) return fromSignedInt8Array(input);
    const enc = String(charset).toLowerCase().includes('ascii') ? 'ascii' : 'utf8';
    return Buffer.from(String(input ?? ''), enc);
  }

  const Utilities = {
    DigestAlgorithm: {
      MD5: 'md5',
      SHA_1: 'sha1',
      SHA_256: 'sha256',
      SHA_384: 'sha384',
      SHA_512: 'sha512',
    },
    Charset: {
      UTF_8: 'utf8',
      US_ASCII: 'ascii',
    },
    computeDigest(alg, value, charset = 'utf8') {
      const algKey = String(alg).toLowerCase().replace(/_/g, '-');
      const map = { md5: 'md5', 'sha-1': 'sha1', sha1: 'sha1', 'sha-256': 'sha256', sha256: 'sha256', 'sha-384': 'sha384', sha384: 'sha384', 'sha-512': 'sha512', sha512: 'sha512' };
      const nodeAlg = map[algKey] || algKey;
      const digest = crypto.createHash(nodeAlg).update(inputToBuffer(value, charset)).digest();
      return toSignedInt8Array(digest);
    },
    computeHmacSha256Signature(value, key, charset = 'utf8') {
      const sig = crypto
        .createHmac('sha256', inputToBuffer(key, charset))
        .update(inputToBuffer(value, charset))
        .digest();
      return toSignedInt8Array(sig);
    },
    base64Encode(data, charset = 'utf8') {
      return inputToBuffer(data, charset).toString('base64');
    },
    base64EncodeWebSafe(data, charset = 'utf8') {
      return inputToBuffer(data, charset).toString('base64url');
    },
    base64Decode(str, charset = 'utf8') {
      void charset;
      const cleaned = String(str || '').replace(/\s+/g, '');
      if (cleaned && (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1)) {
        throw new Error('Invalid argument: invalid Base64 string');
      }
      return toSignedInt8Array(Buffer.from(cleaned, 'base64'));
    },
    base64DecodeWebSafe(str, charset = 'utf8') {
      void charset;
      return toSignedInt8Array(Buffer.from(String(str), 'base64url'));
    },
    newBlob(data, contentType, name) {
      return createBlob(data, contentType, name);
    },
    getUuid: () => crypto.randomUUID(),
    formatDate(date, timeZone = 'Asia/Ho_Chi_Minh', format = 'yyyy-MM-dd HH:mm:ss') {
      const d = date instanceof Date ? date : new Date(date);
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).formatToParts(d);
      const map = {};
      for (const p of parts) map[p.type] = p.value;
      const hour = map.hour === '24' ? '00' : map.hour;
      return String(format)
        .replace(/yyyy/g, map.year)
        .replace(/MM/g, map.month)
        .replace(/dd/g, map.day)
        .replace(/HH/g, hour)
        .replace(/mm/g, map.minute)
        .replace(/ss/g, map.second);
    },
    sleep() {},
  };

  // --- HtmlService & ContentService ---
  function readHtmlSource(filename) {
    const clean = String(filename).endsWith('.html') ? String(filename) : `${filename}.html`;
    const filePath = path.join(srcDir, clean);
    if (!fs.existsSync(filePath)) {
      throw new Error(`No HTML file named ${filename} was found in ${srcDir}`);
    }
    return fs.readFileSync(filePath, 'utf8');
  }

  function makeHtmlOutput(initialHtml = '') {
    let content = String(initialHtml);
    let title = '';
    const metaTags = [];
    let xFrameOptionsMode = 'DEFAULT';

    const out = {
      setContent(c) { content = String(c); return out; },
      append(c) { content += String(c); return out; },
      getContent: () => content,
      setTitle(t) { title = String(t); return out; },
      getTitle: () => title,
      addMetaTag(name, val) {
        const key = String(name);
        if (!ALLOWED_META_TAGS.has(key)) {
          throw new Error(`HtmlOutput.addMetaTag: Disallowed meta tag "${key}". Allowed: ${Array.from(ALLOWED_META_TAGS).join(', ')}`);
        }
        metaTags.push({ name: key, content: String(val) });
        return out;
      },
      getMetaTags: () => metaTags.map((m) => ({ ...m })),
      setXFrameOptionsMode(mode) { xFrameOptionsMode = String(mode); return out; },
      getXFrameOptionsMode: () => xFrameOptionsMode,
      _isHtmlOutput: true,
    };
    return out;
  }

  function compileTemplate(rawHtml, filename = 'template') {
    const tokens = [];
    const re = /<\?(!?=)?([\s\S]*?)\?>/g;
    let lastIdx = 0;
    let match;
    while ((match = re.exec(rawHtml)) !== null) {
      if (match.index > lastIdx) {
        tokens.push({ type: 'text', value: rawHtml.slice(lastIdx, match.index) });
      }
      const modifier = match[1] || '';
      const code = match[2];
      if (modifier === '!=') tokens.push({ type: 'raw', value: code.trim() });
      else if (modifier === '=') tokens.push({ type: 'escaped', value: code.trim() });
      else tokens.push({ type: 'code', value: code });
      lastIdx = re.lastIndex;
    }
    if (lastIdx < rawHtml.length) {
      tokens.push({ type: 'text', value: rawHtml.slice(lastIdx) });
    }

    let jsBody = 'let __out = "";\n';
    for (const tok of tokens) {
      if (tok.type === 'text') {
        jsBody += `__out += ${JSON.stringify(tok.value)};\n`;
      } else if (tok.type === 'raw') {
        const expr = tok.value.replace(/;+\s*$/, '');
        jsBody += `__out += String((() => (${expr}))() ?? "");\n`;
      } else if (tok.type === 'escaped') {
        const expr = tok.value.replace(/;+\s*$/, '');
        jsBody += `__out += __escapeHtml(String((() => (${expr}))() ?? ""));\n`;
      } else {
        jsBody += `${tok.value}\n`;
      }
    }
    jsBody += 'return __out;';

    const templateObj = {
      evaluate() {
        vmContext.__escapeHtml = escapeHtmlStr;
        try {
          const rendered = vm.runInContext(`(() => {\n${jsBody}\n})()`, vmContext, {
            filename: `${filename}.scriptlet.js`,
          });
          return makeHtmlOutput(rendered);
        } finally {
          delete vmContext.__escapeHtml;
        }
      },
      getRawContent: () => rawHtml,
    };
    return templateObj;
  }

  const HtmlService = {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' },
    createHtmlOutput: (html = '') => makeHtmlOutput(html),
    createHtmlOutputFromFile: (filename) => makeHtmlOutput(readHtmlSource(filename)),
    createTemplate: (html) => compileTemplate(String(html || ''), 'inline'),
    createTemplateFromFile: (filename) => compileTemplate(readHtmlSource(filename), filename),
  };

  const ContentService = {
    MimeType: { JSON: 'JSON', TEXT: 'TEXT', JAVASCRIPT: 'JAVASCRIPT', XML: 'XML' },
    createTextOutput(content = '') {
      let text = String(content);
      let mimeType = 'TEXT';
      const out = {
        setContent(c) { text = String(c); return out; },
        append(c) { text += String(c); return out; },
        getContent: () => text,
        setMimeType(m) { mimeType = String(m); return out; },
        getMimeType: () => mimeType,
        _isTextOutput: true,
      };
      return out;
    },
  };

  const Logger = {
    log(msg, ...args) {
      const formatted = args.length ? `${msg} ${args.map(String).join(' ')}` : String(msg);
      logs.push({ level: 'LOG', msg: formatted, time: currentNowMs });
      return Logger;
    },
    getLog: () => logs.filter((l) => l.level === 'LOG').map((l) => l.msg).join('\n'),
    clear() { logs.length = 0; },
  };

  const ScriptApp = {
    getOAuthToken: () => 'mock_oauth_token_gas',
    getProjectTriggers: () => [],
    newTrigger(fnName) {
      const builder = {
        timeBased: () => builder,
        everyDays: () => builder,
        everyHours: () => builder,
        atHour: () => builder,
        create: () => ({ getHandlerFunction: () => fnName }),
      };
      return builder;
    },
    getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/AKfycb_mock/exec' }),
  };

  const UrlFetchApp = {
    fetch(url, params = {}) {
      if (typeof hooks.onUrlFetch === 'function') {
        return hooks.onUrlFetch(url, params);
      }
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({ ok: true, url }),
        getBlob: () => createBlob('', 'application/json', 'response.json'),
      };
    },
  };

  const RealDate = Date;
  function ClockDate(...args) {
    if (!(this instanceof ClockDate)) {
      return new RealDate(currentNowMs).toString();
    }
    if (args.length === 0) {
      return new RealDate(currentNowMs);
    }
    return new RealDate(...args);
  }
  ClockDate.prototype = RealDate.prototype;
  ClockDate.now = () => currentNowMs;
  ClockDate.parse = RealDate.parse;
  ClockDate.UTC = RealDate.UTC;

  // --- Assemble Shared GAS VM Context ---
  const sandbox = {
    SpreadsheetApp,
    DriveApp,
    LockService,
    CacheService,
    PropertiesService,
    Session,
    Utilities,
    HtmlService,
    ContentService,
    Logger,
    ScriptApp,
    UrlFetchApp,
    console: {
      log: (...a) => logs.push({ level: 'INFO', msg: a.map(String).join(' '), time: currentNowMs }),
      info: (...a) => logs.push({ level: 'INFO', msg: a.map(String).join(' '), time: currentNowMs }),
      warn: (...a) => logs.push({ level: 'WARN', msg: a.map(String).join(' '), time: currentNowMs }),
      error: (...a) => logs.push({ level: 'ERROR', msg: a.map(String).join(' '), time: currentNowMs }),
    },
    Date: ClockDate,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    Map,
    Set,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    encodeURI,
    decodeURI,
  };
  sandbox.globalThis = sandbox;

  const vmContext = vm.createContext(sandbox);
  for (const file of gsFiles) {
    const code = fs.readFileSync(path.join(srcDir, file), 'utf8');
    vm.runInContext(code, vmContext, { filename: file });
  }

  function callGas(fnName, ...args) {
    const fn = vmContext[fnName];
    if (typeof fn !== 'function') {
      throw new Error(`[E2E Harness] Global GAS function "${fnName}" is not defined in ${srcDir}`);
    }
    const serializedArgs = args.map((a) => (a === undefined ? undefined : deepClone(a)));
    const result = fn.apply(vmContext, serializedArgs);
    if (result && (result._isHtmlOutput || result._isTextOutput)) {
      return result;
    }
    return result === undefined ? undefined : deepClone(result);
  }

  function renderWebApp(queryParams = {}) {
    const doGetFn = vmContext.doGet;
    if (typeof doGetFn !== 'function') {
      throw new Error('[E2E Harness] doGet() is not defined');
    }
    const output = doGetFn.call(vmContext, { parameter: queryParams || {} });
    if (!output || typeof output.getContent !== 'function') {
      throw new Error('[E2E Harness] doGet() did not return an HtmlOutput');
    }
    const html = output.getContent();
    return {
      html,
      metaTags: typeof output.getMetaTags === 'function' ? output.getMetaTags() : [],
      title: typeof output.getTitle === 'function' ? output.getTitle() : '',
      xFrameOptionsMode: typeof output.getXFrameOptionsMode === 'function' ? output.getXFrameOptionsMode() : 'DEFAULT',
      extracted: extractHtmlAssets(html),
    };
  }

  const env = {
    srcDir,
    gas: vmContext,
    call: callGas,
    renderWebApp,
    loadHtmlApp: (qp = {}) => renderWebApp(qp),
    spreadsheet: SpreadsheetApp,
    drive: DriveApp,
    cache: CacheService,
    properties: PropertiesService,
    lock: LockService,
    stats,
    locks: locksState,
    hooks,
    logs,
    clock: {
      now: () => currentNowMs,
      setNow(dateOrMs) {
        currentNowMs = typeof dateOrMs === 'number' ? dateOrMs : Date.parse(dateOrMs);
      },
      advanceSeconds(sec) {
        currentNowMs += Number(sec) * 1000;
      },
    },
    setActiveUser(email) { activeUserEmail = String(email || ''); },
    setEffectiveUser(email) { effectiveUserEmail = String(email || ''); },
    setScriptProperties(obj, clearOthers = false) {
      scriptProperties.setProperties(obj, clearOthers);
    },
    inspectSheet(sheetName) {
      const s = activeSpreadsheet.getSheetByName(sheetName);
      if (!s) {
        return { exists: false, rows: [], numberFormats: [], lastRow: 0, lastCol: 0 };
      }
      const lr = s.getLastRow();
      const lc = s.getLastColumn();
      if (lr === 0 || lc === 0) {
        return { exists: true, rows: [], numberFormats: [], lastRow: 0, lastCol: 0 };
      }
      const r = s.getRange(1, 1, lr, lc);
      return {
        exists: true,
        rows: r.getValues(),
        numberFormats: r.getNumberFormats(),
        lastRow: lr,
        lastCol: lc,
      };
    },
    inspectSpreadsheet(id) {
      const ss = spreadsheets.get(String(id));
      if (!ss) return { exists: false, sheets: {} };
      const sheetsOut = {};
      for (const s of ss.getSheets()) {
        const lr = s.getLastRow();
        const lc = s.getLastColumn();
        sheetsOut[s.getName()] = lr > 0 && lc > 0 ? s.getRange(1, 1, lr, lc).getValues() : [];
      }
      return { exists: true, id: ss.getId(), name: ss.getName(), sheets: sheetsOut };
    },
    inspectDrive() {
      const folders = [];
      const files = [];
      const trashedFiles = [];
      for (const n of driveNodes.values()) {
        const parentNames = n.parents.map((p) => p.name);
        if (n.type === 'folder') {
          folders.push({ id: n.id, name: n.name, trashed: n.trashed, parents: parentNames });
        } else {
          const item = {
            id: n.id,
            name: n.name,
            mimeType: n.mimeType,
            size: n.blob._getSize(),
            trashed: n.trashed,
            parents: parentNames,
            sharingAccess: n.sharingAccess,
            sharingPermission: n.sharingPermission,
          };
          files.push(item);
          if (n.trashed) trashedFiles.push(item);
        }
      }
      return { root: rootFolder.id, folders, files, trashedFiles };
    },
    inspectCache() {
      const scriptKeys = [];
      const sizesBytes = {};
      for (const [k, rec] of scriptCache._entries.entries()) {
        if (currentNowMs < rec.expiresAt) {
          scriptKeys.push(k);
          sizesBytes[k] = Buffer.byteLength(rec.value, 'utf8');
        }
      }
      return { scriptKeys, sizesBytes, itemCount: scriptKeys.length };
    },
    createBrowserSession(deviceOptions = {}) {
      return createBrowserSession(env, deviceOptions);
    },
    reset() {
      return createGasEnvironment(options);
    },
  };

  return env;
}

// ============================================================================
// CSS AST Parser & Asset Extractor
// ============================================================================

function extractHtmlAssets(html) {
  const styles = [];
  const scripts = [];
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = styleRe.exec(html)) !== null) {
    styles.push(m[1]);
  }
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  while ((m = scriptRe.exec(html)) !== null) {
    const attrs = m[1] || '';
    if (!/\bsrc\s*=/i.test(attrs)) {
      scripts.push(m[2]);
    }
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const bodyHtml = bodyMatch ? bodyMatch[1] : html;
  return {
    stylesText: styles.join('\n'),
    scripts,
    bodyHtml,
  };
}

function parseCssDeclarations(block) {
  const decls = {};
  const parts = block.split(';');
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (prop) decls[prop] = val;
  }
  return decls;
}

function parseCssRules(stylesText) {
  const cleaned = String(stylesText || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];

  function walkBlock(src, media) {
    let i = 0;
    while (i < src.length) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (i >= src.length) break;

      const braceOpen = src.indexOf('{', i);
      if (braceOpen < 0) break;
      const header = src.slice(i, braceOpen).trim();

      let depth = 1;
      let j = braceOpen + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
        j++;
      }
      const inner = src.slice(braceOpen + 1, j - 1);

      if (/^@media\b/i.test(header)) {
        const cond = header.replace(/^@media\b/i, '').trim();
        walkBlock(inner, media ? `${media} and ${cond}` : cond);
      } else if (/^@(keyframes|font-face|supports)\b/i.test(header)) {
        if (/^@supports\b/i.test(header)) {
          walkBlock(inner, media);
        }
      } else {
        const selectors = header.split(',').map((s) => s.trim()).filter(Boolean);
        const declarations = parseCssDeclarations(inner);
        rules.push({ media: media || null, selectors, selectorText: header, declarations });
      }
      i = j;
    }
  }

  walkBlock(cleaned, null);

  return {
    rules,
    findRules({ mediaRegex, selectorRegex, prop, valueRegex } = {}) {
      return rules.filter((r) => {
        if (mediaRegex) {
          if (!r.media || !mediaRegex.test(r.media)) return false;
        }
        if (selectorRegex) {
          if (!selectorRegex.test(r.selectorText) && !r.selectors.some((s) => selectorRegex.test(s))) {
            return false;
          }
        }
        if (prop) {
          const val = r.declarations[prop.toLowerCase()];
          if (val === undefined) return false;
          if (valueRegex && !valueRegex.test(val)) return false;
        }
        return true;
      });
    },
    getNumericPx(value) {
      if (value === undefined || value === null) return null;
      const str = String(value).trim().toLowerCase();
      const pxMatch = /^(-?\d+(?:\.\d+)?)px\b/.exec(str);
      if (pxMatch) return Number(pxMatch[1]);
      const remMatch = /^(-?\d+(?:\.\d+)?)rem\b/.exec(str);
      if (remMatch) return Number(remMatch[1]) * 16;
      const emMatch = /^(-?\d+(?:\.\d+)?)em\b/.exec(str);
      if (emMatch) return Number(emMatch[1]) * 16;
      if (/^0$/.test(str)) return 0;
      return null;
    },
  };
}

// ============================================================================
// Lightweight DOM + Browser Node VM + Canvas + google.script.run Bridge
// ============================================================================

function parseAttrString(attrText) {
  const attrs = {};
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    attrs[name] = decodeHtmlEntities(val);
  }
  return attrs;
}

function createLightweightDom(bodyHtml, options = {}) {
  const canvasHistory = [];
  const docListeners = new Map();

  function parseCssInline(str) {
    const map = {};
    for (const part of String(str || '').split(';')) {
      const idx = part.indexOf(':');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) map[k] = v;
    }
    return map;
  }

  function makeStyleProxy(el) {
    const map = parseCssInline(el._attrs.style || '');
    const toKebab = (p) => String(p).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
    const proxy = new Proxy(map, {
      get(target, prop) {
        if (prop === 'setProperty') return (k, v) => { target[String(k).toLowerCase()] = String(v); };
        if (prop === 'removeProperty') return (k) => { delete target[String(k).toLowerCase()]; };
        if (prop === 'getPropertyValue') return (k) => target[String(k).toLowerCase()] || '';
        if (prop === 'cssText') {
          return Object.entries(target).map(([k, v]) => `${k}: ${v}`).join('; ');
        }
        const key = toKebab(prop);
        return target[key] !== undefined ? target[key] : (target[prop] || '');
      },
      set(target, prop, val) {
        if (prop === 'cssText') {
          for (const k of Object.keys(target)) delete target[k];
          Object.assign(target, parseCssInline(val));
          return true;
        }
        target[toKebab(prop)] = String(val);
        return true;
      },
    });
    return proxy;
  }

  function createTextNode(text) {
    return {
      nodeType: 3,
      _text: String(text),
      parentNode: null,
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ''); },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
    };
  }

  function createElement(tagName) {
    const tag = String(tagName).toLowerCase();
    const attrs = {};
    const children = [];
    const listeners = new Map();
    let _value = '';
    let _checked = false;
    let _files = [];
    let _selectedIndex = -1;

    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      _tag: tag,
      _attrs: attrs,
      children: [],
      childNodes: children,
      parentNode: null,
      ownerDocument: null,
      style: null,
      _listeners: listeners,
      get id() { return attrs.id || ''; },
      set id(v) { attrs.id = String(v); },
      get className() { return attrs.class || ''; },
      set className(v) { attrs.class = String(v); },
      get type() { return attrs.type || (tag === 'button' ? 'submit' : 'text'); },
      set type(v) { attrs.type = String(v); },
      get name() { return attrs.name || ''; },
      set name(v) { attrs.name = String(v); },
      get href() { return attrs.href || ''; },
      set href(v) { attrs.href = String(v); },
      get src() { return attrs.src || ''; },
      set src(v) { attrs.src = String(v); },
      get disabled() { return Object.prototype.hasOwnProperty.call(attrs, 'disabled') && attrs.disabled !== 'false'; },
      set disabled(v) { if (v) attrs.disabled = ''; else delete attrs.disabled; },
      get hidden() { return Object.prototype.hasOwnProperty.call(attrs, 'hidden'); },
      set hidden(v) { if (v) attrs.hidden = ''; else delete attrs.hidden; },
      get value() {
        if (tag === 'select') {
          const opts = el.options;
          const sel = opts.find((o) => o.selected);
          if (sel) return sel.value;
          return opts[0] ? opts[0].value : _value;
        }
        return _value || attrs.value || '';
      },
      set value(v) {
        _value = String(v ?? '');
        attrs.value = _value;
        if (tag === 'select') {
          const opts = el.options;
          opts.forEach((o, idx) => {
            o.selected = (o.value === _value);
            if (o.selected) _selectedIndex = idx;
          });
        }
      },
      get checked() { return _checked || Object.prototype.hasOwnProperty.call(attrs, 'checked'); },
      set checked(v) { _checked = Boolean(v); if (_checked) attrs.checked = ''; else delete attrs.checked; },
      get selected() { return Object.prototype.hasOwnProperty.call(attrs, 'selected'); },
      set selected(v) { if (v) attrs.selected = ''; else delete attrs.selected; },
      get options() {
        return el.querySelectorAll('option');
      },
      get selectedIndex() {
        if (tag !== 'select') return -1;
        const opts = el.options;
        const idx = opts.findIndex((o) => o.selected);
        return idx >= 0 ? idx : _selectedIndex;
      },
      set selectedIndex(idx) {
        _selectedIndex = Number(idx);
        const opts = el.options;
        opts.forEach((o, i) => { o.selected = (i === _selectedIndex); });
        if (opts[_selectedIndex]) _value = opts[_selectedIndex].value;
      },
      get files() { return _files; },
      set files(f) { _files = Array.isArray(f) ? f : Array.from(f || []); },
      get width() { return Number(attrs.width || 300); },
      set width(v) { attrs.width = String(v); },
      get height() { return Number(attrs.height || 150); },
      set height(v) { attrs.height = String(v); },
      get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; },
      get nextElementSibling() {
        if (!this.parentNode) return null;
        const sibs = this.parentNode.children;
        const idx = sibs.indexOf(this);
        return idx >= 0 && idx + 1 < sibs.length ? sibs[idx + 1] : null;
      },
      get previousElementSibling() {
        if (!this.parentNode) return null;
        const sibs = this.parentNode.children;
        const idx = sibs.indexOf(this);
        return idx > 0 ? sibs[idx - 1] : null;
      },
      get textContent() {
        if (tag === 'style' || tag === 'script') {
          return children.map((c) => c.textContent).join('');
        }
        return children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        children.length = 0;
        el.children.length = 0;
        if (v !== null && v !== undefined && String(v) !== '') {
          el.appendChild(createTextNode(String(v)));
        }
      },
      get innerText() { return this.textContent; },
      set innerText(v) { this.textContent = v; },
      get innerHTML() {
        return children.map(serializeNode).join('');
      },
      set innerHTML(html) {
        children.length = 0;
        el.children.length = 0;
        const parsed = parseHtmlFragment(String(html || ''));
        for (const child of parsed) {
          el.appendChild(child);
        }
      },
      get outerHTML() { return serializeNode(el); },
      getAttribute(name) {
        const k = String(name).toLowerCase();
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      setAttribute(name, val) {
        const k = String(name).toLowerCase();
        attrs[k] = String(val);
        if (k === 'value') {
          _value = String(val);
          if (!Object.prototype.hasOwnProperty.call(el, '_defaultValue')) {
            el._defaultValue = String(val);
          }
        }
        if (k === 'checked' && !Object.prototype.hasOwnProperty.call(el, '_defaultChecked')) {
          el._defaultChecked = true;
        }
        if (k === 'style') el.style.cssText = String(val);
      },
      removeAttribute(name) {
        const k = String(name).toLowerCase();
        delete attrs[k];
      },
      hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, String(name).toLowerCase());
      },
      appendChild(node) {
        if (!node) return node;
        if (node.nodeType === 11) {
          const list = [...node.childNodes];
          for (const c of list) el.appendChild(c);
          return node;
        }
        if (node.parentNode) node.parentNode.removeChild(node);
        node.parentNode = el;
        children.push(node);
        if (node.nodeType === 1) el.children.push(node);
        return node;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return el.appendChild(newNode);
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = children.indexOf(refNode);
        if (idx < 0) return el.appendChild(newNode);
        newNode.parentNode = el;
        children.splice(idx, 0, newNode);
        syncElementChildren();
        return newNode;
      },
      removeChild(node) {
        const idx = children.indexOf(node);
        if (idx >= 0) {
          children.splice(idx, 1);
          node.parentNode = null;
          syncElementChildren();
        }
        return node;
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
      replaceChildren(...nodes) {
        children.length = 0;
        el.children.length = 0;
        for (const n of nodes) {
          el.appendChild(typeof n === 'string' ? createTextNode(n) : n);
        }
      },
      cloneNode(deep = false) {
        const copy = createElement(tag);
        for (const [k, v] of Object.entries(attrs)) copy.setAttribute(k, v);
        if (deep) {
          for (const c of children) {
            copy.appendChild(c.nodeType === 1 ? c.cloneNode(true) : createTextNode(c.textContent));
          }
        }
        return copy;
      },
      addEventListener(type, fn) {
        const t = String(type);
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(String(type));
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(evt) {
        const eventObj = typeof evt === 'string' ? { type: evt } : { ...evt };
        eventObj.target = eventObj.target || el;
        eventObj.preventDefault = eventObj.preventDefault || (() => { eventObj.defaultPrevented = true; });
        eventObj.stopPropagation = eventObj.stopPropagation || (() => { eventObj.cancelBubble = true; });
        let cur = el;
        while (cur) {
          eventObj.currentTarget = cur;
          const map = cur._listeners || (cur === doc ? docListeners : null);
          const list = map ? map.get(eventObj.type) : null;
          if (list) {
            for (const fn of [...list]) {
              fn.call(cur, eventObj);
            }
          }
          if (eventObj.cancelBubble) break;
          cur = cur.parentNode || (cur === doc.documentElement ? doc : null);
        }
        return !eventObj.defaultPrevented;
      },
      click() {
        if (el.disabled) return;
        el.dispatchEvent({ type: 'click', bubbles: true });
        if (tag === 'button' && el.type === 'submit') {
          const form = el.closest('form');
          if (form) form.dispatchEvent({ type: 'submit', bubbles: true });
        }
      },
      focus() {
        doc.activeElement = el;
        el.dispatchEvent({ type: 'focus', bubbles: false });
        el.dispatchEvent({ type: 'focusin', bubbles: true });
      },
      blur() {
        if (doc.activeElement === el) doc.activeElement = doc.body;
        el.dispatchEvent({ type: 'blur', bubbles: false });
        el.dispatchEvent({ type: 'focusout', bubbles: true });
      },
      submit() {
        el.dispatchEvent({ type: 'submit', bubbles: true });
      },
      reset() {
        const controls = el.querySelectorAll('input, select, textarea');
        for (const ctrl of controls) {
          if (ctrl._tag === 'select') {
            ctrl.selectedIndex = 0;
          } else if (ctrl.type === 'checkbox' || ctrl.type === 'radio') {
            ctrl.checked = Boolean(ctrl._defaultChecked);
          } else {
            ctrl.value = ctrl._defaultValue !== undefined ? ctrl._defaultValue : '';
          }
        }
      },
      matches(sel) { return matchesSelector(el, sel); },
      closest(sel) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) { return queryAll(el, sel)[0] || null; },
      querySelectorAll(sel) { return queryAll(el, sel); },
      getElementsByTagName(t) {
        const upper = String(t).toUpperCase();
        return collectElements(el, (n) => upper === '*' || n.tagName === upper);
      },
      getElementsByClassName(cls) {
        const parts = String(cls).trim().split(/\s+/).filter(Boolean);
        return collectElements(el, (n) => parts.every((p) => n.classList.contains(p)));
      },
      getBoundingClientRect: () => ({ top: 0, left: 0, right: 100, bottom: 44, width: 100, height: 44 }),
    };

    function syncElementChildren() {
      el.children.length = 0;
      for (const c of children) {
        if (c.nodeType === 1) el.children.push(c);
      }
    }

    el.style = makeStyleProxy(el);
    el.classList = {
      add(...cls) {
        const set = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
        for (const c of cls) if (c) set.add(String(c));
        attrs.class = Array.from(set).join(' ');
      },
      remove(...cls) {
        const set = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
        for (const c of cls) set.delete(String(c));
        attrs.class = Array.from(set).join(' ');
      },
      toggle(c, force) {
        const has = this.contains(c);
        const next = force !== undefined ? Boolean(force) : !has;
        if (next) this.add(c);
        else this.remove(c);
        return next;
      },
      contains(c) {
        return (attrs.class || '').split(/\s+/).filter(Boolean).includes(String(c));
      },
    };
    el.dataset = new Proxy({}, {
      get(_, prop) {
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        return attrs[attrKey];
      },
      set(_, prop, val) {
        const attrKey = 'data-' + String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        attrs[attrKey] = String(val);
        return true;
      },
    });

    if (tag === 'canvas') {
      const record = {
        el,
        maxWidth: 0,
        maxHeight: 0,
        alphaOption: null,
        drawCalls: 0,
        toDataUrlCalls: [],
        get finalWidth() { return Number(attrs.width || 0); },
        get finalHeight() { return Number(attrs.height || 0); },
      };
      canvasHistory.push(record);

      el.getContext = (kind, ctxOpts = {}) => {
        if (kind !== '2d') return null;
        if (ctxOpts && Object.prototype.hasOwnProperty.call(ctxOpts, 'alpha')) {
          record.alphaOption = ctxOpts.alpha;
        }
        return {
          fillStyle: '#000',
          fillRect() {},
          clearRect() {},
          drawImage(img, ...rest) {
            void img; void rest;
            record.drawCalls++;
            const w = Number(attrs.width || 0);
            const h = Number(attrs.height || 0);
            if (w > record.maxWidth) record.maxWidth = w;
            if (h > record.maxHeight) record.maxHeight = h;
          },
        };
      };
      el.toDataURL = (mime = 'image/png', quality = 0.92) => {
        const m = String(mime || 'image/png').toLowerCase();
        record.toDataUrlCalls.push({ mime: m, quality, width: el.width, height: el.height });
        if (typeof options.onCanvasToDataURL === 'function') {
          return options.onCanvasToDataURL(m, quality, el);
        }
        if (m === 'image/webp') return 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAQAcJaQAA3AA/v3AgAA=';
        if (m === 'image/jpeg') return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof';
        return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      };
      el.toBlob = (cb, mime = 'image/png', quality = 0.92) => {
        const dataUrl = el.toDataURL(mime, quality);
        const base64 = dataUrl.split(',')[1] || '';
        const buf = Buffer.from(base64, 'base64');
        const outMime = dataUrl.slice(5, dataUrl.indexOf(';'));
        cb({ size: buf.length, type: outMime, arrayBuffer: async () => buf.buffer });
      };
    }

    return el;
  }

  function serializeNode(node) {
    if (node.nodeType === 3) return escapeHtmlStr(node._text);
    const attrsStr = Object.entries(node._attrs)
      .map(([k, v]) => (v === '' ? k : `${k}="${escapeHtmlStr(v)}"`))
      .join(' ');
    const open = attrsStr ? `<${node._tag} ${attrsStr}>` : `<${node._tag}>`;
    if (VOID_HTML_TAGS.has(node._tag)) return open;
    return `${open}${node.childNodes.map(serializeNode).join('')}</${node._tag}>`;
  }

  function parseHtmlFragment(html) {
    const rootNodes = [];
    const stack = [{ childNodes: rootNodes, appendChild(n) { n.parentNode = null; rootNodes.push(n); } }];
    const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*?)?)\s*(\/?)>/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRe.exec(html)) !== null) {
      if (match.index > lastIndex) {
        const txt = decodeHtmlEntities(html.slice(lastIndex, match.index));
        if (txt) stack[stack.length - 1].appendChild(createTextNode(txt));
      }

      if (match[0].startsWith('<!--')) {
        lastIndex = tokenRe.lastIndex;
        continue;
      }

      if (match[1]) {
        const closeTag = match[1].toLowerCase();
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i]._tag === closeTag) {
            stack.length = i;
            break;
          }
        }
        lastIndex = tokenRe.lastIndex;
        continue;
      }

      const tag = match[2].toLowerCase();
      const attrText = match[3] || '';
      const selfClosing = match[4] === '/' || VOID_HTML_TAGS.has(tag);
      const el = createElement(tag);
      const parsedAttrs = parseAttrString(attrText);
      for (const [k, v] of Object.entries(parsedAttrs)) {
        el.setAttribute(k, v);
      }
      stack[stack.length - 1].appendChild(el);

      if ((tag === 'script' || tag === 'style') && !selfClosing) {
        const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
        const rest = html.slice(tokenRe.lastIndex);
        const endMatch = closeRe.exec(rest);
        if (endMatch) {
          const inner = rest.slice(0, endMatch.index);
          if (inner) el.appendChild(createTextNode(inner));
          tokenRe.lastIndex += endMatch.index + endMatch[0].length;
        }
      } else if (!selfClosing) {
        stack.push(el);
      }

      lastIndex = tokenRe.lastIndex;
    }

    if (lastIndex < html.length) {
      const tail = decodeHtmlEntities(html.slice(lastIndex));
      if (tail) stack[stack.length - 1].appendChild(createTextNode(tail));
    }
    return rootNodes;
  }

  function collectElements(root, predicate, out = []) {
    for (const child of root.children) {
      if (predicate(child)) out.push(child);
      collectElements(child, predicate, out);
    }
    return out;
  }

  function matchesSimpleSelector(el, simple) {
    let s = simple.trim();
    if (!s) return true;
    let negated = false;
    const notMatch = /:not\(([^)]+)\)/.exec(s);
    if (notMatch) {
      if (matchesSimpleSelector(el, notMatch[1])) return false;
      s = s.replace(notMatch[0], '');
    }
    if (s.includes(':checked')) {
      if (!el.checked) return false;
      s = s.replace(/:checked/g, '');
    }
    if (s.includes(':disabled')) {
      if (!el.disabled) return false;
      s = s.replace(/:disabled/g, '');
    }
    if (s.includes(':enabled')) {
      if (el.disabled) return false;
      s = s.replace(/:enabled/g, '');
    }
    const attrRe = /\[([^\]]+)\]/g;
    let am;
    while ((am = attrRe.exec(s)) !== null) {
      const expr = am[1].trim();
      const opMatch = /^([^\s~|^$*=]+)\s*([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))(?:\s+([iI]))?$/.exec(expr);
      if (!opMatch) {
        if (!el.hasAttribute(expr)) return false;
      } else {
        const attrName = opMatch[1].toLowerCase();
        const op = opMatch[2];
        const expected = opMatch[3] ?? opMatch[4] ?? opMatch[5] ?? '';
        const caseInsensitive = Boolean(opMatch[6]);
        const actualRaw = el.getAttribute(attrName);
        if (actualRaw === null) return false;
        const actual = caseInsensitive ? actualRaw.toLowerCase() : actualRaw;
        const target = caseInsensitive ? expected.toLowerCase() : expected;
        if (op === '=' && actual !== target) return false;
        if (op === '*=' && !actual.includes(target)) return false;
        if (op === '^=' && !actual.startsWith(target)) return false;
        if (op === '$=' && !actual.endsWith(target)) return false;
        if (op === '~=' && !actual.split(/\s+/).includes(target)) return false;
        if (op === '|=' && actual !== target && !actual.startsWith(`${target}-`)) return false;
      }
    }
    s = s.replace(/\[[^\]]+\]/g, '');

    const idMatches = s.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const im of idMatches) {
      if (el.id !== im.slice(1)) return false;
    }
    s = s.replace(/#[a-zA-Z0-9_-]+/g, '');

    const clsMatches = s.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const cm of clsMatches) {
      if (!el.classList.contains(cm.slice(1))) return false;
    }
    s = s.replace(/\.[a-zA-Z0-9_-]+/g, '').trim();

    if (s && s !== '*') {
      if (el._tag !== s.toLowerCase()) return false;
    }
    void negated;
    return true;
  }

  function matchesSelector(el, selector) {
    const groups = splitSelectorGroups(selector);
    return groups.some((group) => matchesComplexSelector(el, group));
  }

  function splitSelectorGroups(selector) {
    const out = [];
    let cur = '';
    let bracketDepth = 0;
    let parenDepth = 0;
    for (const ch of String(selector)) {
      if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      if (ch === ',' && bracketDepth === 0 && parenDepth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function tokenizeComplexSelector(sel) {
    const tokens = [];
    let cur = '';
    let bracketDepth = 0;
    let parenDepth = 0;
    const str = sel.trim();
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);

      if (bracketDepth === 0 && parenDepth === 0 && (ch === '>' || /\s/.test(ch))) {
        if (cur) { tokens.push(cur); cur = ''; }
        if (ch === '>') {
          if (tokens[tokens.length - 1] !== '>') tokens.push('>');
        } else if (tokens.length && tokens[tokens.length - 1] !== ' ' && tokens[tokens.length - 1] !== '>') {
          tokens.push(' ');
        }
      } else {
        cur += ch;
      }
    }
    if (cur) tokens.push(cur);
    return tokens;
  }

  function matchesComplexSelector(el, sel) {
    const parts = tokenizeComplexSelector(sel);
    if (!parts.length) return false;
    let idx = parts.length - 1;
    if (!matchesSimpleSelector(el, parts[idx])) return false;
    idx--;
    let cur = el;
    while (idx >= 0) {
      const comb = parts[idx];
      idx--;
      const targetSel = parts[idx];
      idx--;
      if (comb === '>') {
        cur = cur.parentElement;
        if (!cur || !matchesSimpleSelector(cur, targetSel)) return false;
      } else {
        let p = cur.parentElement;
        let matched = false;
        while (p) {
          if (matchesSimpleSelector(p, targetSel)) {
            cur = p;
            matched = true;
            break;
          }
          p = p.parentElement;
        }
        if (!matched) return false;
      }
    }
    return true;
  }

  function queryAll(root, selector) {
    return collectElements(root, (el) => matchesSelector(el, selector));
  }

  const htmlRoot = createElement('html');
  const headEl = createElement('head');
  const bodyEl = createElement('body');
  htmlRoot.appendChild(headEl);
  htmlRoot.appendChild(bodyEl);
  bodyEl.innerHTML = bodyHtml || '';

  const doc = {
    nodeType: 9,
    documentElement: htmlRoot,
    head: headEl,
    body: bodyEl,
    activeElement: bodyEl,
    readyState: 'complete',
    createElement(tag) {
      const el = createElement(tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode,
    createDocumentFragment() {
      const frag = {
        nodeType: 11,
        childNodes: [],
        children: [],
        appendChild(n) {
          n.parentNode = frag;
          frag.childNodes.push(n);
          if (n.nodeType === 1) frag.children.push(n);
          return n;
        },
      };
      return frag;
    },
    getElementById(id) {
      const target = String(id);
      return collectElements(htmlRoot, (el) => el.id === target)[0] || null;
    },
    querySelector: (sel) => queryAll(htmlRoot, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(htmlRoot, sel),
    getElementsByTagName: (t) => htmlRoot.getElementsByTagName(t),
    getElementsByClassName: (c) => htmlRoot.getElementsByClassName(c),
    addEventListener(type, fn) {
      const t = String(type);
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(String(type));
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const eventObj = typeof evt === 'string' ? { type: evt } : { ...evt };
      const list = docListeners.get(eventObj.type) || [];
      for (const fn of [...list]) fn.call(doc, eventObj);
      return true;
    },
  };

  return {
    document: doc,
    canvasHistory,
  };
}

function createBrowserSession(gasEnv, deviceOptions = {}) {
  const profile = deviceOptions.profile || 'desktop';
  const rendered = gasEnv.renderWebApp(deviceOptions.queryParams || {});
  const cssAst = parseCssRules(rendered.extracted.stylesText);

  const profiles = {
    desktop: {
      width: 1280,
      height: 800,
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      webpSupported: true,
    },
    'ios-safari': {
      width: 390,
      height: 844,
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      webpSupported: false, // Safari returns PNG when asked for image/webp
    },
    'android-budget': {
      width: 360,
      height: 780,
      ua: 'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
      webpSupported: true,
    },
  };

  const cfg = profiles[profile] || profiles.desktop;
  let innerWidth = deviceOptions.innerWidth || cfg.width;
  let innerHeight = deviceOptions.innerHeight || cfg.height;
  let heicDecodeFails = Boolean(deviceOptions.heicDecodeFails);

  const blobUrlStats = { created: 0, revoked: 0, activeUrls: new Set() };
  let nextBlobUrlSeq = 1;

  const { document, canvasHistory } = createLightweightDom(rendered.extracted.bodyHtml, {
    onCanvasToDataURL(mime, quality, el) {
      void quality; void el;
      if (mime === 'image/webp') {
        if (cfg.webpSupported) {
          return 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAQAcJaQAA3AA/v3AgAA=';
        }
        // iOS Safari WebP trap: silently falls back to PNG!
        return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      }
      if (mime === 'image/jpeg') {
        return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof';
      }
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    },
  });

  // Storage (pre-seedable)
  const localMap = new Map(Object.entries(deviceOptions.initialLocalStorage || {}));
  const sessionMap = new Map();
  const makeStorage = (m) => ({
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => { m.clear(); },
    key: (i) => Array.from(m.keys())[i] ?? null,
    get length() { return m.size; },
  });

  // Timers & Async Queue
  let nextTimerId = 1;
  const pendingTimers = [];
  const winListeners = new Map();
  const vvListeners = new Map();
  const rpcLog = [];
  const uncaughtErrors = [];

  const visualViewport = {
    width: innerWidth,
    height: innerHeight,
    offsetTop: 0,
    offsetLeft: 0,
    scale: 1,
    addEventListener(type, fn) {
      if (!vvListeners.has(type)) vvListeners.set(type, []);
      vvListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = vvListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const e = typeof evt === 'string' ? { type: evt } : evt;
      for (const fn of [...(vvListeners.get(e.type) || [])]) fn.call(visualViewport, e);
    },
  };

  function makeRpcRunner(state = { success: null, failure: null, userObj: undefined }) {
    const proxy = new Proxy({}, {
      get(_, prop) {
        if (prop === 'withSuccessHandler') {
          return (fn) => makeRpcRunner({ ...state, success: fn });
        }
        if (prop === 'withFailureHandler') {
          return (fn) => makeRpcRunner({ ...state, failure: fn });
        }
        if (prop === 'withUserObject') {
          return (obj) => makeRpcRunner({ ...state, userObj: obj });
        }
        return (...args) => {
          const fnName = String(prop);
          const clonedArgs = args.map((a) => (a === undefined ? undefined : deepClone(a)));
          pendingTimers.push({
            id: nextTimerId++,
            delay: 0,
            fn: () => {
              try {
                const res = gasEnv.call(fnName, ...clonedArgs);
                rpcLog.push({ fnName, args: clonedArgs, result: res, error: null, time: gasEnv.clock.now() });
                if (typeof state.success === 'function') {
                  state.success(res, state.userObj);
                }
              } catch (err) {
                const msg = err && err.message ? err.message : String(err);
                rpcLog.push({ fnName, args: clonedArgs, result: null, error: msg, time: gasEnv.clock.now() });
                if (typeof state.failure === 'function') {
                  state.failure(new Error(msg), state.userObj);
                } else {
                  uncaughtErrors.push(err);
                }
              }
            },
          });
        };
      },
    });
    return proxy;
  }

  class MockImage {
    constructor() {
      this._src = '';
      this.naturalWidth = 1000;
      this.naturalHeight = 1000;
      this.width = 1000;
      this.height = 1000;
      this.onload = null;
      this.onerror = null;
    }
    set src(val) {
      this._src = String(val);
      const isHeic = /heic|heif/i.test(this._src) || (this._fileMeta && /heic|heif/i.test(this._fileMeta.type + this._fileMeta.name));
      pendingTimers.push({
        id: nextTimerId++,
        delay: 0,
        fn: () => {
          if (heicDecodeFails && isHeic) {
            if (typeof this.onerror === 'function') this.onerror(new Error('HEIC decode failed'));
            return;
          }
          if (this._fileMeta) {
            this.naturalWidth = this._fileMeta.width || 1000;
            this.naturalHeight = this._fileMeta.height || 1000;
            this.width = this.naturalWidth;
            this.height = this.naturalHeight;
          }
          if (typeof this.onload === 'function') this.onload();
        },
      });
    }
    get src() { return this._src; }
  }

  const blobUrlToFile = new Map();
  const dataUrlToFile = new Map();

  class MockEvent {
    constructor(type, init = {}) {
      this.type = String(type);
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.detail = init.detail;
      this.defaultPrevented = false;
      this.cancelBubble = false;
    }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this.cancelBubble = true; }
  }

  class MockFileReader {
    constructor() {
      this.result = null;
      this.onload = null;
      this.onerror = null;
    }
    readAsDataURL(file) {
      pendingTimers.push({
        id: nextTimerId++,
        delay: 0,
        fn: () => {
          if (heicDecodeFails && /heic|heif/i.test((file.type || '') + (file.name || ''))) {
            if (typeof this.onerror === 'function') this.onerror(new Error('HEIC read failed'));
            return;
          }
          const mime = file.type || 'image/jpeg';
          this.result = `data:${mime};base64,/9j/4AAQSkZJRg==`;
          if (file && (file.width || file.height)) {
            dataUrlToFile.set(this.result, file);
          }
          if (typeof this.onload === 'function') this.onload({ target: this });
        },
      });
    }
  }

  const browserSandbox = {
    document,
    navigator: {
      userAgent: cfg.ua,
      platform: profile === 'ios-safari' ? 'iPhone' : (profile === 'android-budget' ? 'Linux armv8l' : 'Win32'),
      maxTouchPoints: profile === 'desktop' ? 0 : 5,
    },
    location: { href: 'https://script.google.com/macros/s/AKfycb_mock/exec', reload() {} },
    localStorage: makeStorage(localMap),
    sessionStorage: makeStorage(sessionMap),
    visualViewport,
    get innerWidth() { return innerWidth; },
    get innerHeight() { return innerHeight; },
    matchMedia(query) {
      const maxW = /\(max-width:\s*(\d+)px\)/.exec(String(query));
      const minW = /\(min-width:\s*(\d+)px\)/.exec(String(query));
      let matches = false;
      if (maxW) matches = innerWidth <= Number(maxW[1]);
      else if (minW) matches = innerWidth >= Number(minW[1]);
      return {
        matches,
        media: query,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      };
    },
    getComputedStyle(el) {
      const inline = el && el.style ? el.style : {};
      return {
        getPropertyValue: (p) => inline[p] || '',
        display: (el && (el.hidden || inline.display === 'none')) ? 'none' : (inline.display || 'block'),
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const e = typeof evt === 'string' ? { type: evt } : evt;
      for (const fn of [...(winListeners.get(e.type) || [])]) fn.call(browserSandbox, e);
    },
    URL: {
      createObjectURL(file) {
        const url = `blob:https://script.google.com/${nextBlobUrlSeq++}`;
        blobUrlStats.created++;
        blobUrlStats.activeUrls.add(url);
        blobUrlToFile.set(url, file);
        return url;
      },
      revokeObjectURL(url) {
        if (blobUrlStats.activeUrls.has(url)) {
          blobUrlStats.activeUrls.delete(url);
          blobUrlStats.revoked++;
        }
      },
    },
    Image: class extends MockImage {
      set src(val) {
        if (blobUrlToFile.has(val)) {
          this._fileMeta = blobUrlToFile.get(val);
        } else if (dataUrlToFile.has(val)) {
          this._fileMeta = dataUrlToFile.get(val);
        }
        super.src = val;
      }
      get src() { return super.src; }
    },
    FileReader: MockFileReader,
    Event: MockEvent,
    CustomEvent: MockEvent,
    URLSearchParams,
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    createImageBitmap: profile === 'ios-safari' && deviceOptions.disableCreateImageBitmap
      ? undefined
      : async (file, opts = {}) => {
        const isHeic = /heic|heif/i.test((file && file.type || '') + (file && file.name || ''));
        if (heicDecodeFails && isHeic) {
          throw new Error('DOMException: The source image could not be decoded (HEIC unsupported).');
        }
        const origW = (file && file.width) || 1200;
        const origH = (file && file.height) || 1600;
        let outW = origW;
        let outH = origH;
        if (opts && opts.resizeWidth && opts.resizeWidth < origW) {
          outW = opts.resizeWidth;
          outH = Math.round((origH * outW) / origW);
        }
        const bitmap = {
          width: outW,
          height: outH,
          resizeWidth: opts ? opts.resizeWidth : undefined,
          closed: false,
          close() { this.closed = true; },
        };
        createdBitmaps.push(bitmap);
        return bitmap;
      },
    google: {
      script: {
        run: makeRpcRunner(),
      },
    },
    setTimeout(fn, delay = 0, ...args) {
      const id = nextTimerId++;
      pendingTimers.push({ id, delay: Number(delay) || 0, fn: () => fn(...args) });
      return id;
    },
    clearTimeout(id) {
      const idx = pendingTimers.findIndex((t) => t.id === id);
      if (idx >= 0) pendingTimers.splice(idx, 1);
    },
    setInterval(fn, delay = 1000) {
      void fn; void delay;
      return nextTimerId++;
    },
    clearInterval() {},
    queueMicrotask,
    requestAnimationFrame(fn) {
      const id = nextTimerId++;
      pendingTimers.push({ id, delay: 0, fn: () => fn(gasEnv.clock.now()) });
      return id;
    },
    alert(msg) { alerts.push(String(msg)); },
    confirm: () => true,
    prompt: () => '',
    console: {
      log: () => {},
      info: () => {},
      warn: () => {},
      error: (...a) => uncaughtErrors.push(new Error(a.map(String).join(' '))),
    },
    Promise,
    Error,
    TypeError,
    Map,
    Set,
    JSON,
    Math,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Intl,
    encodeURIComponent,
    decodeURIComponent,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
  };
  browserSandbox.window = browserSandbox;
  browserSandbox.self = browserSandbox;
  browserSandbox.globalThis = browserSandbox;

  const createdBitmaps = [];
  const alerts = [];
  const browserContext = vm.createContext(browserSandbox);

  for (let i = 0; i < rendered.extracted.scripts.length; i++) {
    try {
      vm.runInContext(rendered.extracted.scripts[i], browserContext, {
        filename: `Scripts_block_${i}.js`,
      });
    } catch (err) {
      uncaughtErrors.push(err);
    }
  }

  async function flushAsync(maxTicks = 40) {
    for (let tick = 0; tick < maxTicks; tick++) {
      await new Promise((resolve) => setImmediate(resolve));
      if (pendingTimers.length === 0) {
        await new Promise((resolve) => setImmediate(resolve));
        if (pendingTimers.length === 0) break;
      }
      const batch = pendingTimers.splice(0, pendingTimers.length);
      batch.sort((a, b) => a.delay - b.delay);
      for (const t of batch) {
        try {
          t.fn();
        } catch (err) {
          uncaughtErrors.push(err);
        }
      }
    }
    await new Promise((resolve) => setImmediate(resolve));
  }

  // Trigger DOMContentLoaded automatically on boot
  document.dispatchEvent({ type: 'DOMContentLoaded' });
  browserSandbox.dispatchEvent({ type: 'load' });

  function isVisible(el) {
    if (!el) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden) return false;
      if (cur.style && cur.style.display === 'none') return false;
      if (cur.classList && (cur.classList.contains('hidden') || cur.classList.contains('d-none'))) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function getVisibleText(rootEl) {
    if (!rootEl) return '';
    if (rootEl.nodeType === 3) return rootEl._text || '';
    if (rootEl.nodeType !== 1) return '';
    if (rootEl._tag === 'script' || rootEl._tag === 'style' || rootEl._tag === 'template') return '';
    if (rootEl.hidden) return '';
    if (rootEl.style && rootEl.style.display === 'none') return '';
    if (rootEl.classList && (rootEl.classList.contains('hidden') || rootEl.classList.contains('d-none'))) return '';
    return rootEl.childNodes.map(getVisibleText).join(' ');
  }

  const session = {
    profile,
    rendered,
    cssAst,
    window: browserSandbox,
    document,
    localStorage: browserSandbox.localStorage,
    canvasHistory,
    createdBitmaps,
    blobUrlStats,
    rpcLog,
    alerts,
    uncaughtErrors,
    flushAsync,
    isVisible,
    getVisibleText,
    setHeicDecodeFails(flag) { heicDecodeFails = Boolean(flag); },
    simulateKeyboardOpen(shrinkRatio = 0.4) {
      const baseH = cfg.height;
      visualViewport.height = Math.round(baseH * (1 - shrinkRatio));
      visualViewport.dispatchEvent({ type: 'resize' });
      browserSandbox.dispatchEvent({ type: 'resize' });
    },
    simulateKeyboardClose() {
      visualViewport.height = cfg.height;
      visualViewport.dispatchEvent({ type: 'resize' });
      browserSandbox.dispatchEvent({ type: 'resize' });
    },
    findTabButton(labelRegex) {
      const candidates = document.querySelectorAll(
        'nav button, nav a, [role="tab"], [data-tab], [data-view], .bottom-nav button, .nav-item, .tab-btn'
      );
      return candidates.find((el) => {
        const txt = (el.textContent || '').trim();
        const dt = el.getAttribute('data-tab') || el.getAttribute('data-view') || '';
        return labelRegex.test(txt) || labelRegex.test(dt);
      }) || null;
    },
    async loginViaUI(email, pin) {
      await flushAsync();
      const emailInput = document.querySelector('input[type="email"], input[name*="email" i], input[id*="email" i], input[placeholder*="email" i]');
      const pinInput = document.querySelector('input[type="password"], input[name*="pin" i], input[id*="pin" i], input[placeholder*="pin" i]');
      if (!emailInput || !pinInput) {
        throw new Error('Login UI email/PIN inputs not found in DOM');
      }
      emailInput.value = email;
      emailInput.dispatchEvent({ type: 'input', bubbles: true });
      pinInput.value = pin;
      pinInput.dispatchEvent({ type: 'input', bubbles: true });

      const form = pinInput.closest('form');
      const submitBtn = (form && form.querySelector('button[type="submit"], button')) ||
        document.querySelector('button[id*="login" i], button[data-action*="login" i]');
      if (form) {
        form.dispatchEvent({ type: 'submit', bubbles: true });
      } else if (submitBtn) {
        submitBtn.click();
      } else {
        throw new Error('Login submit button/form not found in DOM');
      }
      await flushAsync();
    },
    openInstallGuideViaUI() {
      const btns = document.querySelectorAll('button, a');
      const btn = btns.find((b) => /cài đặt|màn hình chính|install|home screen|hướng dẫn/i.test(b.textContent || ''));
      if (!btn) return null;
      btn.click();
      const modals = document.querySelectorAll('[role="dialog"], .modal, [id*="install" i], [data-modal]');
      return modals.find((m) => isVisible(m) && /safari|android|chrome|màn hình chính|home screen/i.test(m.textContent || '')) || modals[0] || null;
    },
    async uploadImageViaUI(file, maSp = null) {
      let fileInput = document.querySelectorAll('input[type="file"]').find((el) => isVisible(el));
      const currentGallerySku = (document.querySelector('#gallery-masp') && document.querySelector('#gallery-masp').value) || '';
      if (!fileInput || (maSp && currentGallerySku !== maSp)) {
        const isNavOrTab = (el) => Boolean(
          el.closest('nav') ||
          el.getAttribute('data-action') === 'switch-tab' ||
          el.hasAttribute('data-tab') ||
          el.classList.contains('tab-btn') ||
          el.classList.contains('nav-item')
        );
        const preferredSelector = maSp
          ? `#tab-products [data-action="open-gallery"][data-masp="${maSp}"], main [data-action="open-gallery"][data-masp="${maSp}"], [data-action="open-gallery"][data-masp="${maSp}"]`
          : '#tab-products [data-action="open-gallery"], main [data-action="open-gallery"], table [data-action="open-gallery"], [data-action="open-gallery"]';
        const preferred = document.querySelectorAll(preferredSelector).find((el) => isVisible(el) && !isNavOrTab(el));
        const galleryBtn = preferred || document.querySelectorAll('#tab-products button, main button, table button, [data-action]').find((el) =>
          isVisible(el) &&
          !isNavOrTab(el) &&
          /ảnh|gallery|thư viện/i.test((el.textContent || '') + ' ' + (el.getAttribute('data-action') || ''))
        );
        if (galleryBtn) {
          galleryBtn.click();
          await flushAsync();
        }
        fileInput = document.querySelectorAll('input[type="file"]').find((el) => isVisible(el)) ||
          document.querySelector('#gallery-file-input') ||
          document.querySelector('input[type="file"]');
      }
      if (!fileInput) throw new Error('File input not found in UI');
      fileInput.files = [file];
      fileInput.dispatchEvent({ type: 'change', bubbles: true });
      const form = fileInput.closest('form') || document.querySelector('#gallery-upload-form');
      if (form) {
        form.dispatchEvent({ type: 'submit', bubbles: true });
      }
      await flushAsync();
    },
    assertNoCostOrProfitLeak(rootEl = document.body, sentinels = []) {
      const text = getVisibleText(rootEl || document.body);
      const forbiddenTokens = [
        'GiaVonApDung',
        'GiaVonBinhQuan',
        'GiaVonThucTe',
        'BienLoiNhuan_%',
        ...sentinels.map(String),
      ];
      const leaked = forbiddenTokens.filter((tok) => tok && text.includes(tok));
      return { leaked, ok: leaked.length === 0 };
    },
    assertXssSafe(containerEl = document.body) {
      const bad = containerEl.querySelectorAll(
        'script[data-injected], img[onerror], svg[onload], [onclick*="alert"], [onclick*="__xss"], a[href^="javascript:"], a[href^="data:text/html"]'
      );
      const xssFlag = browserSandbox.__xss;
      return {
        badCount: bad.length,
        xssFlag,
        ok: bad.length === 0 && xssFlag === undefined,
      };
    },
  };

  return session;
}

// ============================================================================
// Shared Test Helpers (Opaque-Box)
// ============================================================================

function deepHasAnyKey(obj, forbiddenKeys = SENSITIVE_RBAC_KEYS) {
  const found = [];
  const forbidden = new Set(forbiddenKeys);
  function walk(val, pathStr) {
    if (!val || typeof val !== 'object') return;
    if (Array.isArray(val)) {
      val.forEach((item, idx) => walk(item, `${pathStr}[${idx}]`));
      return;
    }
    for (const [k, v] of Object.entries(val)) {
      if (forbidden.has(k)) {
        found.push(`${pathStr}.${k}`);
      }
      walk(v, `${pathStr}.${k}`);
    }
  }
  walk(obj, 'root');
  return found;
}

function createSampleBase64Image(mimeType = 'image/jpeg', byteSize = 128) {
  const buf = Buffer.alloc(byteSize, 0x41);
  return {
    rawBase64: buf.toString('base64'),
    dataUri: `data:${mimeType};base64,${buf.toString('base64')}`,
  };
}

function sheetRowsAsObjects(env, sheetName) {
  const info = env.inspectSheet(sheetName);
  if (!info.exists || info.rows.length < 2) return [];
  const headers = info.rows[0].map((h) => String(h).trim());
  const out = [];
  for (let r = 1; r < info.rows.length; r++) {
    const row = info.rows[r];
    if (row.every((c) => c === '' || c === null || c === undefined)) continue;
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i]; });
    out.push(obj);
  }
  return out;
}

function bootstrapShopEnv(options = {}) {
  const env = createGasEnvironment(options);
  env.setEffectiveUser('owner@shop.vn');
  env.setActiveUser('owner@shop.vn');
  env.call('initDatabase');

  const pq = env.inspectSheet('PhanQuyen');
  if (pq.exists && pq.rows.length === 1) {
    // Seed Owner row (without PIN) so Workspace/Owner Session SSO can bootstrap users via public apiManageUsers
    const headers = pq.rows[0].map(String);
    const ss = env.spreadsheet.getActiveSpreadsheet().getSheetByName('PhanQuyen');
    const row = headers.map((h) => {
      if (h === 'Email') return 'owner@shop.vn';
      if (h === 'HoTen') return 'Shop Owner';
      if (h === 'VaiTro') return 'Admin';
      if (h === 'TrangThai') return 'Active';
      return '';
    });
    ss.appendRow(row);
  }

  let ssoToken = '';
  const sessRes = env.call('apiGetSessionInfo', '');
  if (sessRes && sessRes.ok && sessRes.data && sessRes.data.token) {
    ssoToken = sessRes.data.token;
  }

  const createAdmin = env.call('apiManageUsers', ssoToken, 'create', {
    email: 'admin@shop.vn',
    hoTen: 'Quan Tri Vien',
    vaiTro: 'Admin',
    pin: '1234',
    trangThai: 'Active',
  });
  if (!createAdmin || !createAdmin.ok) {
    // Fallback if initDatabase seeded a different default admin email
    const rows = sheetRowsAsObjects(env, 'PhanQuyen');
    const firstAdmin = rows.find((r) => r.VaiTro === 'Admin');
    if (firstAdmin) {
      env.setActiveUser(firstAdmin.Email);
      const s2 = env.call('apiGetSessionInfo', '');
      ssoToken = (s2 && s2.data && s2.data.token) || '';
      env.call('apiManageUsers', ssoToken, 'create', {
        email: 'admin@shop.vn',
        hoTen: 'Quan Tri Vien',
        vaiTro: 'Admin',
        pin: '1234',
        trangThai: 'Active',
      });
    }
  }

  env.call('apiManageUsers', ssoToken, 'create', {
    email: 'staff@shop.vn',
    hoTen: 'Nhan Vien Ban Hang',
    vaiTro: 'NhanVien',
    pin: '5678',
    trangThai: 'Active',
  });

  // Switch back to realistic consumer @gmail.com Web App behavior (activeUser === "")
  env.setActiveUser('');

  const adminLogin = env.call('apiLogin', 'admin@shop.vn', '1234');
  const staffLogin = env.call('apiLogin', 'staff@shop.vn', '5678');

  return {
    env,
    adminToken: adminLogin && adminLogin.data ? adminLogin.data.token : '',
    staffToken: staffLogin && staffLogin.data ? staffLogin.data.token : '',
    adminLogin,
    staffLogin,
  };
}

module.exports = {
  DEFAULT_SRC_DIR,
  ALLOWED_META_TAGS,
  SENSITIVE_RBAC_KEYS,
  createGasEnvironment,
  createE2EEnv: createGasEnvironment,
  createBrowserSession,
  parseCssRules,
  extractHtmlAssets,
  deepHasAnyKey,
  createSampleBase64Image,
  sheetRowsAsObjects,
  bootstrapShopEnv,
};
