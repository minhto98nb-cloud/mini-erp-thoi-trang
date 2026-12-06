'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createGasMocks } = require('./gas_mocks');

const SRC_DIR = path.resolve(__dirname, '..', 'src');
const ORDERED_GS_FILES = [
  'Code.gs',
  'Auth.gs',
  'ProductService.gs',
  'DriveService.gs',
  'TradeService.gs',
  'ArchiveService.gs'
];

function listGsFiles(srcDir = SRC_DIR) {
  if (!fs.existsSync(srcDir)) return [];
  const entries = fs.readdirSync(srcDir).filter((f) => f.endsWith('.gs'));
  const ordered = [];
  for (const name of ORDERED_GS_FILES) {
    if (entries.includes(name)) ordered.push(path.join(srcDir, name));
  }
  const rest = entries.filter((f) => !ORDERED_GS_FILES.includes(f)).sort();
  for (const name of rest) {
    ordered.push(path.join(srcDir, name));
  }
  return ordered;
}

function compileGsFile(filePath) {
  let code = fs.readFileSync(filePath, 'utf8');
  if (code.charCodeAt(0) === 0xfeff) {
    code = code.slice(1);
  }
  const script = new vm.Script(code, { filename: filePath });
  return { filePath, code, script };
}

function toHost(val) {
  if (val === null || val === undefined) return val;
  if (typeof val !== 'object') return val;
  if (val instanceof Object) {
    return val;
  }
  if (Object.prototype.toString.call(val) === '[object Date]') {
    return new Date(val.getTime());
  }
  if (Array.isArray(val)) {
    return val.map((item) => toHost(item));
  }
  const out = {};
  for (const key of Object.keys(val)) {
    out[key] = toHost(val[key]);
  }
  return out;
}

function createVirtualDate(controls) {
  const RealDate = Date;
  function VirtualDate(...args) {
    if (!(this instanceof VirtualDate)) {
      return new RealDate(controls.nowMs).toString();
    }
    if (args.length === 0) {
      return new RealDate(controls.nowMs);
    }
    return new RealDate(...args);
  }
  VirtualDate.now = () => controls.nowMs;
  VirtualDate.parse = RealDate.parse.bind(RealDate);
  VirtualDate.UTC = RealDate.UTC.bind(RealDate);
  VirtualDate.prototype = RealDate.prototype;
  return VirtualDate;
}

function loadGasBackend(mockOptions = {}) {
  const srcDir = mockOptions.srcDir || SRC_DIR;
  const { globals, state, controls } = createGasMocks({ ...mockOptions, srcDir });

  const sandbox = {
    ...globals,
    Date: createVirtualDate(controls),
    console
  };

  const context = vm.createContext(sandbox);
  const files = listGsFiles(srcDir);
  for (const filePath of files) {
    const { script } = compileGsFile(filePath);
    script.runInContext(context);
  }

  function call(fnName, ...args) {
    const fn = context[fnName];
    if (typeof fn !== 'function') {
      throw new Error('GAS function not found: ' + fnName);
    }
    const vmArgs = args.map((arg) => {
      if (arg === undefined) return undefined;
      if (arg === null || typeof arg !== 'object') return arg;
      if (Object.prototype.toString.call(arg) === '[object Date]') {
        return new Date(arg.getTime());
      }
      return vm.runInContext('(' + JSON.stringify(arg) + ')', context);
    });
    const res = fn(...vmArgs);
    return toHost(res);
  }

  function evalInContext(expr) {
    return toHost(vm.runInContext(expr, context));
  }

  return { globals, context, state, controls, call, evalInContext };
}

module.exports = {
  SRC_DIR,
  listGsFiles,
  compileGsFile,
  toHost,
  loadGasBackend
};
