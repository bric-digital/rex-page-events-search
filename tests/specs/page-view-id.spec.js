import { test, expect, openTestHome, openSearch, searchEvents } from './fixtures.js'

const ATTRIBUTE = 'data-rex-search-page-view-id'
const EVENT = 'rex-search-page-view'

const PAGE = '<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso"><div data-rpos="1"><a href="/goto?a"><h3>Alpha</h3></a></div></div></div></div></body>'

async function startIds(serviceWorker) {
  return (await searchEvents(serviceWorker, 'page'))
    .filter((event) => event.phase === 'start')
    .map((event) => event.page_view_id)
}

function pageViewIdOnPage(page) {
  return page.evaluate((name) => document.documentElement.getAttribute(name), ATTRIBUTE)
}

test('the page carries the page_view_id of the page view that started on load', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, PAGE, 'first query')

  await expect.poll(async () => (await startIds(serviceWorker)).length).toBe(1)
  const [loadView] = await startIds(serviceWorker)

  await expect.poll(() => pageViewIdOnPage(page)).toBe(loadView)
})

test('a new page view in the same document replaces the page_view_id and announces it', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, PAGE, 'first query')

  await expect.poll(async () => (await startIds(serviceWorker)).length).toBe(1)
  await page.evaluate((name) => {
    window.announcedIds = []
    document.addEventListener(name, () => {
      window.announcedIds.push(document.documentElement.getAttribute('data-rex-search-page-view-id'))
    })
  }, EVENT)
  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await expect.poll(async () => (await startIds(serviceWorker)).length).toBe(2)
  const [loadView, queryChangeView] = await startIds(serviceWorker)

  expect(queryChangeView).not.toBe(loadView)
  await expect.poll(() => pageViewIdOnPage(page)).toBe(queryChangeView)
  await expect.poll(() => page.evaluate(() => window.announcedIds)).toEqual([queryChangeView])
})
