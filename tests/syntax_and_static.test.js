'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { SRC_DIR, listGsFiles, compileGsFile, loadGasBackend } = require('./gas_loader');

const REQUIRED_GS_FILES = [
  'Code.gs',
  'Auth.gs',
  'ProductService.gs',
  'DriveService.gs',
  'TradeService.gs',
  'ArchiveService.gs'
];

function tokenizeJsWithLines(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const n = source.length;
  let lastSignificant = null;

  const isIdentStart = (ch) => /[A-Za-z_$]/.test(ch);
  const isIdentPart = (ch) => /[A-Za-z0-9_$]/.test(ch);
  const regexPrevKeywords = new Set([
    'return', 'throw', 'case', 'delete', 'void', 'typeof', 'in', 'instanceof', 'else'
  ]);

  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // String or template literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      const startLine = line;
      i++;
      while (i < n) {
        const c = source[i];
        if (c === '\\') {
          if (source[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (c === '\n') line++;
        if (c === quote) {
          i++;
          break;
        }
        i++;
      }
      const tok = { type: 'string', value: quote + '...' + quote, line: startLine };
      tokens.push(tok);
      lastSignificant = tok;
      continue;
    }
    // Regex literal heuristic
    if (ch === '/') {
      const canBeRegex =
        !lastSignificant ||
        (lastSignificant.type === 'punct' && '([{:;,=!?&|+-*%^~<>'.includes(lastSignificant.value)) ||
        (lastSignificant.type === 'ident' && regexPrevKeywords.has(lastSignificant.value));
      if (canBeRegex) {
        const startLine = line;
        let inClass = false;
        i++;
        while (i < n) {
          const c = source[i];
          if (c === '\\') {
            i += 2;
            continue;
          }
          if (c === '[') inClass = true;
          else if (c === ']') inClass = false;
          else if (c === '/' && !inClass) {
            i++;
            while (i < n && /[a-z]/i.test(source[i])) i++;
            break;
          } else if (c === '\n') {
            line++;
            break;
          }
          i++;
        }
        const tok = { type: 'regex', value: '/.../', line: startLine };
        tokens.push(tok);
        lastSignificant = tok;
        continue;
      }
    }
    // Identifier / keyword
    if (isIdentStart(ch)) {
      const start = i;
      const startLine = line;
      i++;
      while (i < n && isIdentPart(source[i])) i++;
      const tok = { type: 'ident', value: source.slice(start, i), line: startLine };
      tokens.push(tok);
      lastSignificant = tok;
      continue;
    }
    // Number
    if (/[0-9]/.test(ch)) {
      const start = i;
      const startLine = line;
      while (i < n && /[0-9a-zA-Z_.]/.test(source[i])) i++;
      const tok = { type: 'number', value: source.slice(start, i), line: startLine };
      tokens.push(tok);
      lastSignificant = tok;
      continue;
    }
    // Punctuation
    const tok = { type: 'punct', value: ch, line };
    tokens.push(tok);
    lastSignificant = tok;
    i++;
  }

  return tokens;
}

function scanSingleCellCallsAndLoops(files) {
  const ARRAY_LOOP_METHODS = new Set(['forEach', 'map', 'reduce', 'reduceRight', 'filter', 'some', 'every']);
  const fileReports = [];
  const helpersWithSingleCell = new Set();

  // Pass 1: find any helper functions containing .getValue( or .setValue(
  for (const filePath of files) {
    const code = fs.readFileSync(filePath, 'utf8');
    const tokens = tokenizeJsWithLines(code);
    let currentFn = null;
    let braceDepth = 0;
    let fnStartDepth = -1;

    for (let idx = 0; idx < tokens.length; idx++) {
      const t = tokens[idx];
      if (t.type === 'ident' && t.value === 'function' && tokens[idx + 1] && tokens[idx + 1].type === 'ident') {
        if (braceDepth === 0) {
          currentFn = tokens[idx + 1].value;
          fnStartDepth = 0;
        }
      }
      if (t.type === 'punct' && t.value === '{') braceDepth++;
      if (t.type === 'punct' && t.value === '}') {
        braceDepth--;
        if (braceDepth <= fnStartDepth) {
          currentFn = null;
          fnStartDepth = -1;
        }
      }
      if (
        t.type === 'punct' &&
        t.value === '.' &&
        tokens[idx + 1] &&
        tokens[idx + 1].type === 'ident' &&
        (tokens[idx + 1].value === 'getValue' || tokens[idx + 1].value === 'setValue') &&
        tokens[idx + 2] &&
        tokens[idx + 2].type === 'punct' &&
        tokens[idx + 2].value === '('
      ) {
        if (currentFn) helpersWithSingleCell.add(currentFn);
      }
    }
  }

  // Pass 2: track loopDepth across brace/paren scopes
  for (const filePath of files) {
    const code = fs.readFileSync(filePath, 'utf8');
    const tokens = tokenizeJsWithLines(code);
    const singleCellAll = [];
    const singleCellInLoop = [];

    let braceDepth = 0;
    const loopBraceStack = [];
    let pendingLoopHeader = false;
    let headerParenDepth = 0;
    let singleStmtLoopDepth = 0;
    let pendingArrayCallbackLoop = false;
    let arrayCallParenDepth = 0;
    let parenDepth = 0;

    for (let idx = 0; idx < tokens.length; idx++) {
      const t = tokens[idx];
      const loopDepth = loopBraceStack.length + singleStmtLoopDepth + (pendingArrayCallbackLoop ? 1 : 0);

      if (t.type === 'ident' && (t.value === 'for' || t.value === 'while')) {
        if (tokens[idx + 1] && tokens[idx + 1].type === 'punct' && tokens[idx + 1].value === '(') {
          pendingLoopHeader = true;
          headerParenDepth = 0;
        }
      } else if (t.type === 'ident' && t.value === 'do') {
        if (tokens[idx + 1] && tokens[idx + 1].type === 'punct' && tokens[idx + 1].value === '{') {
          loopBraceStack.push(braceDepth + 1);
        }
      } else if (
        t.type === 'punct' &&
        t.value === '.' &&
        tokens[idx + 1] &&
        tokens[idx + 1].type === 'ident' &&
        ARRAY_LOOP_METHODS.has(tokens[idx + 1].value) &&
        tokens[idx + 2] &&
        tokens[idx + 2].type === 'punct' &&
        tokens[idx + 2].value === '('
      ) {
        pendingArrayCallbackLoop = true;
        arrayCallParenDepth = parenDepth + 1;
      }

      if (t.type === 'punct' && t.value === '(') {
        parenDepth++;
        if (pendingLoopHeader) headerParenDepth++;
      } else if (t.type === 'punct' && t.value === ')') {
        if (pendingLoopHeader) {
          headerParenDepth--;
          if (headerParenDepth === 0) {
            pendingLoopHeader = false;
            const nextTok = tokens[idx + 1];
            if (nextTok && nextTok.type === 'punct' && nextTok.value === '{') {
              loopBraceStack.push(braceDepth + 1);
            } else {
              singleStmtLoopDepth++;
            }
          }
        }
        if (pendingArrayCallbackLoop && parenDepth === arrayCallParenDepth) {
          pendingArrayCallbackLoop = false;
          arrayCallParenDepth = 0;
        }
        parenDepth--;
      } else if (t.type === 'punct' && t.value === '{') {
        braceDepth++;
      } else if (t.type === 'punct' && t.value === '}') {
        while (loopBraceStack.length > 0 && loopBraceStack[loopBraceStack.length - 1] === braceDepth) {
          loopBraceStack.pop();
        }
        braceDepth--;
      } else if (t.type === 'punct' && t.value === ';' && !pendingLoopHeader && singleStmtLoopDepth > 0) {
        singleStmtLoopDepth = 0;
      }

      // Detect .getValue( or .setValue(
      if (
        t.type === 'punct' &&
        t.value === '.' &&
        tokens[idx + 1] &&
        tokens[idx + 1].type === 'ident' &&
        (tokens[idx + 1].value === 'getValue' || tokens[idx + 1].value === 'setValue') &&
        tokens[idx + 2] &&
        tokens[idx + 2].type === 'punct' &&
        tokens[idx + 2].value === '('
      ) {
        const entry = { file: path.basename(filePath), line: t.line, method: tokens[idx + 1].value };
        singleCellAll.push(entry);
        if (loopDepth > 0) singleCellInLoop.push(entry);
      }

      // Detect 1-hop helper call inside a loop
      if (
        loopDepth > 0 &&
        t.type === 'ident' &&
        helpersWithSingleCell.has(t.value) &&
        tokens[idx + 1] &&
        tokens[idx + 1].type === 'punct' &&
        tokens[idx + 1].value === '(' &&
        !(idx > 0 && tokens[idx - 1].type === 'ident' && tokens[idx - 1].value === 'function')
      ) {
        singleCellInLoop.push({ file: path.basename(filePath), line: t.line, method: t.value + ' (helper)' });
      }
    }

    fileReports.push({ file: path.basename(filePath), singleCellAll, singleCellInLoop });
  }

  return fileReports;
}

function extractFunctionSource(code, fnName) {
  const re = new RegExp('function\\s+' + fnName + '\\s*\\(');
  const m = re.exec(code);
  if (!m) return null;
  const openBraceIdx = code.indexOf('{', m.index);
  if (openBraceIdx === -1) return null;
  let depth = 0;
  for (let i = openBraceIdx; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') {
      depth--;
      if (depth === 0) {
        return code.slice(m.index, i + 1);
      }
    }
  }
  return null;
}

describe('Static, Manifest & Syntax Verification (M2)', () => {
  it('validates src/appsscript.json manifest settings for GAS V8 + Anyone Anonymous', () => {
    const manifestPath = path.join(SRC_DIR, 'appsscript.json');
    assert.ok(fs.existsSync(manifestPath), 'appsscript.json must exist');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.runtimeVersion, 'V8');
    assert.equal(manifest.timeZone, 'Asia/Ho_Chi_Minh');
    assert.ok(manifest.webapp, 'webapp config must be present');
    assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
    assert.equal(manifest.webapp.access, 'ANYONE_ANONYMOUS');
  });

  it('compiles all required .gs files cleanly via vm.Script and loads shared global scope without collisions', () => {
    const files = listGsFiles(SRC_DIR);
    const baseNames = files.map((f) => path.basename(f));
    for (const reqFile of REQUIRED_GS_FILES) {
      assert.ok(baseNames.includes(reqFile), 'Missing required GAS module: ' + reqFile);
    }
    for (const filePath of files) {
      assert.doesNotThrow(() => compileGsFile(filePath), 'Syntax error in ' + filePath);
    }
    const env = loadGasBackend();
    assert.equal(typeof env.context.doGet, 'function');
    assert.equal(typeof env.context.doPost, 'function');
    assert.equal(typeof env.context.include, 'function');
    assert.equal(typeof env.context.initDatabase, 'function');
  });

  it('contains zero Node/ESM module syntax (require, module.exports, import, export) in .gs files', () => {
    const files = listGsFiles(SRC_DIR);
    for (const filePath of files) {
      const tokens = tokenizeJsWithLines(fs.readFileSync(filePath, 'utf8'));
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.type !== 'ident') continue;
        if (t.value === 'require' && tokens[i + 1] && tokens[i + 1].value === '(') {
          assert.fail(`${path.basename(filePath)}:${t.line} contains forbidden require()`);
        }
        if (t.value === 'module' && tokens[i + 1] && tokens[i + 1].value === '.' &&
            tokens[i + 2] && tokens[i + 2].value === 'exports') {
          assert.fail(`${path.basename(filePath)}:${t.line} contains forbidden module.exports`);
        }
        if (t.value === 'exports' && tokens[i + 1] && tokens[i + 1].value === '.') {
          assert.fail(`${path.basename(filePath)}:${t.line} contains forbidden exports.`);
        }
        if (t.value === 'import' || t.value === 'export') {
          assert.fail(`${path.basename(filePath)}:${t.line} contains forbidden ESM keyword "${t.value}"`);
        }
      }
    }
  });

  it('has zero .getValue() or .setValue() calls inside loops (and zero single-cell calls anywhere in .gs) and uses batch getValues/setValues', () => {
    const files = listGsFiles(SRC_DIR);
    const reports = scanSingleCellCallsAndLoops(files);
    for (const rep of reports) {
      assert.deepEqual(rep.singleCellInLoop, [], `Single-cell call in loop detected in ${rep.file}`);
      assert.deepEqual(rep.singleCellAll, [], `Single-cell call detected in ${rep.file}`);
    }

    const batchChecked = ['Code.gs', 'TradeService.gs', 'ArchiveService.gs'];
    for (const name of batchChecked) {
      const content = fs.readFileSync(path.join(SRC_DIR, name), 'utf8');
      assert.ok(
        content.includes('getValues(') || content.includes('erpReadSheet('),
        `${name} must use batch getValues`
      );
      assert.ok(
        content.includes('setValues(') || content.includes('erpWriteSheet('),
        `${name} must use batch setValues`
      );
    }
  });

  it('guards all stock-mutating and archiving APIs with LockService waitLock(30000), SpreadsheetApp.flush(), and finally releaseLock()', () => {
    const codeGs = fs.readFileSync(path.join(SRC_DIR, 'Code.gs'), 'utf8');
    const lockHelperBody = extractFunctionSource(codeGs, 'erpWithScriptLock');
    assert.ok(lockHelperBody, 'erpWithScriptLock helper must exist in Code.gs');
    assert.match(lockHelperBody, /LockService\.getScriptLock\(\)/);
    assert.match(lockHelperBody, /waitLock\(/);
    assert.match(lockHelperBody, /SpreadsheetApp\.flush\(\)/);
    assert.match(lockHelperBody, /finally\s*\{[\s\S]*releaseLock\(\)/);

    const tradeGs = fs.readFileSync(path.join(SRC_DIR, 'TradeService.gs'), 'utf8');
    for (const fn of ['apiCreatePurchaseLot', 'tradeCreateSalesOrderInternal', 'apiCancelSalesOrder']) {
      const body = extractFunctionSource(tradeGs, fn);
      assert.ok(body, `${fn} must exist in TradeService.gs`);
      assert.ok(
        body.includes('erpWithScriptLock(30000') || body.includes('waitLock(30000)'),
        `${fn} must acquire 30s ScriptLock`
      );
    }

    const createOrderApiBody = extractFunctionSource(tradeGs, 'apiCreateSalesOrder');
    assert.ok(createOrderApiBody && createOrderApiBody.includes('tradeCreateSalesOrderInternal'));

    const archiveGs = fs.readFileSync(path.join(SRC_DIR, 'ArchiveService.gs'), 'utf8');
    const archiveBody = extractFunctionSource(archiveGs, 'apiArchiveYear');
    assert.ok(archiveBody && archiveBody.includes('erpWithScriptLock(30000'));
  });
});
