import { test, expect, openTestHome, openSearch, searchEvents, configureSearch } from './fixtures.js'

const QUIET_MS = 3000
const SLOW_CHECK_MS = 60000

const labeled = (position, title) => `<div class="rex-serp-block-main" data-rpos="${position}"><a href="/goto?${title}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite></div>`
const LABELED_PAGE = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">${labeled(1, 'Alpha')}${labeled(2, 'Beta')}</div></div></div></body>`

async function startCount(serviceWorker) {
  return (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length
}

async function removedCount(serviceWorker) {
  return (await searchEvents(serviceWorker, 'block')).filter((event) => event.change === 'removed').length
}

async function openLabeledPage(context, extensionId, serviceWorker, google) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google } }, { labeling: false })
  const page = await openSearch(context, LABELED_PAGE, 'first query')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).length, { timeout: 15000 }).toBe(2)
  await page.waitForTimeout(1000)

  return page
}

test('with query_check_ms 60000, a same-tab search with no label change starts no new page view within 3 s', async ({ context, extensionId, serviceWorker }) => {
  const page = await openLabeledPage(context, extensionId, serviceWorker, { query_check_ms: SLOW_CHECK_MS })

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await page.waitForTimeout(QUIET_MS)

  expect(await startCount(serviceWorker)).toBe(1)
})

test('with the default query_check_ms, the same search starts a new page view within 3 s (control)', async ({ context, extensionId, serviceWorker }) => {
  const page = await openLabeledPage(context, extensionId, serviceWorker, {})

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))

  await expect.poll(() => startCount(serviceWorker), { timeout: QUIET_MS }).toBe(2)
})

test('with block_check_ms 60000, a removed block is not recorded within 3 s', async ({ context, extensionId, serviceWorker }) => {
  const page = await openLabeledPage(context, extensionId, serviceWorker, { block_check_ms: SLOW_CHECK_MS })

  await page.evaluate(() => document.querySelector('[data-rpos="2"]').remove())
  await page.waitForTimeout(QUIET_MS)

  expect(await removedCount(serviceWorker)).toBe(0)
})

test('with the default block_check_ms, the removed block is recorded within 3 s (control)', async ({ context, extensionId, serviceWorker }) => {
  const page = await openLabeledPage(context, extensionId, serviceWorker, {})

  await page.evaluate(() => document.querySelector('[data-rpos="2"]').remove())

  await expect.poll(() => removedCount(serviceWorker), { timeout: QUIET_MS }).toBe(1)
})
