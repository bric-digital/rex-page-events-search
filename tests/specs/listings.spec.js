import { test, expect, openTestHome, openSearch, readFixture, searchEvents, clearRecordedEvents } from './fixtures.js'

async function foundBlocks(serviceWorker) {
  return (await searchEvents(serviceWorker, 'block'))
    .filter((event) => event.change === 'found')
    .sort((a, b) => a.position - b.position)
}

async function openListingPage(context, extensionId, serviceWorker, name) {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture(`listings/${name}.html`), name.replaceAll('-', ' '))

  await expect.poll(async () => (await foundBlocks(serviceWorker)).length, { timeout: 15000 }).toBeGreaterThan(0)
  await page.waitForTimeout(3000)

  return page
}

async function expectedListings(name) {
  return JSON.parse(await readFixture(`listings/${name}.listings.json`))
}

async function recordedListings(serviceWorker, type) {
  return (await foundBlocks(serviceWorker))
    .filter((block) => block.type === type)
    .map((block) => ({ type, listings: block.listings.map((listing) => [listing.name, listing.sponsored]) }))
}

async function expectPageListings(context, extensionId, serviceWorker, name) {
  await openListingPage(context, extensionId, serviceWorker, name)
  const expected = await expectedListings(name)

  for (const type of new Set(expected.map((block) => block.type))) {
    expect(await recordedListings(serviceWorker, type)).toEqual(expected.filter((block) => block.type === type))
  }
}

const PACK_ROW = (name) => `<div data-record-click-time="1"><a href="/maps/place/${name}"><div role="heading">${name}</div></a><div>4.5 stars</div></div>`
const PACK_PAGE = (rows) => `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso"><div><h2>Places</h2><div id="pack">${rows}</div><a href="/search?q=pizza&udm=local">More places</a></div></div></div></div></body>`

test('a local pack records its listings in page order with names and sponsorship', async ({ context, extensionId, serviceWorker }) => {
  await expectPageListings(context, extensionId, serviceWorker, 'plumbers-naperville')
})

test('a local pack of parks records its listings', async ({ context, extensionId, serviceWorker }) => {
  await expectPageListings(context, extensionId, serviceWorker, 'parks-near-me')
})

test('local packs on the other saved pages record their listings', async ({ context, extensionId, serviceWorker }) => {
  for (const name of ['pizza-near-me', 'coffee-near-me', 'starbucks-near-me', 'personal-injury-attorney-chicago', 'personal-injury-attorney-chicago-2']) {
    await clearRecordedEvents(serviceWorker)
    await expectPageListings(context, extensionId, serviceWorker, name)
  }
})

test('blocks of other types record no listings field', async ({ context, extensionId, serviceWorker }) => {
  await openListingPage(context, extensionId, serviceWorker, 'pizza-near-me')
  const organic = (await foundBlocks(serviceWorker)).filter((block) => block.type === 'organic')

  expect(organic.length).toBeGreaterThan(0)
  expect(organic.every((block) => 'listings' in block === false)).toBe(true)
})

test('a change in a pack\'s listings records a moved block with the new list', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, PACK_PAGE(`${PACK_ROW('Alpha')}${PACK_ROW('Beta')}`), 'pizza')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).find((block) => block.type === 'local_pack')?.listings.length, { timeout: 15000 }).toBe(2)
  await page.evaluate((html) => document.querySelector('#pack').insertAdjacentHTML('beforeend', html), PACK_ROW('Gamma'))

  await expect.poll(async () => (await searchEvents(serviceWorker, 'block'))
    .filter((block) => block.type === 'local_pack' && block.change === 'moved')
    .map((block) => block.listings.map((listing) => listing.name)), { timeout: 15000 }).toContainEqual(['Alpha', 'Beta', 'Gamma'])
  const packs = (await searchEvents(serviceWorker, 'block')).filter((block) => block.type === 'local_pack')

  expect(new Set(packs.map((block) => block.block_id)).size).toBe(1)
})

test('a hotel pack records each hotel\'s name', async ({ context, extensionId, serviceWorker }) => {
  await expectPageListings(context, extensionId, serviceWorker, 'hotels-in-new-york')
})

test('a hotel row with no text is not a listing', async ({ context, extensionId, serviceWorker }) => {
  const hotel = (index, name) => `<a data-lat="40.7" data-lng="-73.9" data-index="${index}" href="/travel/search?q=${name}"><div><div>${name}</div><span>$120</span></div></a>`
  const pin = (index) => `<a data-lat="40.7" data-lng="-73.9" data-index="${index}" href="/travel/search?q=pin"></a>`
  const html = `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso"><div><h2>Hotels</h2>${pin(0)}${pin(1)}${hotel(0, 'Alpha Inn')}${hotel(1, 'Beta Hotel')}<a href="/travel/search?q=hotels">See more</a></div></div></div></div></body>`

  await openTestHome(context, extensionId)
  await openSearch(context, html, 'hotels')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).find((block) => block.type === 'hotel_pack')?.listings, { timeout: 15000 })
    .toEqual([{ position: 1, name: 'Alpha Inn', sponsored: false }, { position: 2, name: 'Beta Hotel', sponsored: false }])
})

test('a single-place panel records one listing', async ({ context, extensionId, serviceWorker }) => {
  await expectPageListings(context, extensionId, serviceWorker, 'seaworld-san-diego')
  await clearRecordedEvents(serviceWorker)
  await expectPageListings(context, extensionId, serviceWorker, 'joes-pizza-nyc-times-square')
})

test('a right-column panel that is not a place records an empty list', async ({ context, extensionId, serviceWorker }) => {
  const html = '<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso"><div data-rpos="1"><a href="/goto?a"><h3>Alpha</h3></a><cite>https://alpha.example</cite></div></div></div><div id="rhs"><div data-attrid="title">Ada Lovelace</div><a href="/search?q=ada">More about Ada Lovelace</a></div></div></body>'

  await openTestHome(context, extensionId)
  await openSearch(context, html, 'ada lovelace')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).find((block) => block.type === 'knowledge_panel')?.listings, { timeout: 15000 }).toEqual([])
})

test('the right-column panel of a saved page about a company records an empty list', async ({ context, extensionId, serviceWorker }) => {
  await openTestHome(context, extensionId)
  await openSearch(context, await readFixture('youtube.html'), 'youtube')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).find((block) => block.type === 'knowledge_panel')?.listings, { timeout: 15000 }).toEqual([])
})

async function clicksAfter(page, serviceWorker, count) {
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).length, { timeout: 10000 }).toBe(count)

  return searchEvents(serviceWorker, 'click')
}

async function blockOfType(serviceWorker, type) {
  return (await foundBlocks(serviceWorker)).find((block) => block.type === type)
}

test('a click on a listing records its position and name', async ({ context, extensionId, serviceWorker }) => {
  const page = await openListingPage(context, extensionId, serviceWorker, 'coffee-near-me')
  const pack = await blockOfType(serviceWorker, 'local_pack')

  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('[data-record-click-time]').nth(1).locator('[role="heading"]').first().dispatchEvent('click')
  const [click] = await clicksAfter(page, serviceWorker, 1)

  expect([click.type, click.item_position, click.item_name]).toEqual(['local_pack', 2, pack.listings[1].name])
})

test('a click in a pack outside every listing records neither position nor name', async ({ context, extensionId, serviceWorker }) => {
  const page = await openListingPage(context, extensionId, serviceWorker, 'pizza-near-me')

  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.getByText('More places', { exact: true }).first().click()
  const [click] = await clicksAfter(page, serviceWorker, 1)

  expect(click.type).toBe('local_pack')
  expect(click).not.toHaveProperty('item_position')
  expect(click).not.toHaveProperty('item_name')
})

test('a panel click carries the listing that opened it', async ({ context, extensionId, serviceWorker }) => {
  const panel = '<div role="dialog" class="rex-serp-local-panel"><div id="local-place-viewer"><a id="panel-website" href="/goto?url=gamma">Website</a></div></div>'

  await openTestHome(context, extensionId)
  const page = await openSearch(context, PACK_PAGE(`${PACK_ROW('Alpha')}${PACK_ROW('Beta')}${PACK_ROW('Gamma')}`).replace('</body>', `${panel}</body>`), 'pizza')

  await expect.poll(async () => (await blockOfType(serviceWorker, 'local_pack'))?.listings.length, { timeout: 15000 }).toBe(3)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.getByText('Gamma', { exact: true }).click()
  await page.locator('#panel-website').click()
  const clicks = await clicksAfter(page, serviceWorker, 2)

  expect(clicks.map((click) => [click.item_position, click.item_name])).toEqual([[3, 'Gamma'], [3, 'Gamma']])
})

test('the listing rule gives each Directions link the position of its listing', async ({ context, extensionId, serviceWorker }) => {
  for (const name of ['plumbers-naperville', 'starbucks-near-me']) {
    await clearRecordedEvents(serviceWorker)
    const page = await openListingPage(context, extensionId, serviceWorker, name)
    const directions = page.locator('[data-record-click-time]').filter({ has: page.getByText('Directions', { exact: true }) })
    const count = await directions.count()

    await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))

    for (let index = 0; index < count; index += 1) {
      await directions.nth(index).getByText('Directions', { exact: true }).click()
    }

    const clicks = await clicksAfter(page, serviceWorker, count)

    expect(count).toBeGreaterThan(0)
    expect(clicks.map((click) => [click.link_role, click.item_position])).toEqual(Array.from({ length: count }, (unused, index) => ['directions', index + 1]))
    await page.close()
  }
})

test('a local pack whose listings are content-id blocks records them', async ({ context, extensionId, serviceWorker }) => {
  for (const name of ['pizza-near-me-content-id', 'plumbers-near-me-content-id', 'starbucks-near-me-content-id']) {
    await clearRecordedEvents(serviceWorker)
    const page = await openListingPage(context, extensionId, serviceWorker, name)
    const pack = await blockOfType(serviceWorker, 'local_pack')

    expect(pack.listings.length).toBe(3)
    expect(pack.listings.every((listing) => listing.name !== null && listing.sponsored === false)).toBe(true)
    await page.close()
  }
})

test('a click in a content-id listing records its position and name', async ({ context, extensionId, serviceWorker }) => {
  const page = await openListingPage(context, extensionId, serviceWorker, 'pizza-near-me-content-id')
  const pack = await blockOfType(serviceWorker, 'local_pack')

  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('div[data-content-id]').nth(1).locator('[role="heading"]').first().dispatchEvent('click')
  const [click] = await clicksAfter(page, serviceWorker, 1)

  expect([click.type, click.item_position, click.item_name]).toEqual(['local_pack', 2, pack.listings[1].name])
})

const CONTENT_ID_ROW = (name) => `<div><div data-content-id="row-${name}"><a href="/searchviewer/10"></a><div role="heading">${name}</div><div>4.5 stars</div></div></div>`
const OPENED_PLACE = (name) => `<article><div><div data-content-id="opened-0"><a href="/searchviewer/10"></a><span role="heading">${name}</span><div>4.5 stars</div></div></div></article>`

for (const [layout, row] of [['click-time', PACK_ROW], ['content-id', CONTENT_ID_ROW]]) {
  test(`opening a listing in a ${layout} pack does not list its business twice`, async ({ context, extensionId, serviceWorker }) => {
    await openTestHome(context, extensionId)
    const page = await openSearch(context, PACK_PAGE(`${row('Alpha')}${row('Beta')}`), 'pizza')

    await expect.poll(async () => (await blockOfType(serviceWorker, 'local_pack'))?.listings.length, { timeout: 15000 }).toBe(2)
    await page.evaluate((html) => document.querySelector('#pack').insertAdjacentHTML('afterend', html), OPENED_PLACE('Alpha'))
    await page.waitForTimeout(1000)
    await page.evaluate((html) => document.querySelector('#pack').insertAdjacentHTML('beforeend', html), row('Gamma'))

    const recordedNames = async () => (await searchEvents(serviceWorker, 'block'))
      .filter((block) => block.type === 'local_pack')
      .map((block) => block.listings.map((listing) => listing.name))

    await expect.poll(async () => (await recordedNames()).at(-1)?.includes('Gamma'), { timeout: 15000 }).toBe(true)
    expect((await recordedNames()).filter((names) => new Set(names).size < names.length)).toEqual([])
    expect((await recordedNames()).at(-1)).toEqual(['Alpha', 'Beta', 'Gamma'])
  })
}

test('a listing name leaves out the ad menu inside its heading', async ({ context, extensionId, serviceWorker }) => {
  const sponsoredRow = '<div data-record-click-time="1" data-is-ad="1"><a href="/maps/place/Beta"><div role="heading">Beta<div role="dialog"><span role="heading">Menu Title</span></div></div></a><div>4.5 stars</div></div>'

  await openTestHome(context, extensionId)
  const page = await openSearch(context, PACK_PAGE(`${PACK_ROW('Alpha')}${sponsoredRow}`), 'pizza')

  await expect.poll(async () => (await blockOfType(serviceWorker, 'local_pack'))?.listings.map((listing) => [listing.name, listing.sponsored]), { timeout: 15000 }).toEqual([['Alpha', false], ['Beta', true]])
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('[data-is-ad] [role="heading"]').first().dispatchEvent('click')
  const [click] = await clicksAfter(page, serviceWorker, 1)

  expect(click.item_name).toBe('Beta')
})

test('a place panel in the right column names the place from the page title', async ({ context, extensionId, serviceWorker }) => {
  for (const name of ['place-panel-restaurant', 'place-panel-landmark']) {
    await clearRecordedEvents(serviceWorker)
    const page = await openListingPage(context, extensionId, serviceWorker, name)
    const title = (await page.locator('[role="heading"][data-attrid="title"]').first().textContent()).replace(/\s+/g, ' ').trim()
    const panel = await blockOfType(serviceWorker, 'knowledge_panel')

    expect(panel.listings).toEqual([{ position: 1, name: title, sponsored: false }])
    await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
    await page.locator('#rhs').getByText('Website', { exact: true }).first().dispatchEvent('click')
    const [click] = await clicksAfter(page, serviceWorker, 1)

    expect([click.type, click.item_position, click.item_name]).toEqual(['knowledge_panel', 1, title])
    await page.close()
  }
})

test('a listing with a name of its own does not take the page title', async ({ context, extensionId, serviceWorker }) => {
  const html = '<!doctype html><body><div role="heading" data-attrid="title">Beta</div><div id="rcnt"><div id="center_col"><div id="rso"><div data-rpos="1"><a href="/goto?a"><h3>Gamma</h3></a><cite>https://gamma.example</cite></div></div></div><div id="rhs"><div data-attrid="title">Alpha</div><a href="/maps/place/Alpha">Directions</a></div></div></body>'

  await openTestHome(context, extensionId)
  await openSearch(context, html, 'alpha')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).find((block) => block.type === 'knowledge_panel')?.listings, { timeout: 15000 }).toEqual([{ position: 1, name: 'Alpha', sponsored: false }])
})

test('an AI Overview records its place cards as listings', async ({ context, extensionId, serviceWorker }) => {
  const page = await openListingPage(context, extensionId, serviceWorker, 'ai-overview-places')
  const overview = await blockOfType(serviceWorker, 'ai_overview')

  expect(overview.listings.length).toBeGreaterThan(1)
  expect(overview.listings.every((listing) => listing.name !== null)).toBe(true)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.locator('a[href*="/maps/dir/"]').nth(1).dispatchEvent('click')
  const [click] = await clicksAfter(page, serviceWorker, 1)

  expect([click.type, click.item_position, click.item_name]).toEqual(['ai_overview', 2, overview.listings[1].name])
})
