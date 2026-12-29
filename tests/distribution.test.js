import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import viteConfig from '../vite.config.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('Production and Pages use separate build and preview directories', () => {
  for (const mode of ['production', 'pages-test']) {
    for (const options of [{ command: 'build' }, { command: 'serve', isPreview: true }]) {
      const config = viteConfig({ mode, ...options });
      assert.equal(config.build.outDir, 'dist/' + mode);
    }
  }
});

test('Build manifests agree on version and license', () => {
  const { version, license } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(license, 'MPL-2.0');
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  assert.equal(lock.packages[''].license, license);
});

for (const path of ['vite/LICENSE.md', 'rolldown/LICENSE']) {
  test('Complete MIT notice for ' + path, () => {
    const installed = read('node_modules/' + path);
    const notice = installed.match(/^MIT License\n[\s\S]*?^SOFTWARE\.$/m);
    assert.ok(notice, 'Check the installed license format');
    assert.ok(read('THIRD_PARTY_NOTICES.txt').includes(notice[0]));
  });
}
