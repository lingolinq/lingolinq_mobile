// Store-release checks for issue #4: backup exclusion, encryption left off,
// release allowNavigation, and local-host bootstrap. Node's built-in runner (`npm test`).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readIfPresent(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    return null;
  }
  return fs.readFileSync(full, 'utf8');
}

function loadCapacitorConfig(devNav) {
  const configPath = path.join(ROOT, 'capacitor.config.js');
  if (devNav) {
    process.env.CAP_DEV_NAV = '1';
  } else {
    delete process.env.CAP_DEV_NAV;
  }
  delete require.cache[require.resolve(configPath)];
  const config = require(configPath);
  delete process.env.CAP_DEV_NAV;
  delete require.cache[require.resolve(configPath)];
  return config;
}

const DEV_HOSTS = ['localhost', '127.0.0.1', '10.0.2.2'];
const LOCALES = ['de', 'es', 'fr', 'ja', 'pl', 'pt', 'ru', 'uk', 'ga', 'ar', 'zh-Hans', 'zh-Hant'];
const USAGE_KEYS = [
  'NSCameraUsageDescription',
  'NSMicrophoneUsageDescription',
  'NSSpeechRecognitionUsageDescription'
];

test('offline files use the no-cloud directory', function() {
  const bridge = read('www/filesystem_bridge.js');
  assert.match(bridge, /DIRECTORY\s*=\s*'LIBRARY_NO_CLOUD'/);
  assert.doesNotMatch(bridge, /DIRECTORY\s*=\s*'DATA'/);
});

test('sqlite stays unencrypted until a device-only key exists', function() {
  const bridge = read('www/sqlite_bridge.js');
  assert.match(bridge, /encrypted:\s*false/);
  assert.match(bridge, /mode:\s*'no-encryption'/);
  const config = loadCapacitorConfig(false);
  assert.equal(config.plugins.CapacitorSQLite.androidIsEncryption, false);
  assert.equal(config.plugins.CapacitorSQLite.iosIsEncryption, false);
  assert.equal(config.plugins.CapacitorSQLite.iosDatabaseLocation, 'Library/CapacitorDatabase');
});

test('a store sync does not grant navigation to local dev hosts', function() {
  const release = loadCapacitorConfig(false);
  for (const host of DEV_HOSTS) {
    assert.equal(release.server.allowNavigation.includes(host), false, host);
  }
  assert.ok(release.server.allowNavigation.includes('app.lingolinq.com'));

  const local = loadCapacitorConfig(true);
  for (const host of DEV_HOSTS) {
    assert.equal(local.server.allowNavigation.includes(host), true, host);
  }
});

function hostName(value) {
  const withoutScheme = String(value).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  return withoutScheme.split('/')[0].split(':')[0];
}

function assertRemoteHost(value, label) {
  assert.equal(DEV_HOSTS.includes(hostName(value)), false, label + ': ' + value);
}

function apiHostFrom(text, rel) {
  const match = text.match(/api_host\s*:\s*"([^"]*)"/);
  assert.ok(match, rel + ' missing api_host');
  return match[1];
}

function domainHostFrom(text, rel) {
  const match = text.match(/"host"\s*:\s*"([^"]*)"/);
  assert.ok(match, rel + ' missing host');
  return match[1];
}

function allowNavigationFrom(text, rel) {
  const config = JSON.parse(text);
  if (!config.server || !Object.prototype.hasOwnProperty.call(config.server, 'allowNavigation')) {
    return null;
  }
  assert.ok(Array.isArray(config.server.allowNavigation), rel + ' allowNavigation');
  return config.server.allowNavigation;
}

const RELEASE_NAV = ['app.lingolinq.com', '*.lingolinq.com', '*.lingolinq-aac.com'];

test('committed api_host, domain_settings, and allowNavigation do not name a local host', function() {
  assertRemoteHost(apiHostFrom(read('www/init.js'), 'www/init.js'), 'www/init.js');
  assertRemoteHost(domainHostFrom(read('www/domain_settings.js'), 'www/domain_settings.js'), 'www/domain_settings.js');

  // cap sync writes these and gitignores them. A fresh CI checkout has no copy.
  // When a local sync has written one, it must not name a local host either.
  // The release Gradle task checks the Android copies that the APK packages; the
  // App target's release build phase checks the iOS copies (ios/App/check_release_hosts.sh).
  const generated = [
    ['android/app/src/main/assets/public/init.js', 'api'],
    ['android/app/src/main/assets/public/domain_settings.js', 'domain'],
    ['android/app/src/main/assets/capacitor.config.json', 'nav'],
    ['ios/App/App/public/init.js', 'api'],
    ['ios/App/App/public/domain_settings.js', 'domain'],
    ['ios/App/App/capacitor.config.json', 'nav']
  ];
  for (const pair of generated) {
    const text = readIfPresent(pair[0]);
    if (!text) {
      continue;
    }
    if (pair[1] === 'api') {
      assertRemoteHost(apiHostFrom(text, pair[0]), pair[0]);
    } else if (pair[1] === 'domain') {
      assertRemoteHost(domainHostFrom(text, pair[0]), pair[0]);
    } else {
      const nav = allowNavigationFrom(text, pair[0]);
      if (!nav) {
        continue;
      }
      for (const entry of nav) {
        assertRemoteHost(entry, pair[0]);
      }
      if (pair[0].indexOf('android/') === 0) {
        for (const entry of RELEASE_NAV) {
          assert.ok(nav.includes(entry), entry);
        }
      }
    }
  }
});

test('cleartext to local hosts is debug-only', function() {
  const main = read('android/app/src/main/res/xml/network_security_config.xml');
  assert.match(main, /<base-config cleartextTrafficPermitted="false"\s*\/>/);
  for (const host of DEV_HOSTS) {
    assert.equal(main.includes(host), false, host);
  }

  const debug = read('android/app/src/debug/res/xml/network_security_config.xml');
  assert.match(debug, /<domain-config cleartextTrafficPermitted="true">/);
  for (const host of DEV_HOSTS) {
    assert.match(debug, new RegExp('<domain includeSubdomains="true">' + host.replace(/\./g, '\\.') + '</domain>'));
  }
});

function xmlSection(xml, tag) {
  const match = xml.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
  assert.ok(match, 'missing <' + tag + '>');
  return match[1];
}

function assertExcluded(section, domain, filePath) {
  const escaped = filePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(
    section,
    new RegExp('<exclude domain="' + domain + '" path="' + escaped + '"\\s*/>'),
    domain + ' ' + filePath
  );
}

const BACKUP_EXCLUDES = [
  ['database', '.'],
  ['file', '.'],
  ['sharedpref', '.'],
  ['root', 'app_webview/']
];

test('android backup rules exclude database, files, preferences, and webview storage', function() {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:fullBackupContent="@xml\/backup_rules"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.match(manifest, /android:allowBackup="true"/);
  assert.doesNotMatch(manifest, /android:allowBackup="false"/);

  const full = xmlSection(read('android/app/src/main/res/xml/backup_rules.xml'), 'full-backup-content');
  const extraction = read('android/app/src/main/res/xml/data_extraction_rules.xml');
  const cloud = xmlSection(extraction, 'cloud-backup');
  const transfer = xmlSection(extraction, 'device-transfer');
  for (const pair of BACKUP_EXCLUDES) {
    assertExcluded(full, pair[0], pair[1]);
    assertExcluded(cloud, pair[0], pair[1]);
    assertExcluded(transfer, pair[0], pair[1]);
  }
});

test('ios permission prompts are translated for the web app languages', function() {
  const project = read('ios/App/App.xcodeproj/project.pbxproj');
  const resources = project.match(/\/\* Begin PBXResourcesBuildPhase section \*\/([\s\S]*?)\/\* End PBXResourcesBuildPhase section \*\//);
  assert.ok(resources, 'PBXResourcesBuildPhase');
  const files = resources[1].match(/files = \(([\s\S]*?)\);/);
  assert.ok(files, 'Resources files list');
  assert.match(files[1], /B7E4A1C21FED79650016A002 \/\* InfoPlist\.strings in Resources \*\//);
  const plist = read('ios/App/App/Info.plist');
  for (const key of USAGE_KEYS) {
    assert.match(plist, new RegExp('<key>' + key + '</key>'));
  }
  for (const locale of LOCALES) {
    const strings = read('ios/App/App/' + locale + '.lproj/InfoPlist.strings');
    for (const key of USAGE_KEYS) {
      const match = strings.match(new RegExp(key + '\\s*=\\s*"(.+)";'));
      assert.ok(match, locale + ' ' + key);
      assert.ok(match[1].trim().length > 0);
    }
    assert.match(project, new RegExp(locale + '\\.lproj/InfoPlist\\.strings'));
  }
});
