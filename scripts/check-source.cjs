const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const setup = require('../web/storage-setup.js');
const allowed = new Set([
  '.github/workflows/macos.yml', '.gitignore', 'README.md', 'scripts/check-source.cjs',
  'storage-setup.example.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src-tauri/build.rs',
  'src-tauri/capabilities/default.json', 'src-tauri/tauri.conf.json',
  'src-tauri/icons/icon.icns', 'src-tauri/icons/icon.ico', 'src-tauri/icons/icon.png', 'src-tauri/icons/icon.svg',
  'src-tauri/src/main.rs', 'src-tauri/src/history.rs', 'src-tauri/src/lossless.rs',
  'web/index.html', 'web/manga reader.html', 'web/order-editor.css', 'web/order-editor.js',
  'web/edit-history.js', 'web/spread-tools.js', 'web/storage-setup.js',
]);
const tracked = execFileSync('git', ['ls-files', '-z'], {encoding: 'utf8'}).split('\0').filter(Boolean);
assert.deepEqual(tracked.sort(), [...allowed].sort(), 'Review new tracked files before publishing.');
const studioMarkers = new RegExp(['o' + 'sean', 'code' + 'berg', 'serve' + 'proxy', '/apps/' + '[a-z]'].join('|'), 'i');
const credentialPattern = /(?:gh[pousr]_[A-Za-z0-9]{25,}|github_pat_[A-Za-z0-9_]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|BEGIN [A-Z ]*PRIVATE KEY)/;
for (const name of tracked) {
  if (name.endsWith('check-source.cjs')) continue;
  const bytes = fs.readFileSync(name), text = bytes.toString('utf8');
  assert(!studioMarkers.test(text), 'Studio content found in ' + name);
  assert(!credentialPattern.test(text), 'Credential pattern found in ' + name);
  if (!/\.(?:png|ico|icns|lock)$/.test(name)) {
    assert(!/(?:secret(?:Key)?|keyId|apiKey|accessToken)["']?\s*:\s*["'][A-Za-z0-9_/-]{16,}/i.test(text), 'Possible saved secret in ' + name);
  }
}
for (const name of ['web/index.html', 'web/manga reader.html']) {
  const text = fs.readFileSync(name, 'utf8');
  for (const match of text.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    if (match[1].trim()) new vm.Script(match[1], {filename: name});
  }
}
const blank = setup.parse(fs.readFileSync('storage-setup.example.json', 'utf8'));
assert.equal(blank.secret, '');
assert.equal(blank.keyId, '');
assert.equal(blank.endpoint, '');
assert(!setup.ready(blank));
const kind = 'aws', region = 'eu-west-2';
const config = setup.parse(JSON.stringify({
  _type: 'manga-chapter-builder-cfg', _version: 1, provider: kind, region,
  bucket: 'example-comics', keyId: 'fixture-key', secret: 'fixture-secret',
}));
assert(setup.ready(config));
assert.equal(config.endpoint, 'https://s3.eu-west-2.amazonaws.com');
assert.equal(setup.endpoint('r2', '0'.repeat(32), ''), 'https://' + '0'.repeat(32) + '.r2.cloudflarestorage.com');
assert.equal(setup.endpoint('custom', 'http://s3.example.test', 'local'), '');
assert.equal(setup.endpoint('custom', 'https://name@s3.example.test', 'local'), '');
assert(setup.requestAllowed('https://s3.example.test/api', 'https://s3.example.test/api/comics/page.webp'));
assert(!setup.requestAllowed('https://s3.example.test/api', 'https://s3.example.test/api-other/comics/page.webp'));
assert(!setup.requestAllowed('https://s3.example.test/api', 'https://other.example.test/api/comics/page.webp'));
console.log('Public source allowlist, credential scan, JavaScript and profile checks passed.');
