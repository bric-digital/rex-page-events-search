import { readFile } from 'node:fs/promises'

import { test, expect } from './fixtures.js'

const JQUERY_MARKER = 'jquery: version'

function testBundle(name) {
  return readFile(new URL(`../extension/js/${name}/bundle.js`, import.meta.url), 'utf8')
}

test('the service worker test bundle holds no jQuery', async () => {
  expect(await testBundle('serviceWorker')).not.toContain(JQUERY_MARKER)
})

test('the browser test bundle holds jQuery (control)', async () => {
  expect(await testBundle('browser')).toContain(JQUERY_MARKER)
})
