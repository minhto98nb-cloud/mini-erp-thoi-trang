'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const OUT_DIR = path.join(ROOT, 'pwa_shell');

const indexHtml = fs.readFileSync(path.join(SRC_DIR, 'Index.html'), 'utf8');
const stylesHtml = fs.readFileSync(path.join(SRC_DIR, 'Styles.html'), 'utf8');
const scriptsHtml = fs.readFileSync(path.join(SRC_DIR, 'Scripts.html'), 'utf8');

const pwaHeadMeta = [
  '  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">',
  '  <meta name="apple-mobile-web-app-capable" content="yes">',
  '  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '  <meta name="apple-mobile-web-app-title" content="Mini-ERP">',
  '  <meta name="mobile-web-app-capable" content="yes">',
  '  <meta name="theme-color" content="#0f172a">',
  '  <link rel="manifest" href="./manifest.json">',
  '  <link rel="icon" type="image/svg+xml" href="./icon.svg">',
  '  <link rel="apple-touch-icon" href="./icon.svg">'
].join('\n');

let built = indexHtml;
built = built.replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n' + pwaHeadMeta);
built = built.replace(/<\?!=\s*include\(['"]Styles['"]\)\s*;?\s*\?>/g, () => stylesHtml);
built = built.replace(
  /<\?!=\s*include\(['"]Scripts['"]\)\s*;?\s*\?>/g,
  () => '  <script src="./config.js"></script>\n' + scriptsHtml
);

fs.writeFileSync(path.join(OUT_DIR, 'index.html'), built, 'utf8');
console.log('Built pwa_shell/index.html successfully (' + built.length + ' bytes).');
