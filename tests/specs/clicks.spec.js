import { test, expect, openTestHome, openSearch, recordedEvents, readFixture } from './fixtures.js'

const PAGE = `<!doctype html><style>h2, h3 { margin: 0 }</style><body style="margin:0"><div id="rcnt"><div id="center_col"><div id="rso">
  <div style="height:300px" data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite><span class="more">Show more</span></div>
  <div style="height:300px" data-rpos="2"><a href="/goto?Beta"><h3>Beta</h3></a><cite>https://beta.example › page</cite><div role="link" id="beta-role">Beta role link</div><p id="beta-blank" style="height:60px">blank</p></div>
  <div style="height:300px"><div data-text-ad="1"><a href="/aclk?Gamma"><h3>Gamma ad</h3></a></div></div>
  <div style="height:2000px">filler block</div>
</div></div></div><p id="outside" style="margin:0;height:40px">outside every block</p><a id="outside-link" href="/elsewhere">outside link</a></body>`

async function searchClicks(serviceWorker) {
  return (await recordedEvents(serviceWorker))
    .filter((event) => event.name === 'page-events-search-click')
    .map((event) => event.payload)
}

async function settledSearchClicks(serviceWorker, expectedCount) {
  await expect.poll(async () => (await searchClicks(serviceWorker)).length).toBe(expectedCount)

  return searchClicks(serviceWorker)
}

async function pageEventClicks(serviceWorker) {
  return (await recordedEvents(serviceWorker))
    .filter((event) => event.name === 'rex-page-event' && event.payload.event_type === 'click')
    .map((event) => event.payload)
}

async function setSiteSettings(home, settings) {
  await home.evaluate(async (value) => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration

    configuration.page_events_search.sites = { default: value }
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  }, settings)
}

async function openClickPage(context, extensionId, serviceWorker, settings = null, html = PAGE) {
  const home = await openTestHome(context, extensionId)

  if (settings !== null) {
    await setSiteSettings(home, settings)
  }

  const page = await openSearch(context, html, 'synthetic')

  await expect.poll(async () => (await recordedEvents(serviceWorker)).some((event) => event.name === 'page-events-search-block')).toBe(true)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))

  return page
}

test('a click outside every block records type none with click_id, page_view_id and query, and no block fields', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('#outside').click()
  await expect.poll(async () => (await searchClicks(serviceWorker)).length).toBe(1)
  const [click] = await searchClicks(serviceWorker)

  expect(click.type).toBe('none')
  expect(click.click_id).toEqual(expect.any(String))
  expect(click.page_view_id).toEqual(expect.any(String))
  expect(click.query).toBe('synthetic')
  expect(click.on_link).toBe(false)
  expect(click).not.toHaveProperty('block_id')
  expect(click).not.toHaveProperty('position')
  expect(click).not.toHaveProperty('link')
})

test('a click inside a block keeps its block fields and gains click_id', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('h3', { hasText: 'Alpha' }).click()
  await expect.poll(async () => (await searchClicks(serviceWorker)).length).toBe(1)
  const [click] = await searchClicks(serviceWorker)

  expect([click.block_id, click.type, click.position, click.link, click.on_link]).toEqual(['b1', 'organic', 1, '/goto?Alpha', true])
  expect(click.click_id).toEqual(expect.any(String))
})

test('a right click and a middle click are recorded once each', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('#outside').click({ button: 'right' })
  await page.locator('#outside').click({ button: 'middle' })
  await expect.poll(async () => (await searchClicks(serviceWorker)).length).toBe(2)
  await page.waitForTimeout(1500)
  const clicks = await searchClicks(serviceWorker)

  expect(clicks.length).toBe(2)
  expect(new Set(clicks.map((click) => click.click_id)).size).toBe(2)
})

test('the search click and the rex-page-events click share one click_id', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('h3', { hasText: 'Alpha' }).click()
  await expect.poll(async () => (await pageEventClicks(serviceWorker)).length).toBe(1)
  const [searchClick] = await settledSearchClicks(serviceWorker, 1)
  const [pageEventClick] = await pageEventClicks(serviceWorker)

  expect(searchClick.click_id).toEqual(expect.any(String))
  expect(searchClick.click_id).toBe(pageEventClick.click_id)
})

for (const [name, button, eventName] of [['right', 'right', 'contextmenu'], ['middle', 'middle', 'auxclick']]) {
  test(`a ${name} click (${eventName}) carries the same click_id in both modules' records`, async ({ context, extensionId, serviceWorker }) => {
    const page = await openClickPage(context, extensionId, serviceWorker)

    await page.locator('h3', { hasText: 'Alpha' }).click({ button })
    await expect.poll(async () => (await pageEventClicks(serviceWorker)).length).toBe(1)
    const [searchClick] = await settledSearchClicks(serviceWorker, 1)
    const [pageEventClick] = await pageEventClicks(serviceWorker)

    expect(searchClick.click_id).toEqual(expect.any(String))
    expect(searchClick.click_id).toBe(pageEventClick.click_id)
    expect(pageEventClick.click_type).toBe(button)
  })
}

async function claimedFlags(serviceWorker, expectedCount) {
  await expect.poll(async () => (await pageEventClicks(serviceWorker)).length).toBe(expectedCount)

  return (await pageEventClicks(serviceWorker)).map((event) => event.claimed)
}

test('a link click in a block is claimed, with no destination', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('h3', { hasText: 'Alpha' }).click()
  const [claimed] = await claimedFlags(serviceWorker, 1)
  const [click] = await pageEventClicks(serviceWorker)

  expect(claimed).toBe(true)
  expect(click).not.toHaveProperty('destination_url')
})

test('a role=link element in a block is claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('#beta-role').click()

  expect(await claimedFlags(serviceWorker, 1)).toEqual([true])
})

const LINK_AROUND_BLOCK_PAGE = `<!doctype html><body style="margin:0"><div id="rcnt"><div id="center_col"><a href="/around"><div id="rso">
  <div style="height:300px" data-rpos="1" id="wrapped"><h3>Wrapped result</h3><cite>https://wrapped.example › page</cite></div>
  <div style="height:2000px">filler block</div>
</div></a></div></div></body>`

test('a link that encloses a block is not claimed, and the click has no link_role', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker, null, LINK_AROUND_BLOCK_PAGE)

  await page.locator('#wrapped').click()
  await claimedFlags(serviceWorker, 1)
  const [click] = await settledSearchClicks(serviceWorker, 1)

  expect(click.type).toBe('organic')
  expect(click).not.toHaveProperty('link_role')
  expect((await pageEventClicks(serviceWorker))[0]).not.toHaveProperty('claimed')
})

test('a link outside every block is not claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('#outside-link').click()
  await claimedFlags(serviceWorker, 1)

  expect((await pageEventClicks(serviceWorker))[0]).not.toHaveProperty('claimed')
})

test('blank space in a block is not claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.locator('#beta-blank').click()
  await claimedFlags(serviceWorker, 1)

  expect((await pageEventClicks(serviceWorker))[0]).not.toHaveProperty('claimed')
  expect((await settledSearchClicks(serviceWorker, 1))[0].block_id).toEqual(expect.any(String))
})

test('unclaimed_block_types leaves ad links unclaimed while organic links stay claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker, { unclaimed_block_types: ['ad'] })

  await page.locator('h3', { hasText: 'Gamma ad' }).click()
  await page.locator('h3', { hasText: 'Alpha' }).click()
  await claimedFlags(serviceWorker, 2)
  const clicks = await settledSearchClicks(serviceWorker, 2)
  const byType = Object.fromEntries(clicks.map((click) => [click.type, click.click_id]))
  const pageEventByClickId = Object.fromEntries((await pageEventClicks(serviceWorker)).map((event) => [event.click_id, event]))

  expect(Object.keys(byType).sort()).toEqual(['ad', 'organic'])
  expect(pageEventByClickId[byType.ad]).not.toHaveProperty('claimed')
  expect(pageEventByClickId[byType.organic].claimed).toBe(true)
})

test('an unclaimed_block_types value that is not a string array uses the default', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker, { unclaimed_block_types: 'ad' })

  await page.locator('h3', { hasText: 'Gamma ad' }).click()

  expect(await claimedFlags(serviceWorker, 1)).toEqual([true])
  expect((await settledSearchClicks(serviceWorker, 1))[0].type).toBe('ad')
})

test('a page script that stops the click in the bubble phase does not stop the claim', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker)

  await page.evaluate(() => document.querySelector('a[href="/goto?Alpha"]').addEventListener('click', (event) => event.stopPropagation()))
  await page.locator('h3', { hasText: 'Alpha' }).click()

  expect(await claimedFlags(serviceWorker, 1)).toEqual([true])
})

function listing(number) {
  return `<div id="listing-${number}" data-record-click-time="1"><div role="heading"><span>Gym ${number}</span></div><a id="website-${number}" href="/goto?url=gym${number}"><div><span>Website</span></div></a><a id="directions-${number}" href="/maps/dir//Gym+${number}"><div><span>Directions</span></div></a></div>`
}

const PARTS_PAGE = `<!doctype html><body style="margin:0"><div id="rcnt">
  <div id="pack"><h2>Places</h2><a href="/search?q=gyms&amp;udm=local">More places</a><div>${listing(1)}${listing(2)}${listing(3)}</div>
    <a id="call-1" href="tel:+13125550100">Call</a></div>
  <div id="center_col"><div id="rso"><div id="result"><a id="main-link" href="/goto?Alpha"><h3>Alpha</h3><span id="main-icon" style="display:inline-block;width:20px;height:20px">icon</span></a><cite>https://alpha.example › page</cite>
    <div><a id="sitelink-1" href="/goto?Alpha/one">Sitelink one</a> <a id="sitelink-2" href="/goto?Alpha/two">Sitelink two</a></div></div></div></div></div></body>`

async function openPartsPage(context, extensionId, serviceWorker) {
  const page = await openClickPage(context, extensionId, serviceWorker, null, PARTS_PAGE)

  await expect.poll(async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block').length).toBe(2)

  return page
}

async function lastClick(serviceWorker, expectedCount) {
  await expect.poll(async () => (await searchClicks(serviceWorker)).length).toBe(expectedCount)

  return (await searchClicks(serviceWorker))[expectedCount - 1]
}

test('a Website click in listing 2 records website and item_position 2', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#website-2').click()
  const click = await lastClick(serviceWorker, 1)

  expect([click.type, click.link_role, click.item_position]).toEqual(['local_pack', 'website', 2])
})

test('a Directions click in listing 3 records directions and item_position 3', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#directions-3').click()
  const click = await lastClick(serviceWorker, 1)

  expect([click.link_role, click.item_position]).toEqual(['directions', 3])
})

test('a tel link records call', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#call-1').click()
  const click = await lastClick(serviceWorker, 1)

  expect(click.link_role).toBe('call')
})

const ROLES_PAGE = `<!doctype html><body style="margin:0"><div id="rcnt">
  <div id="pack"><h2>Places</h2><a id="more-places" href="/search?q=gyms&amp;udm=local">More places</a><div>${listing(1)}${listing(2)}</div></div>
  <div id="center_col"><div id="rso">
    <div id="paa"><div role="heading">People also ask</div><div><span>An answer</span> <a id="followup" href="https://www.google.com/search?q=tell+me+more&amp;sa=X">Tell me more</a> <a id="answer-site" href="/goto?url=answer">A source</a></div></div>
  </div>
  <div id="bottomads"><div><div data-text-ad="1"><div role="link"><div role="heading"><div><a id="ad-title" href="/goto?url=adtitle"><span>Sponsored gym title</span></a></div></div></div>
    <a id="ad-schedule" href="/goto?url=schedule"><div><div>Schedule</div></div></a>
    <div id="ad-call-us"><div><span><span><svg width="10" height="10"></svg></span></span><span id="ad-call-us-text">Call us</span></div></div><div data-tel="+1 555-0100"></div>
    <button id="ad-call-button"><span></span><span>Call</span></button>
    <div id="ad-blurb"><span>Classes daily</span></div></div></div></div></div></div></body>`

async function openRolesPage(context, extensionId, serviceWorker) {
  const page = await openClickPage(context, extensionId, serviceWorker, null, ROLES_PAGE)

  await expect.poll(async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block').length).toBe(3)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))

  return page
}

async function roleOf(page, serviceWorker, selector, expectedCount) {
  await page.locator(selector).click()

  return (await lastClick(serviceWorker, expectedCount)).link_role
}

test('a link to the results page records search, whatever the block', async ({ context, extensionId, serviceWorker }) => {
  const page = await openRolesPage(context, extensionId, serviceWorker)

  expect(await roleOf(page, serviceWorker, '#followup', 1)).toBe('search')
  expect(await roleOf(page, serviceWorker, '#more-places', 2)).toBe('search')
  expect(await roleOf(page, serviceWorker, '#answer-site', 3)).toBe('other')
  expect(await claimedByClickId(serviceWorker, (await lastClick(serviceWorker, 3)).click_id)).toBe(true)
  expect(await claimedByClickId(serviceWorker, (await searchClicks(serviceWorker))[0].click_id)).toBe(true)
})

test('an ad title link inside a heading records main and stays claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openRolesPage(context, extensionId, serviceWorker)

  expect(await roleOf(page, serviceWorker, '#ad-title span', 1)).toBe('main')
  expect(await claimedByClickId(serviceWorker, (await lastClick(serviceWorker, 1)).click_id)).toBe(true)
})

test('a Schedule link records schedule and stays claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openRolesPage(context, extensionId, serviceWorker)

  expect(await roleOf(page, serviceWorker, '#ad-schedule', 1)).toBe('schedule')
  expect(await claimedByClickId(serviceWorker, (await lastClick(serviceWorker, 1)).click_id)).toBe(true)
})

test('a Call us control and a Call button record call, on_link false and unclaimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openRolesPage(context, extensionId, serviceWorker)

  expect(await roleOf(page, serviceWorker, '#ad-call-us-text', 1)).toBe('call')
  expect(await roleOf(page, serviceWorker, '#ad-call-us svg', 2)).toBe('call')
  expect(await roleOf(page, serviceWorker, '#ad-call-button', 3)).toBe('call')

  const clicks = await searchClicks(serviceWorker)

  expect(clicks.map((click) => [click.type, click.on_link])).toEqual([['ad', false], ['ad', false], ['ad', false]])
  for (const click of clicks) {
    expect(await claimedByClickId(serviceWorker, click.click_id)).toBeUndefined()
  }
})

test('other text in the ad that is not a link has no link_role (control)', async ({ context, extensionId, serviceWorker }) => {
  const page = await openRolesPage(context, extensionId, serviceWorker)

  await page.locator('#ad-blurb span').click()
  const click = await lastClick(serviceWorker, 1)

  expect(click.type).toBe('ad')
  expect(click).not.toHaveProperty('link_role')
})

test('a click on the title or on an image inside the main link records main, with no item_position', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#result h3').click()
  await page.locator('#main-icon').click()
  await lastClick(serviceWorker, 2)
  const clicks = await searchClicks(serviceWorker)

  expect(clicks.map((click) => [click.type, click.link_role])).toEqual([['organic', 'main'], ['organic', 'main']])
  clicks.forEach((click) => expect(click).not.toHaveProperty('item_position'))
})

test('a sitelink in an organic result records sitelink', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#sitelink-2').click()
  const click = await lastClick(serviceWorker, 1)

  expect(click.link_role).toBe('sitelink')
  expect(click).not.toHaveProperty('item_position')
})

test('a click that is not on a link has no link_role, and one in a listing still has its item_position', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#listing-2 [role="heading"]').click()
  const click = await lastClick(serviceWorker, 1)

  expect(click.on_link).toBe(false)
  expect(click).not.toHaveProperty('link_role')
  expect(click.item_position).toBe(2)
})

test('a click on the local pack outside every listing has no item_position', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPartsPage(context, extensionId, serviceWorker)

  await page.locator('#pack h2').click()
  const click = await lastClick(serviceWorker, 1)

  expect(click.type).toBe('local_pack')
  expect(click).not.toHaveProperty('item_position')
})

test('the four Website links in the saved local pack record positions 1 to 4', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  const page = await openSearch(context, await readFixture('gyms-near-me.html'), 'gyms near me')

  await expect.poll(async () => (await recordedEvents(serviceWorker)).some((event) => event.name === 'page-events-search-block')).toBe(true)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await home.close()

  const websites = page.locator('a', { hasText: /^\s*Website\s*$/ })

  for (let index = 0; index < 4; index += 1) {
    await websites.nth(index).click()
    await lastClick(serviceWorker, index + 1)
  }

  const clicks = await searchClicks(serviceWorker)

  expect(clicks.map((click) => [click.type, click.link_role, click.item_position])).toEqual([
    ['local_pack', 'website', 1], ['local_pack', 'website', 2], ['local_pack', 'website', 3], ['local_pack', 'website', 4],
  ])
})

const PANEL = `<div role="dialog" id="panel" class="rex-serp-local-panel"><div id="local-place-viewer"><a id="panel-website" href="/goto?url=gym">Website</a><div role="link" id="panel-directions">Directions</div><span id="panel-title">Gym</span></div></div>
  <div role="dialog" id="other-dialog"><a id="other-link" href="/elsewhere">Share</a></div>`

const PANEL_PAGE = PARTS_PAGE.replace('</body>', `${PANEL}</body>`)

async function openPanelPage(context, extensionId, serviceWorker) {
  const page = await openClickPage(context, extensionId, serviceWorker, null, PANEL_PAGE)

  await expect.poll(async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block').length).toBe(2)

  return page
}

async function claimedByClickId(serviceWorker, clickId) {
  await expect.poll(async () => (await pageEventClicks(serviceWorker)).some((event) => event.click_id === clickId)).toBe(true)

  return (await pageEventClicks(serviceWorker)).find((event) => event.click_id === clickId).claimed
}

test('a panel Website click after listing 2 is a claimed local pack click with item_position 2', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPanelPage(context, extensionId, serviceWorker)

  await page.locator('#listing-2 [role="heading"]').click()
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 2)
  const [listingClick] = await searchClicks(serviceWorker)

  expect([click.type, click.block_id, click.item_position, click.link_role]).toEqual(['local_pack', listingClick.block_id, 2, 'website'])
  expect(listingClick.block_id).toEqual(expect.any(String))
  expect(await claimedByClickId(serviceWorker, click.click_id)).toBe(true)
})

test('a panel Directions role=link click uses the latest listing clicked', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPanelPage(context, extensionId, serviceWorker)

  await page.locator('#listing-1 [role="heading"]').click()
  await page.locator('#listing-3 [role="heading"]').click()
  await page.locator('#panel-directions').click()
  const click = await lastClick(serviceWorker, 3)

  expect([click.type, click.item_position, click.link_role]).toEqual(['local_pack', 3, 'directions'])
  expect(await claimedByClickId(serviceWorker, click.click_id)).toBe(true)
})

test('a panel click with no listing clicked before has no item_position', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPanelPage(context, extensionId, serviceWorker)

  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 1)

  expect(click.type).toBe('local_pack')
  expect(click).not.toHaveProperty('item_position')
})

const PEOPLE_ALSO_ASK = '<div id="paa"><div role="heading">People also ask</div><div id="paa-answer"><span id="paa-gym">Gym in an answer</span></div></div>'

const PAA_PANEL_PAGE = PANEL_PAGE.replace('<div id="rso">', `<div id="rso">${PEOPLE_ALSO_ASK}`)

async function openPaaPanelPage(context, extensionId, serviceWorker) {
  const page = await openClickPage(context, extensionId, serviceWorker, null, PAA_PANEL_PAGE)

  await expect.poll(async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block').length).toBe(3)

  return page
}

test('a panel Website click after a People also ask click counts for that block', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPaaPanelPage(context, extensionId, serviceWorker)

  await page.locator('#paa-gym').click()
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 2)
  const [paaClick] = await searchClicks(serviceWorker)

  expect(paaClick.type).toBe('people_also_ask')
  expect([click.type, click.block_id, click.link_role]).toEqual(['people_also_ask', paaClick.block_id, 'website'])
  expect(click).not.toHaveProperty('item_position')
  expect(await claimedByClickId(serviceWorker, click.click_id)).toBe(true)
})

test('a panel click counts for the latest block clicked, not an earlier local pack listing', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPaaPanelPage(context, extensionId, serviceWorker)

  await page.locator('#listing-2 [role="heading"]').click()
  await page.locator('#paa-gym').click()
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 3)

  expect(click.type).toBe('people_also_ask')
  expect(click).not.toHaveProperty('item_position')
})

test('a panel click after a People also ask click, then a listing, counts for the listing', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPaaPanelPage(context, extensionId, serviceWorker)

  await page.locator('#paa-gym').click()
  await page.locator('#listing-2 [role="heading"]').click()
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 3)

  expect([click.type, click.item_position]).toEqual(['local_pack', 2])
})

test('a click on blank space in the pack after listing 2 keeps listing 2 for the panel', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPanelPage(context, extensionId, serviceWorker)

  await page.locator('#listing-2 [role="heading"]').click()
  await page.locator('#pack h2').click()
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 3)

  expect([click.type, click.item_position]).toEqual(['local_pack', 2])
})

test('a click in another dialog is type none and not claimed', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPanelPage(context, extensionId, serviceWorker)

  await page.locator('#listing-2 [role="heading"]').click()
  await page.locator('#other-link').click()
  const click = await lastClick(serviceWorker, 2)

  expect(click.type).toBe('none')
  expect(click).not.toHaveProperty('item_position')
  expect(await claimedByClickId(serviceWorker, click.click_id)).toBeUndefined()
})

test('a new page view clears the remembered listing', async ({ context, extensionId, serviceWorker }) => {
  const page = await openPanelPage(context, extensionId, serviceWorker)

  await page.locator('#listing-2 [role="heading"]').click()
  await lastClick(serviceWorker, 1)
  await page.evaluate((html) => {
    history.pushState({}, '', '/search?q=second+query')
    document.getElementById('rcnt').innerHTML = html
  }, PARTS_PAGE.match(/<div id="rcnt">([\s\S]*)<\/div><\/body>/)[1])
  await expect.poll(async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block' && event.payload.query === 'second query').length).toBe(2)
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 2)

  expect(click.query).toBe('second query')
  expect(click.type).toBe('local_pack')
  expect(click).not.toHaveProperty('item_position')
})

function packWithListings(packId, prefix) {
  const listings = [1, 2].map((number) => `<div id="${prefix}-listing-${number}" data-record-click-time="1"><div role="heading"><span>Gym ${number}</span></div><a href="/goto?url=${prefix}${number}"><span>Website</span></a><a href="/maps/dir//${prefix}${number}"><span>Directions</span></a></div>`).join('')

  return `<div id="${packId}"><h2>Places</h2><a href="/search?q=gyms&amp;udm=local">More places</a><div>${listings}</div></div>`
}

const TWO_PACKS_PAGE = `<!doctype html><body style="margin:0"><div id="rcnt">${packWithListings('pack-a', 'a')}${packWithListings('pack-b', 'b')}<div id="center_col"></div></div>${PANEL}</body>`

test('a panel click carries the block_id of the pack whose listing was clicked, when there are two packs', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker, null, TWO_PACKS_PAGE)

  await expect.poll(async () => (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block').length).toBe(2)
  await page.locator('#b-listing-2 [role="heading"]').click()
  await page.locator('#panel-website').click()
  const click = await lastClick(serviceWorker, 2)
  const [listingClick] = await searchClicks(serviceWorker)
  const blocks = (await recordedEvents(serviceWorker)).filter((event) => event.name === 'page-events-search-block').map((event) => event.payload)

  expect(blocks.map((block) => block.block_id)).toEqual(['b1', 'b2'])
  expect([click.type, click.block_id, click.item_position]).toEqual(['local_pack', 'b2', 2])
  expect(listingClick.block_id).toBe('b2')
})

const OVERVIEW_WITH_BUTTONS = `<!doctype html><body><div id="rcnt">
  <div><div role="heading">AI Overview</div><p>Try <strong><u><span role="button" id="alpha-button">Alpha</span></u></strong> or <a id="beta-link" href="/goto?beta"><span role="button">Beta</span></a>.</p></div>
  <div id="center_col"><div id="rso"><div data-rpos="1"><a href="/goto?Gamma"><h3>Gamma</h3></a><cite>https://gamma.example › page</cite><span role="button" id="gamma-button">Delta</span></div></div></div>
</div></body>`

test('a click on a button in an AI Overview records the button text, and a link click does not', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker, null, OVERVIEW_WITH_BUTTONS)

  await page.locator('#alpha-button').click()
  await page.locator('#beta-link').click()
  const clicks = await settledSearchClicks(serviceWorker, 2)

  expect([clicks[0].type, clicks[0].on_link, clicks[0].button_text]).toEqual(['ai_overview', false, 'Alpha'])
  expect(clicks[1].type).toBe('ai_overview')
  expect(clicks[1]).not.toHaveProperty('button_text')
})

test('a button click in a block type not listed for button text records none', async ({ context, extensionId, serviceWorker }) => {
  const page = await openClickPage(context, extensionId, serviceWorker, null, OVERVIEW_WITH_BUTTONS)

  await page.locator('#gamma-button').click()
  const [click] = await settledSearchClicks(serviceWorker, 1)

  expect(click.type).toBe('organic')
  expect(click).not.toHaveProperty('button_text')
})

test('a panel click after an AI Overview click records no button text', async ({ context, extensionId, serviceWorker }) => {
  const panel = '<div role="dialog" class="rex-serp-local-panel"><span role="button" id="panel-hours">Hours and more</span></div>'
  const page = await openClickPage(context, extensionId, serviceWorker, null, OVERVIEW_WITH_BUTTONS.replace('</body>', `${panel}</body>`))

  await page.locator('#alpha-button').click()
  await page.locator('#panel-hours').click()
  const clicks = await settledSearchClicks(serviceWorker, 2)

  expect(clicks.map((click) => click.type)).toEqual(['ai_overview', 'ai_overview'])
  expect(clicks[0].button_text).toBe('Alpha')
  expect(clicks[1]).not.toHaveProperty('button_text')
})

test('a click on a place card that is a button records its listing, not the card text', async ({ context, extensionId, serviceWorker }) => {
  const card = '<div role="listitem"><div role="button" id="card-body"><div>Epsilon</div><div>4.5</div><div>12 Main St</div><a href="https://www.google.com/maps/dir//12+Main">Directions</a></div></div>'
  const page = await openClickPage(context, extensionId, serviceWorker, null, OVERVIEW_WITH_BUTTONS.replace('</p></div>', `</p>${card}</div>`))

  await page.locator('#card-body div').nth(1).click()
  const [click] = await settledSearchClicks(serviceWorker, 1)

  expect([click.type, click.item_name]).toEqual(['ai_overview', 'Epsilon'])
  expect(click).not.toHaveProperty('button_text')
})
