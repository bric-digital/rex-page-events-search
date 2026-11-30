import { test, expect, openTestHome, openSearch, searchEvents, configureSearch } from './fixtures.js'

const PAGE = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">
  <div data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite></div>
  </div></div></div></body>`

async function startRecords(serviceWorker) {
  return (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start')
}

async function openRecordedPage(context, extensionId, serviceWorker) {
  const home = await openTestHome(context, extensionId)
  const page = await openSearch(context, PAGE, 'enabled change')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).some((event) => event.change === 'found'), { timeout: 15000 }).toBe(true)

  return { home, page }
}

test('a page open when enabled turns false still sends its closing records', async ({ context, extensionId, serviceWorker }) => {
  const { home, page } = await openRecordedPage(context, extensionId, serviceWorker)
  const [start] = await startRecords(serviceWorker)

  await configureSearch(home, { enabled: false })
  await page.waitForTimeout(1000)
  await page.close({ runBeforeUnload: true })

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page'))
    .some((event) => event.phase === 'end' && event.page_view_id === start.page_view_id), { timeout: 5000 }).toBe(true)
})

test('the next page loaded after enabled turns false records nothing', async ({ context, extensionId, serviceWorker }) => {
  const { home, page } = await openRecordedPage(context, extensionId, serviceWorker)

  await configureSearch(home, { enabled: false })
  await page.waitForTimeout(1000)
  const nextPage = await openSearch(context, PAGE, 'next page')

  // Control: the labels show the extension's content script ran on the next page.
  await expect.poll(() => nextPage.locator('.rex-serp-block-main').count(), { timeout: 10000 }).toBeGreaterThan(0)
  await nextPage.waitForTimeout(2000)

  expect((await startRecords(serviceWorker)).length).toBe(1)
})
