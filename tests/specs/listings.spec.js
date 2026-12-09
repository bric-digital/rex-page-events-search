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
