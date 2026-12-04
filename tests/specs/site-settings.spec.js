import { test, expect, openTestHome, openSearch, recordedEvents, searchEvents, watchWarnings } from './fixtures.js'

const PAGE = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">
  <div><a href="/goto?alpha"><h3>Alpha</h3></a><cite>https://alpha.example</cite></div>
  </div></div></div></body>`

async function setSites(home, sites) {
  await home.evaluate(async (sitesValue) => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration

    configuration.page_events_search.sites = sitesValue
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  }, sites)
}

async function clickAlphaAndWait(context, serviceWorker) {
  const page = await openSearch(context, PAGE, 'site settings')

  // Control: the block is recorded, so the module is running on this page.
  await expect.poll(async () => (await recordedEvents(serviceWorker))
    .some((event) => event.name === 'page-events-search-block'), { timeout: 15000 }).toBe(true)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('h3', { hasText: 'Alpha' }).click()
  await page.waitForTimeout(1000)

  return (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-click')
}

test('sites.default applies to every site', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await setSites(home, { default: { record_clicks: false } })

  expect(await clickAlphaAndWait(context, serviceWorker)).toEqual([])
})

test('a site\'s own entry overrides sites.default', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await setSites(home, { default: { record_clicks: false }, google: { record_clicks: true } })

  expect((await clickAlphaAndWait(context, serviceWorker)).length).toBe(1)
})

test('unusable settings are ignored, their defaults kept, and a warning logged for each', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const home = await openTestHome(context, extensionId)
  await setSites(home, { google: { visibility_step: 0, coalesce_ms: 'fast', record_clicks: 'yes' } })
  await openSearch(context, PAGE, 'site settings')

  await expect.poll(async () => (await recordedEvents(serviceWorker))
    .some((event) => event.name === 'page-events-search-exposure' && event.payload.fraction > 0), { timeout: 15000 }).toBe(true)
  expect(warnings.filter((text) => text.includes('visibility_step'))).toHaveLength(1)
  expect(warnings.filter((text) => text.includes('coalesce_ms'))).toHaveLength(1)
  expect(warnings.filter((text) => text.includes('record_clicks'))).toHaveLength(1)
})

const TALL_PAGE = `<!doctype html><body style="margin:0"><div id="rcnt"><div id="center_col"><div id="rso">
  <div style="height:300px"><a href="/goto?alpha"><h3 style="margin:0">Alpha</h3></a><cite>https://alpha.example</cite></div>
  </div></div></div></body>`

async function resizedAfterShift(context, serviceWorker, shiftPx) {
  const page = await openSearch(context, TALL_PAGE, 'geometry step')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).length, { timeout: 15000 }).toBe(1)
  await page.evaluate((height) => {
    const spacer = document.createElement('div')
    spacer.style.height = `${height}px`
    document.getElementById('rcnt').before(spacer)
  }, shiftPx)
  await page.waitForTimeout(1500)

  return (await searchEvents(serviceWorker, 'block')).filter((event) => event.change === 'resized')
}

test('geometry_step_px defaults to 10', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)

  expect(await resizedAfterShift(context, serviceWorker, 10)).toHaveLength(1)
})

test('a site\'s geometry_step_px replaces the default', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await setSites(home, { google: { geometry_step_px: 300 } })

  expect(await resizedAfterShift(context, serviceWorker, 200)).toEqual([])
})

test('a negative geometry_step_px is ignored with a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const home = await openTestHome(context, extensionId)
  await setSites(home, { google: { geometry_step_px: -1 } })

  expect(await resizedAfterShift(context, serviceWorker, 9)).toEqual([])
  expect(warnings.filter((text) => text.includes('geometry_step_px'))).toHaveLength(1)
})
