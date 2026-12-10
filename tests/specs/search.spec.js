import { readFile, readdir } from 'node:fs/promises'
import { test, expect, openTestHome, openSearch, readFixture, recordedEvents, searchEvents, clearRecordedEvents } from './fixtures.js'

const EXPECTED_SUFFIX = '.expected.json'

// Every saved page with an expected block list, searched for the words in its file name.
async function savedPages() {
  const files = await readdir(new URL('../fixtures/', import.meta.url))

  return files
    .filter((file) => file.endsWith(EXPECTED_SUFFIX))
    .map((file) => file.slice(0, -EXPECTED_SUFFIX.length))
}

// Latest known state of each block in the most recent page view: found, then any moved or removed.
async function currentBlocks(serviceWorker) {
  const events = await searchEvents(serviceWorker, 'block')
  const pageViewId = events.at(-1)?.page_view_id
  const byId = new Map()

  for (const event of events.filter((e) => e.page_view_id === pageViewId)) {
    byId.set(event.block_id, event)
  }

  return [...byId.values()].filter((block) => block.change !== 'removed').sort((a, b) => a.position - b.position)
}

async function latestExposure(serviceWorker, blockId) {
  const events = (await searchEvents(serviceWorker, 'exposure')).filter((event) => event.block_id === blockId)
  const last = events.at(-1)

  return last && { fraction: last.fraction, visible_px: last.visible_px }
}

const organic = (title, height = 300) => `<div style="height:${height}px" data-rpos="1"><a href="/goto?${encodeURIComponent(title)}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite><span class="more">Show more</span></div>`
// Heading margins are zeroed so each block's box is exactly its height (a first child's margin would collapse through it).
const SYNTHETIC = (extraTop = '') => `<!doctype html><style>h2, h3 { margin: 0 }</style><body style="margin:0">${extraTop}<div id="rcnt"><div id="center_col"><div id="rso">
  ${organic('Alpha')}${organic('Beta')}${organic('Gamma', 1800)}<div style="height:2000px">filler block</div>
  </div></div></div></body>`

test('configured typing reproduces the expected block list on every fixture', async ({ context, extensionId, serviceWorker }) => {
  test.setTimeout(240000)
  await openTestHome(context, extensionId)

  for (const slug of await savedPages()) {
    await clearRecordedEvents(serviceWorker)
    const expected = JSON.parse(await readFixture(`${slug}${EXPECTED_SUFFIX}`))
    const page = await openSearch(context, await readFixture(`${slug}.html`), slug.replaceAll('-', ' '))

    await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { message: slug, timeout: 10000 }).toBe(expected.length)
    const blocks = await currentBlocks(serviceWorker)
    expect(blocks.map((block) => [block.type, block.column, block.contains_ads]), slug).toEqual(expected)
    expect(blocks.map((block) => block.position), slug).toEqual(expected.map((_, index) => index + 1))
    await page.close()
  }
})

test('a result placed by rex-local-search is typed treated_result at its place in the page', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture('coffee-near-me.html'), 'coffee near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(11)
  await page.evaluate(() => {
    const firstOrganic = document.querySelector('.rex-serp-block-main:has(a h3):has(cite)')
    const card = firstOrganic.cloneNode(true)

    card.classList.add('rex-local-search-collapsed')
    firstOrganic.before(card)
  })

  await expect.poll(async () => (await currentBlocks(serviceWorker)).map((block) => [block.position, block.type]).slice(0, 4), { timeout: 5000 }).toEqual([
    [1, 'local_pack'], [2, 'ai_overview'], [3, 'treated_result'], [4, 'organic'],
  ])
})

test('a block that holds a result placed by rex-local-search, as after a reorder, is typed treated_result', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture('coffee-near-me.html'), 'coffee near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(11)
  await page.evaluate(() => {
    const firstOrganic = document.querySelector('.rex-serp-block-main:has(a h3):has(cite)')
    const card = document.createElement('div')

    card.classList.add('rex-local-search-collapsed')
    card.setAttribute('data-rex-local-search-contains-ads', 'true')
    card.innerHTML = '<a href="/search?q=coffee&udm=local"><h3>BEST RESULTS for COFFEE NEAR ME</h3></a>'
    firstOrganic.replaceChildren(card)
  })

  await expect.poll(async () => (await currentBlocks(serviceWorker)).map((block) => [block.position, block.type, block.contains_ads]).slice(0, 3), { timeout: 5000 }).toEqual([
    [1, 'local_pack', false], [2, 'ai_overview', false], [3, 'treated_result', true],
  ])
})

test('a block whose result rex-local-search replaces is removed, and the result in its place is a new block', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture('coffee-near-me.html'), 'coffee near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(11)
  const replaced = (await currentBlocks(serviceWorker)).find((block) => block.type === 'organic')

  await page.evaluate(() => {
    const firstOrganic = document.querySelector('.rex-serp-block-main:has(a h3):has(cite)')
    const card = document.createElement('div')

    card.classList.add('rex-local-search-collapsed')
    card.innerHTML = '<a href="/search?q=coffee&udm=local"><h3>BEST RESULTS for COFFEE NEAR ME</h3></a>'
    firstOrganic.replaceChildren(card)
  })

  await expect.poll(async () => (await currentBlocks(serviceWorker)).some((block) => block.type === 'treated_result'), { timeout: 5000 }).toBe(true)
  const treated = (await currentBlocks(serviceWorker)).find((block) => block.type === 'treated_result')
  const replacedRecords = (await searchEvents(serviceWorker, 'block')).filter((event) => event.block_id === replaced.block_id)

  expect(treated.block_id).not.toBe(replaced.block_id)
  expect(treated.position).toBe(replaced.position)
  expect(replacedRecords.map((event) => [event.change, event.type])).toEqual([['found', 'organic'], ['removed', 'organic']])
})

test('a result rex-local-search marks as replacing an element with ads is flagged as holding ads', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture('coffee-near-me.html'), 'coffee near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(11)
  await page.evaluate(() => {
    const organicResults = document.querySelectorAll('.rex-serp-block-main:has(a h3):has(cite)')

    for (const [index, organicResult] of [organicResults[0], organicResults[1]].entries()) {
      const card = organicResult.cloneNode(true)

      card.classList.add('rex-local-search-collapsed')

      if (index === 0) {
        card.setAttribute('data-rex-local-search-contains-ads', 'true')
      }

      organicResult.before(card)
    }
  })

  await expect.poll(async () => (await currentBlocks(serviceWorker)).filter((block) => block.type === 'treated_result').map((block) => block.contains_ads), { timeout: 5000 }).toEqual([true, false])
})

test('an AI Overview is typed by any of its headings, and one inside People also ask stays part of that block', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const heading = (text) => `<div role="heading">${text}</div>`
  const html = `<!doctype html><body><div id="rcnt">
    <div>${heading('Some City')}${heading('AI Mode Conversation')}${heading('AI Overview')}<p>An answer written by the search engine.</p></div>
    <div id="center_col"><div id="rso">
      <div>${heading('People also ask')}<div>${heading('AI Overview')}<p>An answer to one of the questions.</p></div></div>
      ${organic('Alpha')}
    </div></div></div></body>`

  await openSearch(context, html, 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(3)
  expect((await currentBlocks(serviceWorker)).map((block) => [block.type, block.column])).toEqual([
    ['ai_overview', 'top'], ['people_also_ask', 'main'], ['organic', 'main'],
  ])
})

// An organic result with extra content after its link and cite.
const organicWith = (title, extra) => `<div data-rpos="1"><a href="/goto?${encodeURIComponent(title)}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite>${extra}</div>`

test('an organic result titled like a top sights heading, or holding a place\'s links, stays organic, with its fields', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const html = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">
    ${organic('Things to do in Chicago')}${organic('Top sights in Paris')}${organic('Top experiences')}
    ${organicWith('Rated cafe', '<span>4.5</span><a href="/search?q=rated+cafe+reviews" aria-label="1,234 reviews">(1,234)</a>')}
    ${organicWith('Mapped cafe', '<a href="/maps/place/mapped+cafe">Mapped cafe on the map</a>')}
    ${organicWith('Routed cafe', '<div aria-label="Directions to Routed cafe">Get there</div>')}
    </div></div></div></body>`

  await openSearch(context, html, 'things to do')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(6)
  expect((await currentBlocks(serviceWorker)).map((block) => [block.type, block.title, block.link, block.citation])).toEqual([
    ['organic', 'Things to do in Chicago', `/goto?${encodeURIComponent('Things to do in Chicago')}`, 'https://things to do in chicago.example › page'],
    ['organic', 'Top sights in Paris', `/goto?${encodeURIComponent('Top sights in Paris')}`, 'https://top sights in paris.example › page'],
    ['organic', 'Top experiences', `/goto?${encodeURIComponent('Top experiences')}`, 'https://top experiences.example › page'],
    ['organic', 'Rated cafe', `/goto?${encodeURIComponent('Rated cafe')}`, 'https://rated cafe.example › page'],
    ['organic', 'Mapped cafe', `/goto?${encodeURIComponent('Mapped cafe')}`, 'https://mapped cafe.example › page'],
    ['organic', 'Routed cafe', `/goto?${encodeURIComponent('Routed cafe')}`, 'https://routed cafe.example › page'],
  ])
})

test('organic and ad blocks carry the Search Mirror fields; others carry none', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(13)
  const blocks = await currentBlocks(serviceWorker)
  const first = blocks.find((block) => block.type === 'organic')
  expect(first).toMatchObject({ title: 'JAD 10 GOR Hox sul Taknox, WEN - Piffim 3311 - Qua', query: 'gyms near me', engine: 'google' })
  expect(first.citation).toMatch(/^https:\/\/www\.site-\d+\.example/)
  expect(first.link).toMatch(/^\/goto\?/)
  expect(blocks.filter((block) => block.type !== 'organic' && block.type !== 'ad').every((block) => block.link === null && block.title === null && block.snippet === null)).toBe(true)
  expect(typeof first.tab_id).toBe('number')
  expect(typeof first.when).toBe('number')
})

test('a record is a persistEvent message from rex-page-events-search with its time in when', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const before = Date.now()
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  const blockMessages = async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block')

  await expect.poll(async () => (await blockMessages()).length, { timeout: 10000 }).toBeGreaterThan(0)
  const [message] = await blockMessages()

  expect(message.source).toBe('rex-page-events-search')
  expect(message.whenIsDateString).toBe(true)
  expect(message.when).toBeGreaterThanOrEqual(before)
  expect(message.when).toBeLessThanOrEqual(Date.now())
  expect(typeof message.payload.tab_id).toBe('number')
  expect(typeof message.payload.window_id).toBe('number')
  expect(message.payload.query).toBe('gyms near me')
  expect(message.payload).not.toHaveProperty('date')
  expect(message.payload).not.toHaveProperty('name')
  expect(message.payload).not.toHaveProperty('payload')
})

test('the service worker part replies once to its own message and to no other', async ({ serviceWorker }) => {
  const replies = await serviceWorker.evaluate(async () => {
    const send = (message) => new Promise((resolve) => {
      self.rexCorePlugin.handleMessage(message, null, (responses) => resolve(responses))
    })
    const otherReplies = []
    const otherHandled = self.rexPageEventsSearchPlugin.handleMessage({ messageType: 'somethingElse' }, null, (reply) => otherReplies.push(reply))

    return {
      recorded: await send({ messageType: 'pageEventsSearchEvent', event: { name: 'page-events-search-state', payload: { state: 'focus' } } }),
      noEvent: await send({ messageType: 'pageEventsSearchEvent' }),
      other: { handled: otherHandled, replies: otherReplies },
    }
  })

  expect(replies.recorded).toEqual([{ messageType: 'pageEventsSearchEvent', handler: 'rex-page-events-search', outcome: 'success' }])
  expect(replies.noEvent).toEqual([{ messageType: 'pageEventsSearchEvent', handler: 'rex-page-events-search', outcome: 'error', error: { message: 'pageEventsSearchEvent needs an event.' } }])
  expect(replies.other).toEqual({ handled: false, replies: [] })
})

test('visibility is recorded as share and pixels, and follows scrolling', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic', { width: 800, height: 600 })

  await expect.poll(() => latestExposure(serviceWorker, 'b1')).toEqual({ fraction: 1, visible_px: 300 })
  await expect.poll(() => latestExposure(serviceWorker, 'b3')).toEqual({ fraction: 0, visible_px: 0 })
  await page.evaluate(() => window.scrollTo({ top: 450, behavior: 'instant' }))
  await expect.poll(() => latestExposure(serviceWorker, 'b2')).toEqual({ fraction: 0.5, visible_px: 150 })
  await expect.poll(() => latestExposure(serviceWorker, 'b3')).toEqual({ fraction: 0.25, visible_px: 450 })
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }))
  await expect.poll(() => latestExposure(serviceWorker, 'b3')).toEqual({ fraction: 0.33, visible_px: 600 })
})

test('a fixed header is excluded from the visible area', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const header = '<div style="position:fixed;top:0;left:0;right:0;height:100px;background:#fff">search bar</div><div style="height:100px"></div>'
  const page = await openSearch(context, SYNTHETIC(header), 'synthetic', { width: 800, height: 600 })

  await expect.poll(async () => (await searchEvents(serviceWorker, 'header')).at(-1)?.header_px).toBe(100)
  await expect.poll(() => latestExposure(serviceWorker, 'b1')).toEqual({ fraction: 1, visible_px: 300 })
  // After scrolling 200 px the first block spans -100 to 200 on screen; only 100 to 200 is below the header.
  await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' }))
  await expect.poll(() => latestExposure(serviceWorker, 'b1')).toEqual({ fraction: 0.33, visible_px: 100 })
})

test('a same-tab search starts a new page view that does not reuse the old results', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'first query')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query&rllag=1,2,3'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length).toBe(2)
  await page.evaluate(() => { document.getElementById('rso').innerHTML = '<div><a href="/goto?n"><h3>New</h3></a><cite>https://new.example</cite></div>' })
  await expect.poll(async () => (await currentBlocks(serviceWorker)).map((block) => block.title)).toEqual(['New'])

  // The old results were still in the page when the new view began; none may be found again.
  const secondView = (await searchEvents(serviceWorker, 'page')).find((event) => event.start_reason === 'query_change').page_view_id
  const foundInSecond = (await searchEvents(serviceWorker, 'block')).filter((event) => event.page_view_id === secondView && event.change === 'found')
  expect(foundInSecond.map((event) => event.title)).toEqual(['New'])

  // The old view's end and the new view's start can share a millisecond, so compare per page view, not by order.
  const pages = await searchEvents(serviceWorker, 'page')
  const byView = Object.values(Object.groupBy(pages, (event) => event.page_view_id))
    .map((events) => events.map((event) => [event.phase, event.start_reason ?? null, event.query]).sort())
  expect(byView.sort()).toEqual([
    [['end', null, 'first query'], ['start', 'load', 'first query']],
    [['start', 'query_change', 'second query']],
  ])
  expect(pages.find((event) => event.start_reason === 'query_change').search_url).toBe('https://www.google.com/search?q=second+query')
})

test('late, removed and moved blocks are recorded', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await page.evaluate(() => {
    const late = document.createElement('div')
    late.innerHTML = '<h2>People also ask</h2><p>late</p>'
    document.getElementById('rso').prepend(late)
  })
  await expect.poll(async () => (await currentBlocks(serviceWorker)).map((block) => [block.block_id, block.type, block.position]).slice(0, 2))
    .toEqual([['b5', 'people_also_ask', 1], ['b1', 'organic', 2]])
  await page.evaluate(() => document.querySelector('#rso h3').closest('#rso > *').remove())
  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).some((event) => event.change === 'removed' && event.block_id === 'b1')).toBe(true)
})

test('clicks record the block and whether they landed on a link', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('h3', { hasText: 'Alpha' }).click()
  await page.locator('.more').first().click()
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).map((event) => [event.block_id, event.on_link, event.link]))
    .toEqual([['b1', true, '/goto?Alpha'], ['b1', false, '/goto?Alpha']])
})

test('turning the module off in configuration stops its records', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    configuration.page_events_search.enabled = false
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  // Control: the module's browser half logs when it starts, so the page was processed while it was off.
  await expect.poll(() => pageLog.some((text) => text.startsWith('[rex-page-events-search] Requires')), { timeout: 15000 }).toBe(true)
  await home.waitForTimeout(3500)
  const names = (await recordedEvents(serviceWorker)).map((event) => event.name)
  expect(names.some((name) => name.startsWith('page-events-search'))).toBe(false)
})

// Built from the structure Google uses for a standard and a rich organic result: the site line
// sits in the div just before the div that holds the cite. A rich result's cite holds statistics.
const resultLink = (title, siteName, cite) => `<a href="/goto?${encodeURIComponent(title)}"><h3>${title}</h3><br><div><div><span aria-hidden="true"></span><div><div><span>${siteName}</span></div><div><cite role="text">${cite}</cite></div></div></div></div></a>`
const STANDARD_AND_RICH = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">
  <div data-rpos="1">${resultLink('Standard result', 'Splunk Community', 'https://community.splunk.com<span role="text"> › Splunk-Search</span>')}</div>
  <div data-rpos="2">${resultLink('Rich result', 'TikTok · DropLabs', '142.8K+ views · 1 month ago')}</div>
  </div></div></div></body>`

test('an organic result records its address only when it shows one, and always its shown site name', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, STANDARD_AND_RICH, 'site names')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(2)
  const [standard, rich] = await currentBlocks(serviceWorker)
  expect(standard).toMatchObject({ type: 'organic', citation: 'https://community.splunk.com › Splunk-Search', site_name: 'Splunk Community' })
  expect(rich).toMatchObject({ type: 'organic', citation: null, site_name: 'TikTok · DropLabs' })
})

test('a page view records whether its window had focus when it started', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic', { width: 800, height: 600 })
  const hasFocus = await page.evaluate(() => document.hasFocus())

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')?.window_focused).toBe(hasFocus)
})

test('a record gives the milliseconds since its page view started as elapsed_ms', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).length).toBeGreaterThan(0)
  const start = (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')
  const block = (await searchEvents(serviceWorker, 'block'))[0]
  expect(start.t).toBe(undefined)
  expect(start.elapsed_ms).toBeGreaterThanOrEqual(0)
  expect(block.elapsed_ms).toBeGreaterThanOrEqual(start.elapsed_ms)
})

test('a page view on a saved Google results page records the language Google declares', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')?.page_language).toBe('en')
})

test('a page view records the language the results page declares', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, SYNTHETIC().replace('<!doctype html>', '<!doctype html><html lang="es">'), 'gimnasios')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')?.page_language).toBe('es')
})

test('a page view records no language when the results page declares none', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')?.page_language).toBe(null)
})

// A local pack holding a sponsored listing, and an ad shaped like an organic result.
const SPONSORED_LOCAL_PACK = `<!doctype html><body><div id="rcnt">
  <div><h2>Businesses</h2><div data-text-ad="1"><a href="/aclk?sponsored-gym">Sponsored gym</a></div><a href="/search?q=gyms&amp;udm=local">More businesses</a></div>
  <div id="center_col"><div id="tads"><div><div data-text-ad="1"><a href="/aclk?ad"><h3>Gym ad</h3></a><cite>https://ad.example</cite></div></div></div>
  <div id="rso">${organic('Alpha')}</div></div></div></body>`

test('a local pack holding a sponsored listing is typed local_pack, with its ads flagged', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, SPONSORED_LOCAL_PACK, 'gyms near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(3)
  const blocks = await currentBlocks(serviceWorker)
  expect(blocks.map((block) => [block.type, block.column, block.contains_ads])).toEqual([
    ['local_pack', 'top', true],
    ['ad', 'main', true],
    ['organic', 'main', false],
  ])
})

// A result whose only ad marker is an absolute ad-click link.
const ABSOLUTE_AD_CLICK = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">
  <div data-rpos="1"><a href="https://www.google.com/aclk?sa=l&amp;ai=example"><h3>Gym offer</h3></a><cite>https://offer.example</cite></div>
  ${organic('Alpha')}</div></div></div></body>`

test('a block with an absolute ad-click link is flagged as holding ads', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, ABSOLUTE_AD_CLICK, 'gyms near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(2)
  const blocks = await currentBlocks(serviceWorker)
  expect(blocks.map((block) => [block.type, block.contains_ads])).toEqual([
    ['organic', true],
    ['organic', false],
  ])
})

test('the test bundle holds one copy of rex-core', async () => {
  const bundle = await readFile(new URL('../extension/js/browser/bundle.js', import.meta.url), 'utf8')

  expect(bundle.split('REXClientModule (overrride in subclasses)').length - 1).toBe(1)
})

test('with labeling off, a page view is recorded with no blocks, and the missing labels are logged when it ends', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    configuration.page_manipulation.enabled = false
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(3000)
  expect(await searchEvents(serviceWorker, 'block')).toEqual([])

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 5000 }).toBe(2)
  await page.waitForTimeout(500)
  expect(pageLog.filter((text) => text.startsWith('[rex-page-events-search] no block labels'))).toHaveLength(1)
})

test('a block added after load is found once it is labeled', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')
  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBeGreaterThan(0)
  await page.waitForTimeout(1000)

  await page.evaluate(() => {
    document.querySelector('#rso').insertAdjacentHTML('beforeend', '<div data-rpos="9"><a href="/late"><h3>Late</h3></a><cite>https://late.example</cite></div>')
  })

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).some((event) => event.change === 'found' && event.title === 'Late' && event.type === 'organic'), { timeout: 2000 }).toBe(true)
})

test('a page_manipulation section that cannot be read still lets page views be recorded', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    configuration.page_manipulation.page_elements = {}
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })

  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)
})

test('a block is recorded as found right after its label is added', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')
  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBeGreaterThan(0)
  await page.waitForTimeout(1000)

  await page.evaluate(() => {
    document.querySelector('#rso').insertAdjacentHTML('beforeend', '<div id="late" data-rpos="9"><a href="/late"><h3>Late</h3></a><cite>https://late.example</cite></div>')
  })

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).some((event) => event.title === 'Late'), { timeout: 5000 }).toBe(true)
  const labeledAt = await page.evaluate(() => Math.min(...Array.from(document.getElementById('late').attributes)
    .filter((attribute) => attribute.name.startsWith('data-rex-classes-added-'))
    .map((attribute) => Number(attribute.value))))
  const found = (await searchEvents(serviceWorker, 'block')).find((event) => event.title === 'Late')

  expect(Number.isFinite(labeledAt)).toBe(true)
  expect(found.when - labeledAt).toBeLessThan(150)
})

test('with labeling on, the missing labels are not logged when the page view ends', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 15000 }).toBeGreaterThan(0)
  await new Promise((resolve) => setTimeout(resolve, 2000))

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 5000 }).toBe(2)
  await page.waitForTimeout(500)
  expect(pageLog.filter((text) => text.startsWith('[rex-page-events-search] no block labels'))).toEqual([])
})

test('a page view whose block label appears after it starts logs no missing labels when it ends', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    configuration.page_manipulation.enabled = false
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(1000)

  await page.evaluate(() => document.querySelector('[data-rpos]').classList.add('rex-serp-block-main'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).some((event) => event.change === 'found' && event.title === 'Alpha'), { timeout: 2000 }).toBe(true)

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 5000 }).toBe(2)
  await page.waitForTimeout(500)
  expect(pageLog.filter((text) => text.startsWith('[rex-page-events-search] no block labels'))).toEqual([])
})

test('with labeling off, the missing labels are logged once per page view', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    configuration.page_manipulation.enabled = false
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openSearch(context, SYNTHETIC(), 'first query')
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 15000 }).toBe(1)

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 5000 }).toBe(2)
  await page.waitForTimeout(1000)

  await page.evaluate(() => history.pushState({}, '', '/search?q=third+query'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 5000 }).toBe(3)
  await page.waitForTimeout(500)
  expect(pageLog.filter((text) => text.startsWith('[rex-page-events-search] no block labels'))).toHaveLength(2)
})

test('with no page_manipulation section, page views are still recorded and the missing labels are logged', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    delete configuration.page_manipulation
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 1000))

  await page.evaluate(() => history.pushState({}, '', '/search?q=second+query'))
  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).filter((event) => event.phase === 'start').length, { timeout: 5000 }).toBe(2)
  await page.waitForTimeout(500)
  expect(pageLog.filter((text) => text.startsWith('[rex-page-events-search] no block labels'))).toHaveLength(1)
})

test('block records give each block\'s distance from the top of the page and its size', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  const blocks = (await currentBlocks(serviceWorker)).slice(0, 3)
  expect(blocks.map((block) => [block.top_px, block.height_px])).toEqual([[0, 300], [300, 300], [600, 1800]])
  expect(blocks.every((block) => block.width_px > 0)).toBe(true)
})

test('distance from the top counts content above the results', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, SYNTHETIC('<div style="height:100px"></div>'), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  expect((await currentBlocks(serviceWorker))[0].top_px).toBe(100)
})

test('a block found while the page is scrolled is measured from the top of the page', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await page.evaluate(() => {
    window.scrollTo({ top: 400, behavior: 'instant' })
    const late = document.createElement('div')
    late.innerHTML = '<h2>People also ask</h2><p>late</p>'
    document.getElementById('rso').append(late)
  })
  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).find((event) => event.type === 'people_also_ask' && event.change === 'found')?.top_px)
    .toBe(4400)
})

test('a hidden block has no distance and no size', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const hidden = '<div style="display:none"><h2>People also ask</h2><p>hidden</p></div>'
  await openSearch(context, SYNTHETIC().replace('<div id="rso">', `<div id="rso">${hidden}`), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(5)
  expect((await currentBlocks(serviceWorker))[0]).toMatchObject({ top_px: null, height_px: 0, width_px: 0 })
})

async function insertAboveResults(page, heightPx) {
  await page.evaluate((height) => {
    const spacer = document.createElement('div')
    spacer.style.height = `${height}px`
    document.getElementById('rcnt').before(spacer)
  }, heightPx)
}

test('content inserted above the results records each block once as resized', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await insertAboveResults(page, 200)
  const resizedFirst = async () => (await searchEvents(serviceWorker, 'block')).filter((event) => event.block_id === 'b1' && event.change === 'resized')

  await expect.poll(async () => (await resizedFirst()).map((event) => event.top_px)).toContain(200)
  await page.waitForTimeout(1000)
  expect(await resizedFirst()).toHaveLength(1)
})

test('a shift smaller than geometry_step_px records nothing', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await insertAboveResults(page, 5)
  await page.waitForTimeout(1000)
  expect((await searchEvents(serviceWorker, 'block')).some((event) => event.change === 'resized')).toBe(false)
})

// Organic results need a cite; a rich result's cite holds statistics, not an address.
const NO_ADDRESS = '142.8K+ views · 1 month ago'
const resultWith = (href, cite) => `<div data-rpos="1"><a href="${href}"><h3>Result</h3></a><cite>${cite}</cite></div>`
const pageWith = (result) => `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">${result}</div></div></div></body>`

async function firstBlock(context, serviceWorker, html) {
  await openSearch(context, html, 'domain')
  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBeGreaterThan(0)

  return (await currentBlocks(serviceWorker))[0]
}

test('an organic result records the domain of its displayed address', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)

  expect(await firstBlock(context, serviceWorker, SYNTHETIC())).toMatchObject({ type: 'organic', domain: 'alpha.example' })
})

test('an organic result with a direct link records the link\'s domain without www', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const html = pageWith(resultWith('https://www.yelp.com/biz/x', 'https://other.example'))

  expect(await firstBlock(context, serviceWorker, html)).toMatchObject({ type: 'organic', domain: 'yelp.com' })
})

test('a /url link gives the domain of its target', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const html = pageWith(resultWith('/url?q=https://www.tripadvisor.com/Restaurant_Review-x&amp;sa=U', NO_ADDRESS))

  expect(await firstBlock(context, serviceWorker, html)).toMatchObject({ type: 'organic', domain: 'tripadvisor.com' })
})

test('a result with an opaque link and no displayed address has no domain', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const html = pageWith(resultWith('/goto?x', NO_ADDRESS))

  expect(await firstBlock(context, serviceWorker, html)).toMatchObject({ type: 'organic', domain: null })
})

test('blocks that are neither organic nor ad have no domain', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { timeout: 10000 }).toBe(13)
  const others = (await currentBlocks(serviceWorker)).filter((block) => block.type !== 'organic' && block.type !== 'ad')
  expect(others.length).toBeGreaterThan(0)
  expect(others.every((block) => block.domain === null)).toBe(true)
})

const SNIPPET = '<div data-sncf="1"><div><span>Oct 9, 2024 — </span><em>Plumbing</em> services in town.</div></div>'
const EXTRAS = '<div data-sncf="2"><span>Missing:</span> <s>open</s></div>'
const resultWithSnippet = (extra) => `<div data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite>${extra}</div>`

test('an organic result records its snippet', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)

  expect(await firstBlock(context, serviceWorker, pageWith(resultWithSnippet(SNIPPET))))
    .toMatchObject({ type: 'organic', snippet: 'Oct 9, 2024 — Plumbing services in town.' })
})

test('extras after the snippet are not part of it', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)

  expect(await firstBlock(context, serviceWorker, pageWith(resultWithSnippet(`${SNIPPET}${EXTRAS}`))))
    .toMatchObject({ type: 'organic', snippet: 'Oct 9, 2024 — Plumbing services in town.' })
})

test('an organic result without a snippet records null', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)

  expect(await firstBlock(context, serviceWorker, SYNTHETIC())).toMatchObject({ type: 'organic', snippet: null })
})

test('a block hidden by a style change is recorded as resized with no box', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, SYNTHETIC(), 'synthetic')

  await expect.poll(async () => (await currentBlocks(serviceWorker)).length).toBe(4)
  await page.evaluate(() => { document.querySelectorAll('#rso > div')[1].style.display = 'none' })

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).find((event) => event.block_id === 'b2' && event.change === 'resized'))
    .toMatchObject({ top_px: null, height_px: 0, width_px: 0 })
})
