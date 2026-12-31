// In the iOS app the page's GET requests are sent by Capacitor's WebViewAssetHandler. WebKit hands it a request with no time
// limit, and the page giving up does not stop the native download, so a board download on a connection that died without a
// sign lasted until the page's 10 minute ceiling. The patch ends a request after 120 seconds with no data.
// Not shorter: time spent waiting for a free connection counts too, and on a slow HTTP/1.1 link a healthy request can wait
// more than a minute. It has to stay under the web app's 3 minute wait for a board (ios_wait_ms in utils/board_download.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const LOCK = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
const LIMIT = /urlRequest\.timeoutInterval = min\(urlRequest\.timeoutInterval, 120\)/;

test('a patch exists for the locked Capacitor iOS version and limits a silent request', () => {
  const version = LOCK.packages['node_modules/@capacitor/ios'].version;
  const file = path.join(ROOT, 'patches', `@capacitor+ios+${version}.patch`);
  assert.ok(fs.existsSync(file), `no patch for @capacitor/ios ${version}: remake it after an upgrade`);
  const added = fs.readFileSync(file, 'utf8').split('\n').filter((line) => /^\+[^+]/.test(line)).join('\n');
  assert.match(added, LIMIT);
});

// Xcode compiles this file, and patch-package only fails an install by itself in CI.
test('the installed Capacitor iOS source has the limit, before the request is sent', () => {
  const source = fs.readFileSync(path.join(ROOT, 'node_modules/@capacitor/ios/Capacitor/Capacitor/WebViewAssetHandler.swift'), 'utf8');
  const limit = source.search(LIMIT);
  assert.ok(limit !== -1, 'the patch is not applied: run npm ci');
  assert.ok(limit < source.indexOf('urlSession.dataTask(with: urlRequest)'));
});
