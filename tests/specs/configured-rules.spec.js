import { readFile } from 'node:fs/promises'

import { test, expect, openTestHome, openSearch, readFixture, searchEvents, clearRecordedEvents, configureSearch, watchWarnings } from './fixtures.js'

const FIXTURES = [
  ['gyms-near-me', 'gyms near me'], ['pizza-delivery', 'pizza delivery'], ['best-hotels-in-chicago', 'best hotels in chicago'],
  ['buy-running-shoes', 'buy running shoes'], ['how-do-vaccines-work', 'how do vaccines work'], ['how-to-tie-a-tie', 'how to tie a tie'],
  ['weather-tomorrow', 'weather tomorrow'], ['youtube', 'youtube'], ['election-news', 'election news'],
  ['best-hotels-in-chicago-sponsored', 'best hotels in chicago'], ['best-pizzas-in-london', 'best pizzas in london'],
]

const organic = (title) => `<div data-rpos="1"><a href="/goto?${title}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite></div>`
const headed = (heading) => `<div><h2>${heading}</h2><div>Why is the sky blue?</div></div>`
const RESULTS = (...blocks) => `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">${blocks.join('')}</div></div></div></body>`

async function sampleGoogleEntry() {
  const sample = JSON.parse(await readFile(new URL('../../config.sample.json', import.meta.url), 'utf8'))

  return sample.page_events_search.sites.google
}

// The default block types with people_also_ask also matching a changed heading.
async function blockTypesWithChangedHeading() {
  const { block_types: blockTypes } = await sampleGoogleEntry()

  return blockTypes.map((type) => (type.name === 'people_also_ask' ? { ...type, first_heading: ':trimmedTextEquals("(People also ask|Related questions)")' } : type))
}

async function foundTypes(serviceWorker) {
  return (await searchEvents(serviceWorker, 'block')).filter((event) => event.change === 'found').map((event) => event.type)
}

// Opens the page with the given page_events_search sites, and returns the types of its first `count` blocks.
async function typesWithSites(context, extensionId, serviceWorker, sites, html, count) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites })
  const page = await openSearch(context, html, 'configured rules')

  await expect.poll(async () => (await foundTypes(serviceWorker)).length, { timeout: 15000 }).toBe(count)

  return { page, types: await foundTypes(serviceWorker) }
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

test('a configured block type list types a changed heading', async ({ context, extensionId, serviceWorker }) => {
  const google = { block_types: await blockTypesWithChangedHeading() }
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { google }, RESULTS(headed('Related questions'), organic('Alpha')), 2)

  expect(types).toEqual(['people_also_ask', 'organic'])
})

test('without the override the changed heading is not typed people_also_ask (control)', async ({ context, extensionId, serviceWorker }) => {
  const { types } = await typesWithSites(context, extensionId, serviceWorker, {}, RESULTS(headed('Related questions'), organic('Alpha')), 2)

  expect(types).toEqual(['unknown', 'organic'])
})

test('a configured block type list replaces the default whole', async ({ context, extensionId, serviceWorker }) => {
  const google = { block_types: [{ name: 'organic', has_all: ['a h3', 'cite'] }] }
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { google }, RESULTS(headed('People also ask'), organic('Alpha')), 2)

  expect(types).toEqual(['unknown', 'organic'])
})

for (const [engine, unusable] of [['native', { name: 'videos', has: 'h2:trimmedTextEquals("Videos")' }], ['jQuery', { name: 'videos', first_heading: 'div[' }]]) {
  test(`a block type list with a selector unusable in the ${engine} engine is ignored, the default kept, and a warning logged`, async ({ context, extensionId, serviceWorker }) => {
    const warnings = watchWarnings(context)
    const { block_types: blockTypes } = await sampleGoogleEntry()
    const google = { block_types: [unusable, ...blockTypes] }
    const { types } = await typesWithSites(context, extensionId, serviceWorker, { google }, RESULTS(headed('People also ask'), organic('Alpha')), 2)

    expect(types).toEqual(['people_also_ask', 'organic'])
    expect(warnings.filter((text) => text.includes('block_types'))).toHaveLength(1)
  })
}

test('a rule that throws when evaluated keeps the default rules for that page and warns once', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const { block_types: blockTypes } = await sampleGoogleEntry()
  // Passes the check on a probe element whose text has an "e", and throws on a heading without one.
  const throwsOnPage = { name: 'photos', first_heading: ':containsInsensitiveAny(\'["e", 1]\')' }
  const google = { block_types: [throwsOnPage, ...blockTypes] }
  const { page, types } = await typesWithSites(context, extensionId, serviceWorker, { google }, RESULTS(headed('Photos'), organic('Alpha')), 2)

  expect(types).toEqual(['unknown', 'organic'])

  await page.waitForTimeout(1000)
  await page.evaluate(() => document.getElementById('rso').insertAdjacentHTML('beforeend', '<div data-rpos="2"><a href="/goto?Beta"><h3>Beta</h3></a><cite>https://beta.example</cite></div>'))
  await expect.poll(() => foundTypes(serviceWorker), { timeout: 5000 }).toEqual(['unknown', 'organic', 'organic'])

  expect(warnings.filter((text) => text.includes('default rules'))).toHaveLength(1)
  expect(warnings.filter((text) => text.includes('block_types'))).toEqual([])
})

test('block records say the configured rules typed them while the configured rules work', async ({ context, extensionId, serviceWorker }) => {
  const google = { block_types: [{ name: 'organic', has_all: ['a h3', 'cite'] }] }
  await typesWithSites(context, extensionId, serviceWorker, { google }, RESULTS(organic('Alpha')), 1)

  expect((await searchEvents(serviceWorker, 'block')).map((event) => event.block_rules)).toEqual(['configured'])
})

test('block records say the default rules typed them when nothing is configured', async ({ context, extensionId, serviceWorker }) => {
  await typesWithSites(context, extensionId, serviceWorker, {}, RESULTS(organic('Alpha')), 1)

  expect((await searchEvents(serviceWorker, 'block')).map((event) => event.block_rules)).toEqual(['default'])
})

test('after a configured rule fails on a page, later block records say the default rules typed them', async ({ context, extensionId, serviceWorker }) => {
  const { block_types: blockTypes } = await sampleGoogleEntry()
  // Passes the check on a probe element whose text has an "e", and throws on a heading without one.
  const throwsOnPage = { name: 'photos', first_heading: ':containsInsensitiveAny(\'["e", 1]\')' }
  const { page } = await typesWithSites(context, extensionId, serviceWorker, { google: { block_types: [throwsOnPage, ...blockTypes] } }, RESULTS(organic('Beta')), 1)

  await page.evaluate(() => document.getElementById('rso').insertAdjacentHTML('beforeend', '<div><h2>Photos</h2><div>A picture</div></div>'))
  // The configured rule types Beta as photos; after the switch the default rules type it as organic, a new block.
  await expect.poll(async () => (await searchEvents(serviceWorker, 'block')).length, { timeout: 5000 }).toBe(4)
  const records = (await searchEvents(serviceWorker, 'block')).map((event) => [event.block_id, event.change, event.type, event.block_rules])
  expect(records).toEqual(expect.arrayContaining([
    ['b1', 'found', 'photos', 'configured'],
    ['b1', 'removed', 'photos', 'configured'],
    ['b2', 'found', 'organic', 'default'],
    ['b3', 'found', 'unknown', 'default'],
  ]))
})

test('rule overrides under sites.default are ignored and logged', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const defaultEntry = { block_types: [{ name: 'organic', has_all: ['a h3', 'cite'] }] }
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { default: defaultEntry }, RESULTS(headed('People also ask'), organic('Alpha')), 2)

  expect(types).toEqual(['people_also_ask', 'organic'])
  expect(warnings.filter((text) => text.includes('sites.default.block_types'))).toHaveLength(1)
})

test('the sample configuration\'s block types reproduce the expected blocks on every fixture', async ({ context, extensionId, serviceWorker }) => {
  test.setTimeout(120000)
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google: await sampleGoogleEntry() } })

  for (const [slug, query] of FIXTURES) {
    await clearRecordedEvents(serviceWorker)
    const expected = JSON.parse(await readFixture(`${slug}.expected.json`))
    const page = await openSearch(context, await readFixture(`${slug}.html`), query)

    await expect.poll(async () => (await currentBlocks(serviceWorker)).length, { message: slug, timeout: 10000 }).toBe(expected.length)
    const blocks = await currentBlocks(serviceWorker)
    expect(blocks.map((block) => [block.type, block.column, block.contains_ads]), slug).toEqual(expected)
    await page.close()
  }
})

test('the sample configuration\'s block types equal the module\'s default block types', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, RESULTS(organic('Alpha')), 'default rules')
  await expect.poll(async () => (await foundTypes(serviceWorker)).length, { timeout: 15000 }).toBe(1)

  // Read in the extension's content script world, where the test entry file keeps the module's browser part.
  const defaultTypes = await serviceWorker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.google.com/*' })
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => self.rexPageEventsSearchPlugin.sites[0].blockRules().types,
    })

    return injection.result
  })

  expect(defaultTypes.length).toBeGreaterThan(0)
  expect((await sampleGoogleEntry()).block_types).toEqual(defaultTypes)
})

const SITE_NAME_AFTER_CITE = RESULTS('<div data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite><span>Alpha Site</span></div>')
const CHANGED_AD_MARKER = RESULTS('<div data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite><span data-sponsored="1">Sponsored</span></div>')

async function foundBlocks(serviceWorker) {
  return (await searchEvents(serviceWorker, 'block')).filter((event) => event.change === 'found')
}

// Opens the page with the given site entry for Google, and returns its one found block.
async function blockWithGoogleEntry(context, extensionId, serviceWorker, google, html) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google } })
  await openSearch(context, html, 'configured fields')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).length, { timeout: 15000 }).toBe(1)

  return (await foundBlocks(serviceWorker))[0]
}

test('a field selector override reads a changed site name', async ({ context, extensionId, serviceWorker }) => {
  const google = { fields: { site_name: { selector: 'cite + span' } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, SITE_NAME_AFTER_CITE)

  expect([block.type, block.site_name, block.title]).toEqual(['organic', 'Alpha Site', 'Alpha'])
})

test('without the override the site name is null (control)', async ({ context, extensionId, serviceWorker }) => {
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, {}, SITE_NAME_AFTER_CITE)

  expect([block.type, block.site_name, block.title]).toEqual(['organic', null, 'Alpha'])
})

test('a new field name in configuration is ignored, logged, and adds no key', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const google = { fields: { rating: { selector: 'span' } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, SITE_NAME_AFTER_CITE)

  expect(block).not.toHaveProperty('rating')
  expect(block.title).toBe('Alpha')
  expect(warnings.filter((text) => text.includes('fields.rating'))).toHaveLength(1)
})

test('an unusable field selector keeps the default and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const google = { fields: { title: { selector: 'h3[' } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, SITE_NAME_AFTER_CITE)

  expect(block.title).toBe('Alpha')
  expect(warnings.filter((text) => text.includes('fields.title'))).toHaveLength(1)
})

test('a flag selector override marks contains_ads on a changed ad marker', async ({ context, extensionId, serviceWorker }) => {
  const google = { flags: { contains_ads: { selector: '[data-sponsored]' } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, CHANGED_AD_MARKER)

  expect([block.type, block.contains_ads]).toEqual(['organic', true])
})

test('without the flag override contains_ads is false (control)', async ({ context, extensionId, serviceWorker }) => {
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, {}, CHANGED_AD_MARKER)

  expect([block.type, block.contains_ads]).toEqual(['organic', false])
})

test('a field with enabled false is recorded as null', async ({ context, extensionId, serviceWorker }) => {
  const google = { fields: { title: { enabled: false } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, SITE_NAME_AFTER_CITE)

  expect(block).toHaveProperty('title', null)
  expect(block.link).toBe('/goto?Alpha')
})

test('the snippet can be turned off in configuration', async ({ context, extensionId, serviceWorker }) => {
  const google = { fields: { snippet: { enabled: false } } }
  const html = RESULTS('<div data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite><div data-sncf="1">A snippet.</div></div>')
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, html)

  expect(block).toHaveProperty('snippet', null)
  expect(block.title).toBe('Alpha')
})

const UNLABELED_RESULT = RESULTS('<div id="alpha" data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite></div>')

// Opens an unlabeled page with labeling off, then adds `className` to its result once the page view has started.
async function foundAfterAddingClass(context, extensionId, serviceWorker, google, className) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google } }, { labeling: false })
  const page = await openSearch(context, UNLABELED_RESULT, 'configured labels')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(1000)
  await page.evaluate((name) => document.getElementById('alpha').classList.add(name), className)

  return page
}

test('renamed block labels in configuration find blocks', async ({ context, extensionId, serviceWorker }) => {
  const google = { block_labels: { main: { class_name: 'search-block-main' } } }
  await foundAfterAddingClass(context, extensionId, serviceWorker, google, 'search-block-main')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).map((block) => [block.title, block.column]), { timeout: 2000 }).toEqual([['Alpha', 'main']])
})

test('without the override no block is found (control)', async ({ context, extensionId, serviceWorker }) => {
  const page = await foundAfterAddingClass(context, extensionId, serviceWorker, {}, 'search-block-main')

  await page.waitForTimeout(2000)
  expect(await foundBlocks(serviceWorker)).toEqual([])
})

function listing(number) {
  return `<div id="listing-${number}" data-record-click-time="1"><div role="heading"><span>Gym ${number}</span></div><a href="/goto?url=gym${number}"><span>Website</span></a><a href="/maps/dir//Gym+${number}"><span>Directions</span></a></div>`
}

const PACK_WITH_PANEL = `<!doctype html><body style="margin:0"><div id="rcnt">
  <div id="pack"><h2>Places</h2><a href="/search?q=gyms&amp;udm=local">More places</a><div>${listing(1)}${listing(2)}</div></div>
  <div id="center_col"></div></div>
  <div role="dialog" id="panel" class="search-panel"><a id="panel-website" href="/goto?url=gym">Website</a></div></body>`

async function panelClick(context, extensionId, serviceWorker, google) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google } })
  const page = await openSearch(context, PACK_WITH_PANEL, 'configured panel')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).length, { timeout: 15000 }).toBe(1)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('#listing-2 [role="heading"]').click()
  await page.locator('#panel-website').click()
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).length).toBe(2)

  return (await searchEvents(serviceWorker, 'click')).at(-1)
}

const PACK_ONLY = `<!doctype html><body><div id="rcnt">
  <div id="pack"><h2>Places</h2><a href="/search?q=gyms&amp;udm=local">More places</a><div>${listing(1)}${listing(2)}</div></div>
  <div id="center_col"></div></div></body>`

test('a configured listing rule for a new type adds listings', async ({ context, extensionId, serviceWorker }) => {
  const google = { listing_rules: { organic: { item: 'h3', name: 'h3', sponsored: '[data-none]' } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, RESULTS(organic('Alpha')))

  expect([block.type, block.listings]).toEqual(['organic', [{ position: 1, name: 'Alpha', sponsored: false }]])
})

test('a null listing rule removes the default', async ({ context, extensionId, serviceWorker }) => {
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, { listing_rules: { local_pack: null } }, PACK_ONLY)

  expect(block.type).toBe('local_pack')
  expect(block).not.toHaveProperty('listings')
})

test('without a listing override the pack has its listings (control)', async ({ context, extensionId, serviceWorker }) => {
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, {}, PACK_ONLY)

  expect(block.listings.map((listing) => listing.name)).toEqual(['Gym 1', 'Gym 2'])
})

test('an unusable listing rule keeps the default and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, { listing_rules: { local_pack: { item: '[' } } }, PACK_ONLY)

  expect(block.listings.map((listing) => listing.name)).toEqual(['Gym 1', 'Gym 2'])
  expect(warnings.filter((text) => text.startsWith('[rex-page-events-search] listing_rules.local_pack is ignored'))).toHaveLength(1)
})

const PLACE_PANEL_ONLY = '<!doctype html><body><div role="heading" data-attrid="title">Alpha Place</div><div id="rcnt"><div id="center_col"></div><div id="rhs"><a href="/maps/reviews/alpha">Reviews</a><a href="/goto?url=alpha">Website</a></div></div></body>'

test('a listing rule with an unusable page_name keeps the default and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const rule = { item: ':scope', name: '[data-attrid="title"]', page_name: '[[', sponsored: '[data-is-ad]' }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, { listing_rules: { knowledge_panel: rule } }, PLACE_PANEL_ONLY)

  expect([block.type, block.listings]).toEqual(['knowledge_panel', [{ position: 1, name: 'Alpha Place', sponsored: false }]])
  expect(warnings.filter((text) => text.startsWith('[rex-page-events-search] listing_rules.knowledge_panel is ignored'))).toHaveLength(1)
})

test('the sample configuration\'s listing rules equal the module\'s default listing rules', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, RESULTS(organic('Alpha')), 'default rules')
  await expect.poll(async () => (await foundTypes(serviceWorker)).length, { timeout: 15000 }).toBe(1)

  const defaultRules = await serviceWorker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.google.com/*' })
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => self.rexPageEventsSearchPlugin.sites[0].blockRules().listing_rules,
    })

    return injection.result
  })

  expect(Object.keys(defaultRules)).toHaveLength(6)
  expect((await sampleGoogleEntry()).listing_rules).toEqual(defaultRules)
})

test('a panel override counts panel clicks for the last block clicked', async ({ context, extensionId, serviceWorker }) => {
  const click = await panelClick(context, extensionId, serviceWorker, { panel: { class_name: 'search-panel' } })

  expect([click.type, click.item_position]).toEqual(['local_pack', 2])
})

test('without the panel override a click in that dialog is type none (control)', async ({ context, extensionId, serviceWorker }) => {
  const click = await panelClick(context, extensionId, serviceWorker, {})

  expect(click.type).toBe('none')
})

test('a label override with an empty class name is ignored, the default kept, and a warning logged', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const google = { block_labels: { main: { class_name: '' } } }
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, google, SITE_NAME_AFTER_CITE)

  expect([block.title, block.column]).toEqual(['Alpha', 'main'])
  expect(warnings.filter((text) => text.includes('block_labels.main'))).toHaveLength(1)
})

// Serves the given HTML at any Google address, with every other request blocked.
async function openGoogleAddress(context, html, address) {
  await context.unrouteAll()
  await context.route('**/*', (route) => {
    const url = route.request().url()

    if (url.startsWith('chrome-extension://')) {
      return route.continue()
    }

    if (url.startsWith('https://www.google.com/')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    }

    return route.abort()
  })

  const page = await context.newPage()

  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto(address)

  return page
}

async function startRecordAt(context, extensionId, serviceWorker, google, address) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google } })
  await openGoogleAddress(context, UNLABELED_RESULT, address)

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)

  return (await searchEvents(serviceWorker, 'page')).find((event) => event.phase === 'start')
}

test('a path and query parameter override records a moved results page', async ({ context, extensionId, serviceWorker }) => {
  const start = await startRecordAt(context, extensionId, serviceWorker, { path: '/find', query_parameter: 'query' }, 'https://www.google.com/find?query=x&other=y')

  expect([start.query, start.search_url]).toEqual(['x', 'https://www.google.com/find?query=x'])
})

test('without the override that page records nothing (control)', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { debug: true })

  const pageLog = []
  context.on('console', (message) => pageLog.push(message.text()))
  const page = await openGoogleAddress(context, UNLABELED_RESULT, 'https://www.google.com/find?query=x')

  // Control: the module read its configuration on this page, so it ran there.
  await expect.poll(() => pageLog.some((text) => text.startsWith('[rex-page-events-search] Configuration:')), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(2000)

  expect(await searchEvents(serviceWorker, 'page')).toEqual([])
})

test('a narrower kept parameter list drops start from search_url', async ({ context, extensionId, serviceWorker }) => {
  const start = await startRecordAt(context, extensionId, serviceWorker, { recorded_url_parameters: ['q', 'udm', 'tbm'] }, 'https://www.google.com/search?q=x&start=10')

  expect(start.search_url).toBe('https://www.google.com/search?q=x')
})

test('a kept parameter that is not in the default list is ignored and logged', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const start = await startRecordAt(context, extensionId, serviceWorker, { recorded_url_parameters: ['q', 'gl'] }, 'https://www.google.com/search?q=x&gl=us&udm=2')

  expect(start.search_url).toBe('https://www.google.com/search?q=x')
  expect(warnings.filter((text) => text.includes('recorded_url_parameters') && text.includes('gl'))).toHaveLength(1)
})

const TRANSLATED_PACK = `<!doctype html><body style="margin:0"><div id="rcnt">
  <div id="pack"><h2>Lugares</h2><a href="/search?q=gyms&amp;udm=local">Más lugares</a>
    <div id="listing-1" data-record-click-time="1"><div role="heading"><span>Gym 1</span></div><a id="website-1" href="/goto?url=gym1"><span>Sitio web</span></a><a href="/maps/dir//Gym+1"><span>Cómo llegar</span></a></div></div>
  <div id="center_col"></div></div></body>`

async function translatedWebsiteClick(context, extensionId, serviceWorker, google) {
  const home = await openTestHome(context, extensionId)
  await configureSearch(home, { sites: { google } })
  const page = await openSearch(context, TRANSLATED_PACK, 'configured link texts')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).length, { timeout: 15000 }).toBe(1)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('#website-1').click()
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).length).toBe(1)

  return (await searchEvents(serviceWorker, 'click'))[0]
}

test('a link text override records website for a translated button', async ({ context, extensionId, serviceWorker }) => {
  const click = await translatedWebsiteClick(context, extensionId, serviceWorker, { link_texts: { website: ['Website', 'Sitio web'] } })

  expect([click.type, click.link_role, click.item_position]).toEqual(['local_pack', 'website', 1])
})

test('without the override the translated button records other (control)', async ({ context, extensionId, serviceWorker }) => {
  const click = await translatedWebsiteClick(context, extensionId, serviceWorker, {})

  expect([click.type, click.link_role]).toEqual(['local_pack', 'other'])
})

const unit = (title) => `<div data-unit="1"><a href="/goto?${title}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite></div>`
const UNIT_GROUP = RESULTS(`<div>${unit('Alpha')}${unit('Beta')}</div>`)
const singleAd = '<div data-text-ad="1"><a href="https://www.alpha-plumbing.example/"><div role="heading"><span>Alpha Plumbing</span></div><span><span><div><span>Alpha Co</span></div></span><span><span role="text">https://www.alpha-plumbing.example</span></span></span></a></div>'
const AD_GROUP = RESULTS(`<div><h2>Sponsored results</h2>${singleAd}${singleAd.replaceAll('Alpha', 'Beta').replaceAll('alpha', 'beta')}</div>`)
const ONE_AD = RESULTS(`<div>${singleAd}</div>`)

test('a configured result_selector splits on it', async ({ context, extensionId, serviceWorker }) => {
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { google: { result_selector: '[data-unit]' } }, UNIT_GROUP, 2)

  expect(types).toEqual(['organic', 'organic'])
})

test('without the result_selector override that block is one block (control)', async ({ context, extensionId, serviceWorker }) => {
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, {}, UNIT_GROUP)

  expect(block.type).toBe('organic')
})

test('an unusable result_selector keeps the default and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { google: { result_selector: '[' } }, AD_GROUP, 2)

  expect(types).toEqual(['ad', 'ad'])
  expect(warnings.filter((text) => text.startsWith('[rex-page-events-search] result_selector is ignored'))).toHaveLength(1)
})

test('a configured ad_selector makes one ad a block beside other linked content', async ({ context, extensionId, serviceWorker }) => {
  const page = RESULTS('<div><div data-promo="1"><a href="https://promo.example/">Promo</a></div><div><a href="/search?q=barbers&udm=local">More businesses</a></div></div>')
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { google: { ad_selector: '[data-promo]' } }, page, 2)

  expect(types).toEqual(['unknown', 'local_pack'])
})

test('an unusable ad_selector keeps the default and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const { types } = await typesWithSites(context, extensionId, serviceWorker, { google: { ad_selector: '[' } }, AD_GROUP, 2)

  expect(types).toEqual(['ad', 'ad'])
  expect(warnings.filter((text) => text.startsWith('[rex-page-events-search] ad_selector is ignored'))).toHaveLength(1)
})

test('a configured fields_for_types of organic only records ad fields as null', async ({ context, extensionId, serviceWorker }) => {
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, { fields_for_types: ['organic'] }, ONE_AD)

  expect([block.type, block.title]).toEqual(['ad', null])
})

test('a button_text_types that is not a list of names is ignored and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)

  await blockWithGoogleEntry(context, extensionId, serviceWorker, { button_text_types: 'ai_overview' }, RESULTS(organic('Alpha')))

  expect(warnings.filter((text) => text.startsWith('[rex-page-events-search] button_text_types is ignored'))).toHaveLength(1)
})

test('a fields_for_types that is not a list of names keeps the default and logs a warning', async ({ context, extensionId, serviceWorker }) => {
  const warnings = watchWarnings(context)
  const block = await blockWithGoogleEntry(context, extensionId, serviceWorker, { fields_for_types: 'ad' }, ONE_AD)

  expect([block.type, block.title]).toEqual(['ad', 'Alpha Plumbing'])
  expect(warnings.filter((text) => text.startsWith('[rex-page-events-search] fields_for_types is ignored'))).toHaveLength(1)
})
