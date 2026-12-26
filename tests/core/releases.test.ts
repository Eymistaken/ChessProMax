import test from 'node:test';
import assert from 'node:assert/strict';
import { apkFromRelease, compareVersions, versionParts } from '../../src/core/releases.ts';
import { buildManifest } from '../../scripts/release/latest-json.mjs';

test('versions compare by major, minor and patch', () => {
  assert.deepEqual(versionParts('v1.7.0'), [1, 7, 0]);
  assert.deepEqual(versionParts('1.10.2-beta.1'), [1, 10, 2]);
  assert.equal(versionParts('nightly'), null);
  assert.ok(compareVersions('1.7.0', '1.6.1') > 0);
  assert.ok(compareVersions('v1.6.1', '1.7.0') < 0);
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0);
  assert.equal(compareVersions('v1.7.0', '1.7.0'), 0);
  assert.equal(compareVersions('latest', '1.7.0'), 0);
});

const DIGEST = 'ab'.repeat(32);
const asset = (name: string, size = 1234) => ({
  name,
  size,
  digest: `sha256:${DIGEST}`,
  browser_download_url: `https://github.com/Eymistaken/ChessProMax/releases/download/v1.7.0/${name}`,
});

test('the Android APK is found in a GitHub release', () => {
  const release = {
    tag_name: 'v1.7.0',
    draft: false,
    prerelease: false,
    assets: [asset('ChessProMax-1.7.0-x86_64.AppImage'), asset('ChessProMax-1.7.0-android.apk', 52_000_000), asset('SHA256SUMS.txt')],
  };
  assert.deepEqual(apkFromRelease(release), {
    version: '1.7.0',
    url: 'https://github.com/Eymistaken/ChessProMax/releases/download/v1.7.0/ChessProMax-1.7.0-android.apk',
    size: 52_000_000,
    sha256: DIGEST,
  });
  const plain = { ...release, assets: [{ ...asset('ChessProMax-1.7.0-android.apk'), digest: undefined }] };
  assert.equal(apkFromRelease(plain)?.sha256, '');
});

test('drafts, pre-releases and releases without an APK are ignored', () => {
  const base = { tag_name: 'v1.7.0', draft: false, prerelease: false, assets: [asset('ChessProMax-1.7.0-android.apk')] };
  assert.equal(apkFromRelease({ ...base, draft: true }), null);
  assert.equal(apkFromRelease({ ...base, prerelease: true }), null);
  assert.equal(apkFromRelease({ ...base, tag_name: 'nightly' }), null);
  assert.equal(apkFromRelease({ ...base, assets: [asset('ChessProMax-1.7.0-x86_64.AppImage')] }), null);
  assert.equal(apkFromRelease({ ...base, assets: [{ ...asset('ChessProMax-1.7.0-android.apk'), browser_download_url: 'http://example.com/a.apk' }] }), null);
  assert.equal(apkFromRelease(null), null);
});

test('latest.json lists every desktop build with its signature', () => {
  const files = [
    'ChessProMax-1.7.0-x86_64.AppImage',
    'ChessProMax-1.7.0-x86_64.AppImage.sig',
    'ChessProMax-1.7.0-windows-x64-setup.exe',
    'ChessProMax-1.7.0-windows-x64-setup.exe.sig',
    'ChessProMax-1.7.0-windows-x64-portable.exe',
    'ChessProMax-1.7.0-windows-x64-portable.exe.sig',
    'ChessProMax-1.7.0-android.apk',
  ];
  const m = buildManifest(files, (name) => `sig of ${name}\n`, { tag: 'v1.7.0', date: new Date('2026-12-06T12:00:00.123Z') });
  assert.equal(m.version, '1.7.0');
  assert.equal(m.pub_date, '2026-12-06T12:00:00Z');
  assert.deepEqual(Object.keys(m.platforms).sort(), [
    'linux-x86_64',
    'linux-x86_64-appimage',
    'windows-x86_64',
    'windows-x86_64-nsis',
    'windows-x86_64-portable',
  ]);
  assert.deepEqual(m.platforms['linux-x86_64'], {
    signature: 'sig of ChessProMax-1.7.0-x86_64.AppImage.sig',
    url: 'https://github.com/Eymistaken/ChessProMax/releases/download/v1.7.0/ChessProMax-1.7.0-x86_64.AppImage',
  });
  assert.equal(m.platforms['windows-x86_64'].url, m.platforms['windows-x86_64-nsis'].url);
  assert.match(m.platforms['windows-x86_64-portable'].url, /portable\.exe$/);
});

test('latest.json refuses a release with a missing build or signature', () => {
  const files = ['ChessProMax-1.7.0-x86_64.AppImage', 'ChessProMax-1.7.0-x86_64.AppImage.sig', 'ChessProMax-1.7.0-windows-x64-setup.exe'];
  assert.throws(() => buildManifest(files, () => 'sig', { tag: 'v1.7.0' }), /setup\.exe\.sig/);
  assert.throws(() => buildManifest([], () => 'sig', { tag: 'nightly' }), /not a release tag/);
});
