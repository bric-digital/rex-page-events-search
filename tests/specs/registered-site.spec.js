import { test, expect, openTestHome, openSearch, recordedEvents, searchEvents, configureSearch } from './fixtures.js'

const RESULT_PAGE = '<!doctype html><style>h3 { margin: 0 }</style><body style="margin:0"><div id="result" style="height:300px"><a href="/goto?one"><h3>One result</h3></a></div></body>'

// Serves the given HTML at a test-only address that matches no Google rule, with every other request blocked.
async function openTestSitePage(context, url, html = RESULT_PAGE) {
  await context.unrouteAll()
  await context.route('**/*', (route) => {
    const requested = route.request().url()

    if (requested.startsWith('chrome-extension://')) {
      return route.continue()
    }

    if (requested.startsWith('https://results.test/')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    }

    return route.abort()
  })

  const page = await context.newPage()

  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto(url)

  return page
}

async function hasSearchRecords(serviceWorker) {
  return (await recordedEvents(serviceWorker)).some((event) => event.name.startsWith('page-events-search-'))
}

async function startCount(serviceWorker) {
  return (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length
}

test('a registered site records page, block and exposure records with its engine', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openTestSitePage(context, 'https://results.test/find?q=one')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')?.engine, { timeout: 15000 }).toBe('test-results')
  await page.waitForTimeout(1000)
  expect(await searchEvents(serviceWorker, 'block')).toEqual([])

  await page.evaluate(() => document.getElementById('result').classList.add('results-block'))

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block'))
    .filter((event) => event.change === 'found')
    .map((event) => [event.engine, event.type, event.query]), { timeout: 5000 }).toEqual([['test-results', 'organic', 'one']])
  await expect.poll(async () => (await searchEvents(serviceWorker, 'exposure'))
    .some((event) => event.engine === 'test-results' && event.fraction === 1), { timeout: 5000 }).toBe(true)
})

test('a page that matches no site records nothing (control)', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { debug: true })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openTestSitePage(context, 'https://results.test/other?q=x')

  // Control: the module read its configuration on this page, so it ran there.
  await expect.poll(() => pageLog.some((text) => text.startsWith('[rex-page-events-search] Configuration:')), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(2000)

  expect(await hasSearchRecords(serviceWorker)).toBe(false)
})

test('a registered site that defines no label prefix records nothing and logs a failure', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openTestSitePage(context, 'https://results.test/noprefix?q=x')

  await expect.poll(() => pageLog.some((text) => text.includes('[rex-page-events-search] could not start')), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(1000)

  expect(await hasSearchRecords(serviceWorker)).toBe(false)
})

const PANEL_PAGE = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">
  <div class="rex-serp-block-main" data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite></div>
  </div></div></div><div role="dialog" id="panel"><div id="local-place-viewer"><a href="/goto?url=gym">Website</a></div></div></body>`

test('adding the local panel label starts the check for a new search', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google: { query_check_ms: 60000 } } }, { labeling: false })
  const page = await openSearch(context, PANEL_PAGE, 'first query')

  await expect.poll(() => startCount(serviceWorker), { timeout: 15000 }).toBe(1)
  await page.waitForTimeout(1000)
  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await page.waitForTimeout(1000)
  await page.evaluate(() => document.getElementById('panel').classList.add('rex-serp-local-panel'))

  await expect.poll(() => startCount(serviceWorker), { timeout: 2000 }).toBe(2)
})
