'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function isDateLike(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

function cloneCellValue(v) {
  if (v === null || v === undefined) return '';
  if (isDateLike(v)) return new Date(v.getTime());
  return v;
}

function parseA1Notation(a1, sheet) {
  const s = String(a1 || '').trim();
  const fullColMatch = /^([A-Z]+):([A-Z]+)$/i.exec(s);
  if (fullColMatch) {
    const c1 = colLettersToIndex(fullColMatch[1]);
    const c2 = colLettersToIndex(fullColMatch[2]);
    return {
      row: 1,
      col: Math.min(c1, c2),
      numRows: sheet.getMaxRows(),
      numCols: Math.abs(c2 - c1) + 1,
      isFullColumn: true
    };
  }
  const colFromRowMatch = /^([A-Z]+)(\d+):([A-Z]+)$/i.exec(s);
  if (colFromRowMatch) {
    const c1 = colLettersToIndex(colFromRowMatch[1]);
    const r1 = parseInt(colFromRowMatch[2], 10);
    const c2 = colLettersToIndex(colFromRowMatch[3]);
    return {
      row: r1,
      col: Math.min(c1, c2),
      numRows: Math.max(1, sheet.getMaxRows() - r1 + 1),
      numCols: Math.abs(c2 - c1) + 1,
      isFullColumn: true
    };
  }
  const rectMatch = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/i.exec(s);
  if (rectMatch) {
    const c1 = colLettersToIndex(rectMatch[1]);
    const r1 = parseInt(rectMatch[2], 10);
    const c2 = rectMatch[3] ? colLettersToIndex(rectMatch[3]) : c1;
    const r2 = rectMatch[4] ? parseInt(rectMatch[4], 10) : r1;
    return {
      row: Math.min(r1, r2),
      col: Math.min(c1, c2),
      numRows: Math.abs(r2 - r1) + 1,
      numCols: Math.abs(c2 - c1) + 1,
      isFullColumn: false
    };
  }
  throw new Error('Invalid A1 notation: ' + a1);
}

function colLettersToIndex(letters) {
  const up = letters.toUpperCase();
  let num = 0;
  for (let i = 0; i < up.length; i++) {
    num = num * 26 + (up.charCodeAt(i) - 64);
  }
  return num;
}

function toSignedByteArray(buf) {
  const arr = new Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    arr[i] = b > 127 ? b - 256 : b;
  }
  return arr;
}

function bytesToBuffer(data) {
  if (typeof data === 'string') {
    return Buffer.from(data, 'utf8');
  }
  if (Array.isArray(data)) {
    const u8 = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      u8[i] = data[i] & 0xff;
    }
    return Buffer.from(u8);
  }
  if (Buffer.isBuffer(data)) return data;
  return Buffer.from(String(data || ''), 'utf8');
}

function createGasMocks(options = {}) {
  const srcDir = options.srcDir || path.resolve(__dirname, '..', 'src');
  const htmlFiles = options.htmlFiles || {};

  const state = {
    spreadsheets: new Map(),
    activeSpreadsheetId: null,
    drive: {
      rootFolder: null,
      filesById: new Map(),
      foldersById: new Map(),
      seq: 0
    },
    lock: {
      held: false,
      acquireCount: 0,
      wroteDuringCurrentLock: false,
      flushedDuringCurrentLock: false
    },
    cache: {
      script: new Map(),
      user: new Map(),
      document: new Map()
    },
    properties: {
      script: new Map(),
      user: new Map(),
      document: new Map()
    }
  };

  const controls = {
    activeUserEmail: options.activeUserEmail !== undefined ? options.activeUserEmail : '',
    effectiveUserEmail: options.effectiveUserEmail || 'owner@shop.vn',
    nowMs: options.nowMs !== undefined ? options.nowMs : Date.now(),
    advanceTimeMs(ms) {
      controls.nowMs += Number(ms || 0);
    },
    simulateLockTimeout: false,
    onLockAcquired: null,
    failOnSheetWrite: null,
    failOnFlush: false,
    failOnDriveCreate: false,
    sheetCalls: [],
    singleCellReads: 0,
    singleCellWrites: 0,
    flushCount: 0,
    lockHistory: [],
    driveCalls: [],
    logs: []
  };

  let writeCounter = 0;

  function checkSheetWriteFailure(sheetName, op) {
    writeCounter++;
    const rule = controls.failOnSheetWrite;
    if (!rule) return;
    if (typeof rule === 'function') {
      const res = rule({ sheetName, op, count: writeCounter });
      if (res instanceof Error) throw res;
      if (res) throw new Error('Injected sheet write failure on ' + sheetName);
      return;
    }
    if (typeof rule === 'object') {
      if (rule.sheetName && rule.sheetName !== sheetName) return;
      if (rule.op && rule.op !== op) return;
      if (rule.afterCount && writeCounter < rule.afterCount) return;
      throw new Error(rule.message || ('Injected sheet write failure on ' + sheetName + '.' + op));
    }
  }

  class MockBlob {
    constructor(buffer, contentType, name) {
      this._buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
      this._contentType = contentType || 'application/octet-stream';
      this._name = name || 'file';
    }
    getBytes() {
      return toSignedByteArray(this._buf);
    }
    getDataAsString(charset) {
      return this._buf.toString(charset === 'US-ASCII' ? 'ascii' : 'utf8');
    }
    getContentType() {
      return this._contentType;
    }
    setContentType(ct) {
      this._contentType = ct;
      return this;
    }
    getName() {
      return this._name;
    }
    setName(n) {
      this._name = n;
      return this;
    }
    copyBlob() {
      return new MockBlob(Buffer.from(this._buf), this._contentType, this._name);
    }
  }

  class MockIterator {
    constructor(items) {
      this._items = items.slice();
      this._idx = 0;
    }
    hasNext() {
      return this._idx < this._items.length;
    }
    next() {
      if (!this.hasNext()) throw new Error('Iterator exhausted');
      return this._items[this._idx++];
    }
  }

  class MockFile {
    constructor(id, name, blob, parentFolder) {
      this._id = id;
      this._name = name;
      this._blob = blob;
      this._parentFolder = parentFolder || null;
      this._trashed = false;
      this._sharing = { access: 'PRIVATE', permission: 'NONE' };
    }
    getId() { return this._id; }
    getName() { return this._name; }
    setName(n) { this._name = String(n); return this; }
    getMimeType() { return this._blob.getContentType(); }
    getSize() { return this._blob.getBytes().length; }
    getUrl() { return 'https://drive.google.com/file/d/' + this._id + '/view'; }
    setTrashed(b) {
      this._trashed = Boolean(b);
      controls.driveCalls.push({ op: 'setTrashed', id: this._id, trashed: this._trashed });
      return this;
    }
    isTrashed() { return this._trashed; }
    moveTo(targetFolder) {
      if (this._parentFolder && this._parentFolder._files) {
        const idx = this._parentFolder._files.indexOf(this);
        if (idx !== -1) this._parentFolder._files.splice(idx, 1);
      }
      this._parentFolder = targetFolder;
      if (targetFolder && targetFolder._files && targetFolder._files.indexOf(this) === -1) {
        targetFolder._files.push(this);
      }
      controls.driveCalls.push({ op: 'moveTo', id: this._id, targetFolderId: targetFolder.getId() });
      return this;
    }
    setSharing(access, permission) {
      this._sharing = { access, permission };
      controls.driveCalls.push({ op: 'setSharing', id: this._id, access, permission });
      return this;
    }
    getBlob() {
      return this._blob.copyBlob();
    }
  }

  class MockFolder {
    constructor(id, name, parentFolder) {
      this._id = id;
      this._name = name;
      this._parentFolder = parentFolder || null;
      this._folders = [];
      this._files = [];
      this._trashed = false;
    }
    getId() { return this._id; }
    getName() { return this._name; }
    getUrl() { return 'https://drive.google.com/drive/folders/' + this._id; }
    isTrashed() { return this._trashed; }
    setTrashed(b) { this._trashed = Boolean(b); return this; }
    getFoldersByName(name) {
      controls.driveCalls.push({ op: 'getFoldersByName', parentId: this._id, name });
      return new MockIterator(this._folders.filter((f) => !f.isTrashed() && f.getName() === name));
    }
    createFolder(name) {
      const id = 'fld_' + (++state.drive.seq);
      const fld = new MockFolder(id, String(name), this);
      this._folders.push(fld);
      state.drive.foldersById.set(id, fld);
      controls.driveCalls.push({ op: 'createFolder', parentId: this._id, id, name });
      return fld;
    }
    createFile(blobOrName, content, mimeType) {
      if (controls.failOnDriveCreate) {
        throw new Error('Injected Drive createFile failure');
      }
      let blob;
      let name;
      if (blobOrName instanceof MockBlob || (blobOrName && typeof blobOrName.getBytes === 'function')) {
        blob = blobOrName;
        name = blob.getName() || ('file_' + (state.drive.seq + 1));
      } else {
        name = String(blobOrName || 'untitled');
        blob = new MockBlob(String(content || ''), mimeType || 'text/plain', name);
      }
      const id = 'file_' + (++state.drive.seq);
      const file = new MockFile(id, name, blob, this);
      this._files.push(file);
      state.drive.filesById.set(id, file);
      controls.driveCalls.push({ op: 'createFile', folderId: this._id, id, name, mimeType: blob.getContentType() });
      return file;
    }
    getFiles() {
      return new MockIterator(this._files.filter((f) => !f.isTrashed()));
    }
    getFilesByName(name) {
      return new MockIterator(this._files.filter((f) => !f.isTrashed() && f.getName() === name));
    }
    addFile(file) {
      if (this._files.indexOf(file) === -1) this._files.push(file);
      return this;
    }
    removeFile(file) {
      const idx = this._files.indexOf(file);
      if (idx !== -1) this._files.splice(idx, 1);
      return this;
    }
  }

  const rootFolder = new MockFolder('fld_root', 'My Drive', null);
  state.drive.rootFolder = rootFolder;
  state.drive.foldersById.set('fld_root', rootFolder);

  class MockRange {
    constructor(sheet, row, col, numRows, numCols, isFullColumn) {
      this._sheet = sheet;
      this._row = row;
      this._col = col;
      this._numRows = numRows;
      this._numCols = numCols;
      this._isFullColumn = Boolean(isFullColumn);
    }
    getValues() {
      controls.sheetCalls.push({ sheet: this._sheet._name, op: 'getValues', row: this._row, col: this._col, numRows: this._numRows, numCols: this._numCols, lockHeld: state.lock.held });
      const out = [];
      for (let r = 0; r < this._numRows; r++) {
        const rowArr = [];
        const srcRow = this._sheet._grid[this._row - 1 + r] || [];
        for (let c = 0; c < this._numCols; c++) {
          rowArr.push(cloneCellValue(srcRow[this._col - 1 + c]));
        }
        out.push(rowArr);
      }
      return out;
    }
    getValue() {
      controls.singleCellReads++;
      controls.sheetCalls.push({ sheet: this._sheet._name, op: 'getValue', row: this._row, col: this._col });
      const rArr = this._sheet._grid[this._row - 1] || [];
      return cloneCellValue(rArr[this._col - 1]);
    }
    setValues(values) {
      if (!Array.isArray(values) || values.length !== this._numRows) {
        throw new Error('setValues row count mismatch: expected ' + this._numRows + ', got ' + (values ? values.length : 'null'));
      }
      for (let r = 0; r < values.length; r++) {
        if (!Array.isArray(values[r]) || values[r].length !== this._numCols) {
          throw new Error('setValues col count mismatch at row ' + r);
        }
      }
      checkSheetWriteFailure(this._sheet._name, 'setValues');
      if (state.lock.held) state.lock.wroteDuringCurrentLock = true;
      controls.sheetCalls.push({ sheet: this._sheet._name, op: 'setValues', row: this._row, col: this._col, numRows: this._numRows, numCols: this._numCols, lockHeld: state.lock.held });

      for (let r = 0; r < this._numRows; r++) {
        const absR = this._row - 1 + r;
        while (this._sheet._grid.length <= absR) this._sheet._grid.push([]);
        for (let c = 0; c < this._numCols; c++) {
          const absC = this._col - 1 + c;
          this._sheet._grid[absR][absC] = this._sheet._coerceCellWrite(absR, absC, values[r][c]);
        }
      }
      return this;
    }
    setValue(v) {
      controls.singleCellWrites++;
      checkSheetWriteFailure(this._sheet._name, 'setValue');
      if (state.lock.held) state.lock.wroteDuringCurrentLock = true;
      controls.sheetCalls.push({ sheet: this._sheet._name, op: 'setValue', row: this._row, col: this._col });
      const absR = this._row - 1;
      const absC = this._col - 1;
      while (this._sheet._grid.length <= absR) this._sheet._grid.push([]);
      this._sheet._grid[absR][absC] = this._sheet._coerceCellWrite(absR, absC, v);
      return this;
    }
    setNumberFormat(fmt) {
      const f = String(fmt || '');
      if (this._isFullColumn) {
        for (let c = 0; c < this._numCols; c++) {
          this._sheet._colFormats[this._col - 1 + c] = f;
        }
      }
      for (let r = 0; r < this._numRows; r++) {
        const absR = this._row - 1 + r;
        if (!this._sheet._cellFormats[absR]) this._sheet._cellFormats[absR] = {};
        for (let c = 0; c < this._numCols; c++) {
          this._sheet._cellFormats[absR][this._col - 1 + c] = f;
        }
      }
      return this;
    }
    getNumberFormat() {
      const absR = this._row - 1;
      const absC = this._col - 1;
      if (this._sheet._cellFormats[absR] && this._sheet._cellFormats[absR][absC] !== undefined) {
        return this._sheet._cellFormats[absR][absC];
      }
      return this._sheet._colFormats[absC] || 'General';
    }
    getNumberFormats() {
      const out = [];
      for (let r = 0; r < this._numRows; r++) {
        const absR = this._row - 1 + r;
        const rowOut = [];
        for (let c = 0; c < this._numCols; c++) {
          const absC = this._col - 1 + c;
          const cf = this._sheet._cellFormats[absR] && this._sheet._cellFormats[absR][absC];
          rowOut.push(cf !== undefined ? cf : (this._sheet._colFormats[absC] || 'General'));
        }
        out.push(rowOut);
      }
      return out;
    }
    clearContent() {
      for (let r = 0; r < this._numRows; r++) {
        const absR = this._row - 1 + r;
        if (!this._sheet._grid[absR]) continue;
        for (let c = 0; c < this._numCols; c++) {
          this._sheet._grid[absR][this._col - 1 + c] = '';
        }
      }
      this._sheet._trimTrailingEmptyRows();
      return this;
    }
    setFontWeight() { return this; }
    setBackground() { return this; }
    setFontColor() { return this; }
  }

  class MockSheet {
    constructor(name) {
      this._name = String(name);
      this._grid = [];
      this._frozenRows = 0;
      this._colFormats = {};
      this._cellFormats = {};
    }
    getName() { return this._name; }
    setFrozenRows(n) { this._frozenRows = Number(n || 0); }
    getFrozenRows() { return this._frozenRows; }
    getMaxRows() { return Math.max(1000, this._grid.length); }
    getMaxColumns() { return Math.max(26, this.getLastColumn()); }
    _trimTrailingEmptyRows() {
      while (this._grid.length > 0) {
        const row = this._grid[this._grid.length - 1];
        const hasVal = row && row.some((cell) => cell !== '' && cell !== null && cell !== undefined);
        if (hasVal) break;
        this._grid.pop();
      }
    }
    getLastRow() {
      this._trimTrailingEmptyRows();
      return this._grid.length;
    }
    getLastColumn() {
      let maxC = 0;
      for (let r = 0; r < this._grid.length; r++) {
        const row = this._grid[r];
        if (!row) continue;
        for (let c = row.length - 1; c >= 0; c--) {
          if (row[c] !== '' && row[c] !== null && row[c] !== undefined) {
            if (c + 1 > maxC) maxC = c + 1;
            break;
          }
        }
      }
      return maxC;
    }
    _isTextFormatted(absR, absC) {
      if (this._colFormats[absC] === '@') return true;
      if (this._cellFormats[absR] && this._cellFormats[absR][absC] === '@') return true;
      return false;
    }
    _coerceCellWrite(absR, absC, v) {
      if (v === null || v === undefined) return '';
      if (isDateLike(v)) return new Date(v.getTime());
      if (typeof v === 'string') {
        if (v.startsWith("'")) {
          return v.slice(1);
        }
        if (/^0\d+$/.test(v) && !this._isTextFormatted(absR, absC)) {
          return Number(v);
        }
        return v;
      }
      return v;
    }
    getRange(rowOrA1, col, numRows, numCols) {
      if (typeof rowOrA1 === 'string') {
        const parsed = parseA1Notation(rowOrA1, this);
        return new MockRange(this, parsed.row, parsed.col, parsed.numRows, parsed.numCols, parsed.isFullColumn);
      }
      const r = Number(rowOrA1);
      const c = Number(col);
      const nr = numRows === undefined ? 1 : Number(numRows);
      const nc = numCols === undefined ? 1 : Number(numCols);
      if (!Number.isInteger(r) || r < 1 || !Number.isInteger(c) || c < 1 || nr < 1 || nc < 1) {
        throw new Error('Invalid getRange bounds: ' + [rowOrA1, col, numRows, numCols].join(','));
      }
      return new MockRange(this, r, c, nr, nc, false);
    }
    appendRow(rowContents) {
      checkSheetWriteFailure(this._name, 'appendRow');
      if (state.lock.held) state.lock.wroteDuringCurrentLock = true;
      const absR = this.getLastRow();
      const newRow = [];
      for (let c = 0; c < rowContents.length; c++) {
        newRow.push(this._coerceCellWrite(absR, c, rowContents[c]));
      }
      this._grid.push(newRow);
      controls.sheetCalls.push({ sheet: this._name, op: 'appendRow', row: absR + 1, numCols: rowContents.length });
      return this;
    }
    deleteRow(rowPos) {
      return this.deleteRows(rowPos, 1);
    }
    deleteRows(rowPos, howMany) {
      checkSheetWriteFailure(this._name, 'deleteRows');
      const r = Number(rowPos);
      const n = Number(howMany);
      if (r < 1 || n < 1) throw new Error('Invalid deleteRows bounds');
      this._grid.splice(r - 1, n);
      return this;
    }
    clearContents() {
      this._grid = [];
      return this;
    }
  }

  class MockSpreadsheet {
    constructor(id, name) {
      this._id = id;
      this._name = name || 'MockSpreadsheet';
      this._sheets = [];
      this._activeSheet = null;
    }
    getId() { return this._id; }
    getName() { return this._name; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this._id + '/edit'; }
    getSheets() { return this._sheets.slice(); }
    getSheetByName(name) {
      return this._sheets.find((s) => s.getName() === name) || null;
    }
    insertSheet(name) {
      const sName = String(name || ('Sheet' + (this._sheets.length + 1)));
      if (this.getSheetByName(sName)) {
        throw new Error('Sheet already exists: ' + sName);
      }
      const s = new MockSheet(sName);
      this._sheets.push(s);
      if (!this._activeSheet) this._activeSheet = s;
      return s;
    }
    deleteSheet(sheet) {
      const idx = this._sheets.indexOf(sheet);
      if (idx !== -1) this._sheets.splice(idx, 1);
    }
    setActiveSheet(sheet) {
      this._activeSheet = sheet;
      return sheet;
    }
  }

  function ensureDefaultSpreadsheet() {
    if (!state.activeSpreadsheetId) {
      const ss = new MockSpreadsheet('ss_main', 'Mini-ERP Master');
      state.spreadsheets.set(ss.getId(), ss);
      state.activeSpreadsheetId = ss.getId();
    }
    return state.spreadsheets.get(state.activeSpreadsheetId);
  }

  const SpreadsheetApp = {
    getActiveSpreadsheet() {
      return ensureDefaultSpreadsheet();
    },
    openById(id) {
      const ss = state.spreadsheets.get(String(id));
      if (!ss) throw new Error('Spreadsheet not found: ' + id);
      return ss;
    },
    create(name) {
      const id = 'ss_' + (state.spreadsheets.size + 1) + '_' + (++state.drive.seq);
      const ss = new MockSpreadsheet(id, String(name || 'Untitled'));
      ss.insertSheet('Sheet1');
      state.spreadsheets.set(id, ss);

      const driveFile = new MockFile(
        id,
        String(name || 'Untitled'),
        new MockBlob('', 'application/vnd.google-apps.spreadsheet', String(name || 'Untitled')),
        rootFolder
      );
      rootFolder._files.push(driveFile);
      state.drive.filesById.set(id, driveFile);
      return ss;
    },
    flush() {
      if (controls.failOnFlush) {
        throw new Error('Injected SpreadsheetApp.flush() failure');
      }
      controls.flushCount++;
      controls.lockHistory.push({ op: 'flush', lockHeld: state.lock.held });
      if (state.lock.held) {
        state.lock.flushedDuringCurrentLock = true;
      }
    }
  };

  const DriveApp = {
    Access: { ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', DOMAIN: 'DOMAIN', PRIVATE: 'PRIVATE' },
    Permission: { VIEW: 'VIEW', EDIT: 'EDIT', COMMENT: 'COMMENT', NONE: 'NONE' },
    getRootFolder() {
      return rootFolder;
    },
    getFolderById(id) {
      const fld = state.drive.foldersById.get(String(id));
      if (!fld) throw new Error('Folder not found: ' + id);
      return fld;
    },
    getFileById(id) {
      const file = state.drive.filesById.get(String(id));
      if (!file) throw new Error('File not found: ' + id);
      return file;
    },
    getFoldersByName(name) {
      const matches = [];
      for (const fld of state.drive.foldersById.values()) {
        if (!fld.isTrashed() && fld.getName() === name) matches.push(fld);
      }
      return new MockIterator(matches);
    },
    getFilesByName(name) {
      const matches = [];
      for (const f of state.drive.filesById.values()) {
        if (!f.isTrashed() && f.getName() === name) matches.push(f);
      }
      return new MockIterator(matches);
    }
  };

  class MockLock {
    waitLock(timeoutMs) {
      if (controls.simulateLockTimeout) {
        throw new Error('Lock timeout after ' + timeoutMs + 'ms');
      }
      state.lock.held = true;
      state.lock.acquireCount++;
      state.lock.wroteDuringCurrentLock = false;
      state.lock.flushedDuringCurrentLock = false;
      controls.lockHistory.push({ op: 'waitLock', timeoutMs });
      if (typeof controls.onLockAcquired === 'function') {
        const hook = controls.onLockAcquired;
        controls.onLockAcquired = null;
        hook(state.lock);
      }
    }
    tryLock(timeoutMs) {
      if (controls.simulateLockTimeout) return false;
      this.waitLock(timeoutMs);
      return true;
    }
    hasLock() {
      return state.lock.held;
    }
    releaseLock() {
      controls.lockHistory.push({
        op: 'releaseLock',
        wroteDuringLock: state.lock.wroteDuringCurrentLock,
        flushedBeforeRelease: !state.lock.wroteDuringCurrentLock || state.lock.flushedDuringCurrentLock
      });
      state.lock.held = false;
      state.lock.wroteDuringCurrentLock = false;
      state.lock.flushedDuringCurrentLock = false;
    }
  }

  const LockService = {
    _scriptLock: new MockLock(),
    _userLock: new MockLock(),
    _docLock: new MockLock(),
    getScriptLock() { return this._scriptLock; },
    getUserLock() { return this._userLock; },
    getDocumentLock() { return this._docLock; }
  };

  class MockCache {
    constructor(store) {
      this._store = store;
      this._seq = 0;
    }
    _pruneExpired() {
      for (const [k, entry] of this._store.entries()) {
        if (entry.expiresAtMs <= controls.nowMs) {
          this._store.delete(k);
        }
      }
    }
    get(key) {
      this._pruneExpired();
      const k = String(key);
      if (k.length > 250) throw new Error('Argument too large: key');
      const entry = this._store.get(k);
      if (!entry || entry.expiresAtMs <= controls.nowMs) return null;
      return entry.value;
    }
    getAll(keys) {
      const out = {};
      for (const k of keys) {
        const v = this.get(k);
        if (v !== null) out[String(k)] = v;
      }
      return out;
    }
    put(key, val, expirationInSeconds = 600) {
      this._pruneExpired();
      const k = String(key);
      const v = String(val);
      if (k.length > 250) throw new Error('Argument too large: key');
      if (Buffer.byteLength(v, 'utf8') > 100 * 1024) {
        throw new Error('Argument too large: value');
      }
      const ttl = Math.min(21600, Number(expirationInSeconds));
      if (ttl <= 0) {
        this._store.delete(k);
        return;
      }
      if (!this._store.has(k) && this._store.size >= 1000) {
        const oldestKey = this._store.keys().next().value;
        this._store.delete(oldestKey);
      }
      this._store.set(k, {
        value: v,
        expiresAtMs: controls.nowMs + ttl * 1000,
        createdOrder: ++this._seq
      });
    }
    putAll(values, expirationInSeconds = 600) {
      for (const [k, v] of Object.entries(values || {})) {
        this.put(k, v, expirationInSeconds);
      }
    }
    remove(key) {
      this._store.delete(String(key));
    }
    removeAll(keys) {
      for (const k of keys || []) {
        this._store.delete(String(k));
      }
    }
  }

  const CacheService = {
    _script: new MockCache(state.cache.script),
    _user: new MockCache(state.cache.user),
    _doc: new MockCache(state.cache.document),
    getScriptCache() { return this._script; },
    getUserCache() { return this._user; },
    getDocumentCache() { return this._doc; }
  };

  class MockProperties {
    constructor(store) {
      this._store = store;
    }
    _totalBytes() {
      let total = 0;
      for (const [k, v] of this._store.entries()) {
        total += Buffer.byteLength(k, 'utf8') + Buffer.byteLength(v, 'utf8');
      }
      return total;
    }
    getProperty(key) {
      const k = String(key);
      return this._store.has(k) ? this._store.get(k) : null;
    }
    setProperty(key, val) {
      const k = String(key);
      const v = String(val);
      if (Buffer.byteLength(v, 'utf8') > 9 * 1024) {
        throw new Error('PropertiesService exceeded 9KB per property');
      }
      const prev = this._store.get(k);
      this._store.set(k, v);
      if (this._totalBytes() > 500 * 1024) {
        if (prev !== undefined) this._store.set(k, prev);
        else this._store.delete(k);
        throw new Error('PropertiesService exceeded 500KB total');
      }
      return this;
    }
    setProperties(obj, deleteAllOthers) {
      if (deleteAllOthers) this._store.clear();
      for (const [k, v] of Object.entries(obj || {})) {
        this.setProperty(k, v);
      }
      return this;
    }
    deleteProperty(key) {
      this._store.delete(String(key));
      return this;
    }
    deleteAllProperties() {
      this._store.clear();
      return this;
    }
    getProperties() {
      const out = {};
      for (const [k, v] of this._store.entries()) out[k] = v;
      return out;
    }
    getKeys() {
      return Array.from(this._store.keys());
    }
  }

  const PropertiesService = {
    _script: new MockProperties(state.properties.script),
    _user: new MockProperties(state.properties.user),
    _doc: new MockProperties(state.properties.document),
    getScriptProperties() { return this._script; },
    getUserProperties() { return this._user; },
    getDocumentProperties() { return this._doc; }
  };

  const Session = {
    getActiveUser() {
      return { getEmail: () => controls.activeUserEmail };
    },
    getEffectiveUser() {
      return { getEmail: () => controls.effectiveUserEmail };
    },
    getScriptTimeZone() {
      return 'Asia/Ho_Chi_Minh';
    }
  };

  const Utilities = {
    DigestAlgorithm: {
      SHA_256: 'sha256',
      SHA_512: 'sha512',
      MD5: 'md5',
      SHA_1: 'sha1'
    },
    Charset: {
      UTF_8: 'UTF_8',
      US_ASCII: 'US_ASCII'
    },
    computeDigest(algo, value) {
      const hash = crypto.createHash(String(algo || 'sha256').toLowerCase());
      hash.update(bytesToBuffer(value));
      return toSignedByteArray(hash.digest());
    },
    computeHmacSha256Signature(value, key) {
      const hmac = crypto.createHmac('sha256', bytesToBuffer(key));
      hmac.update(bytesToBuffer(value));
      return toSignedByteArray(hmac.digest());
    },
    base64Encode(data) {
      return bytesToBuffer(data).toString('base64');
    },
    base64EncodeWebSafe(data) {
      return bytesToBuffer(data).toString('base64url');
    },
    base64Decode(str) {
      return toSignedByteArray(Buffer.from(String(str || ''), 'base64'));
    },
    newBlob(data, contentType, name) {
      return new MockBlob(bytesToBuffer(data), contentType, name);
    },
    getUuid() {
      return crypto.randomUUID();
    },
    formatDate(date, timeZone, format) {
      if (!isDateLike(date)) {
        throw new Error('Utilities.formatDate requires a Date object');
      }
      const offsetMs = timeZone === 'Asia/Ho_Chi_Minh' ? 7 * 3600 * 1000 : 0;
      const d = new Date(date.getTime() + offsetMs);
      const pad2 = (n) => String(n).padStart(2, '0');
      const pad3 = (n) => String(n).padStart(3, '0');
      return String(format)
        .replace(/yyyy/g, String(d.getUTCFullYear()))
        .replace(/yy/g, String(d.getUTCFullYear()).slice(-2))
        .replace(/MM/g, pad2(d.getUTCMonth() + 1))
        .replace(/dd/g, pad2(d.getUTCDate()))
        .replace(/HH/g, pad2(d.getUTCHours()))
        .replace(/mm/g, pad2(d.getUTCMinutes()))
        .replace(/ss/g, pad2(d.getUTCSeconds()))
        .replace(/SSS/g, pad3(d.getUTCMilliseconds()));
    },
    sleep(ms) {
      controls.advanceTimeMs(ms);
    }
  };

  class MockHtmlOutput {
    constructor(content) {
      this._content = String(content || '');
      this._title = '';
      this._metaTags = [];
      this._xFrameOptionsMode = null;
    }
    setTitle(t) { this._title = String(t || ''); return this; }
    getTitle() { return this._title; }
    addMetaTag(name, content) {
      this._metaTags.push({ name: String(name), content: String(content) });
      return this;
    }
    getMetaTags() { return this._metaTags.slice(); }
    setXFrameOptionsMode(mode) { this._xFrameOptionsMode = mode; return this; }
    getXFrameOptionsMode() { return this._xFrameOptionsMode; }
    getContent() { return this._content; }
  }

  function readHtmlSource(name) {
    if (Object.prototype.hasOwnProperty.call(htmlFiles, name)) {
      return htmlFiles[name];
    }
    const candidates = [
      path.join(srcDir, name + '.html'),
      path.join(srcDir, name)
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    }
    if (name === 'Index') {
      return '<!doctype html><html><body>Mini-ERP Thời Trang Serverless</body></html>';
    }
    if (name === 'Styles') {
      return '<style>body{font-family:sans-serif;}</style>';
    }
    if (name === 'Scripts') {
      return '<script>console.log("Mini-ERP");</script>';
    }
    throw new Error('HTML file not found: ' + name);
  }

  const HtmlService = {
    XFrameOptionsMode: { ALLOWALL: 'ALLOWALL', DEFAULT: 'DEFAULT' },
    createTemplateFromFile(name) {
      const raw = readHtmlSource(name);
      return {
        evaluate() {
          return new MockHtmlOutput(raw);
        }
      };
    },
    createHtmlOutputFromFile(name) {
      return new MockHtmlOutput(readHtmlSource(name));
    },
    createHtmlOutput(html) {
      return new MockHtmlOutput(html);
    }
  };

  class MockTextOutput {
    constructor(content) {
      this._content = String(content || '');
      this._mimeType = 'TEXT';
    }
    setMimeType(m) { this._mimeType = m; return this; }
    getMimeType() { return this._mimeType; }
    getContent() { return this._content; }
  }

  const ContentService = {
    MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
    createTextOutput(str) {
      return new MockTextOutput(str);
    }
  };

  const Logger = {
    log(...args) {
      controls.logs.push(args.map((a) => String(a)).join(' '));
    },
    getLog() {
      return controls.logs.join('\n');
    }
  };

  const ScriptApp = {
    getOAuthToken() { return 'mock_oauth_token'; },
    getService() {
      return { getUrl: () => 'https://script.google.com/macros/s/MOCK_DEPLOY_ID/exec' };
    }
  };

  return {
    globals: {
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
      ScriptApp
    },
    state,
    controls
  };
}

module.exports = { createGasMocks };
