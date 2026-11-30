import { test, expect, openTestHome, openSearch, readFixture, recordedEvents } from './fixtures.js'

const CONFIGURATION_DELAY_MS = 2000

// On the first page after install the configuration may not be stored yet. The module asks rex-core
// to wait for it rather than giving up.
test('a page opened before the configuration is stored is still recorded', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const stored = await serviceWorker.evaluate(async () => {
    const { REXConfiguration } = await chrome.storage.local.get('REXConfiguration')

    await chrome.storage.local.remove('REXConfiguration')

    return REXConfiguration
  })

  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')
  await new Promise((resolve) => setTimeout(resolve, CONFIGURATION_DELAY_MS))

  // Control: nothing is recorded while there is no configuration.
  const recordedBeforeRestore = (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block')
  expect(recordedBeforeRestore).toEqual([])

  await serviceWorker.evaluate((configuration) => chrome.storage.local.set({ REXConfiguration: configuration }), stored)

  await expect.poll(async () => (await recordedEvents(serviceWorker))
    .some((event) => event.name === 'page-events-search-block'), { timeout: 15000 }).toBe(true)
})
