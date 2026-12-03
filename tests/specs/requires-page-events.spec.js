import { test, expect, openTestHome, openSearch, readFixture, recordedEvents } from './fixtures.js'

// The test extension imports only rex-page-events-search, so rex-page-events records can only appear
// if the module brings rex-page-events in itself. rex-core injects the browser bundle after the page
// starts loading, by which time the page's pageshow has fired, so the browser half is checked with
// page_hide instead of page_show.

const pageEvents = async (serviceWorker, eventType) => (await recordedEvents(serviceWorker))
  .filter((event) => event.name === 'rex-page-event' && event.payload.event_type === eventType)

test('importing the module registers the service-worker half of rex-page-events', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await pageEvents(serviceWorker, 'tab_open')).length, { timeout: 15000 }).toBeGreaterThan(0)
})

test('importing the module registers the browser half of rex-page-events', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  // Wait until the module's own records show the browser bundle is running in the page.
  await expect.poll(async () => (await recordedEvents(serviceWorker))
    .some((event) => event.name === 'page-events-search-block'), { timeout: 15000 }).toBe(true)
  await page.close({ runBeforeUnload: true })

  await expect.poll(async () => (await pageEvents(serviceWorker, 'page_hide')).length, { timeout: 15000 }).toBeGreaterThan(0)
})
