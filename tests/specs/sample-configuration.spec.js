import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { test, expect, openTestHome, openSearch, readFixture, recordedEvents } from './fixtures.js'

// config.sample.json lists every optional setting at its default; the live
// configuration holds only what is in use. The sample and configurationDetails() must describe the same keys.
const SAMPLE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../config.sample.json')
const SITE_PLACEHOLDER = '<site identifier, e.g. google>'

function keyPaths(value, prefix = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return [prefix]
  }

  return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix === '' ? key : `${prefix}.${key}`))
}

test('the sample configuration and configurationDetails() describe the same settings', async ({ serviceWorker }) => {
  const sample = JSON.parse(await readFile(SAMPLE_PATH, 'utf8'))
  const details = await serviceWorker.evaluate(() => self.rexPageEventsSearchPlugin.configurationDetails())
  const documented = keyPaths(details).map((key) => key.replace(SITE_PLACEHOLDER, 'google'))

  expect(keyPaths(sample).sort()).toEqual(documented.sort())
})

test('the module records a page with the sample configuration', async ({ context, extensionId, serviceWorker }) => {
  const sample = JSON.parse(await readFile(SAMPLE_PATH, 'utf8'))
  const home = await openTestHome(context, extensionId)

  await home.evaluate(async (section) => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration

    configuration.page_events_search = section
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  }, sample.page_events_search)
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await recordedEvents(serviceWorker))
    .some((event) => event.name === 'page-events-search-block'), { timeout: 15000 }).toBe(true)
})
