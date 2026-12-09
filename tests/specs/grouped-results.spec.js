import { test, expect, openTestHome, openSearch, searchEvents } from './fixtures.js'

const textAd = (name) => `<div data-text-ad="1"><a data-rw="https://www.google.com/aclk?sa=L&ai=${name}" href="https://www.${name.toLowerCase()}-plumbing.example/offer"><div role="heading"><span>${name} Plumbing</span></div><span><span><div><span>${name} Co</span></div></span><span><span data-dtld="${name.toLowerCase()}-plumbing.example" role="text">https://www.${name.toLowerCase()}-plumbing.example</span></span></span></a></div>`
const placeAd = (name) => `<div data-text-ad="1"><div role="link"><a href="https://www.${name.toLowerCase()}-plumbing.example/offer"><div>${name.toLowerCase()}-plumbing.example</div></a><div role="heading"><a href="https://www.${name.toLowerCase()}-plumbing.example/offer"><span>${name} Plumbing</span></a></div><div><span>Plumber · 220 Main St</span></div></div></div>`
const organic = (title) => `<div data-rpos="1"><a href="/goto?${title}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite></div>`
const adGroup = (...names) => `<div><h2>Sponsored results</h2>${names.map(textAd).join('')}</div>`
const PAGE = (tads, rso) => `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="tads">${tads}</div><div id="rso">${rso}</div></div></div></body>`

async function foundBlocks(serviceWorker) {
  return (await searchEvents(serviceWorker, 'block'))
    .filter((event) => event.change === 'found')
    .sort((a, b) => a.position - b.position)
}

async function openBlocks(context, extensionId, serviceWorker, html, count) {
  await openTestHome(context, extensionId)
  const page = await openSearch(context, html, 'grouped results')

  await expect.poll(async () => (await foundBlocks(serviceWorker)).length, { timeout: 15000 }).toBe(count)

  return page
}

async function foundTypes(serviceWorker) {
  return (await foundBlocks(serviceWorker)).map((block) => block.type)
}

test('three grouped ads in the top ads area are three ad blocks in page order', async ({ context, extensionId, serviceWorker }) => {
  await openBlocks(context, extensionId, serviceWorker, PAGE(adGroup('Alpha', 'Beta', 'Gamma'), organic('Delta')), 4)
  const blocks = await foundBlocks(serviceWorker)

  expect(blocks.map((block) => block.type)).toEqual(['ad', 'ad', 'ad', 'organic'])
  expect(blocks.map((block) => block.position)).toEqual([1, 2, 3, 4])
})

test('a group of ads inside a results child is split', async ({ context, extensionId, serviceWorker }) => {
  await openBlocks(context, extensionId, serviceWorker, PAGE('', `<div>${adGroup('Alpha', 'Beta')}</div>${organic('Delta')}`), 3)

  expect(await foundTypes(serviceWorker)).toEqual(['ad', 'ad', 'organic'])
})

test('a labeled block with one ad stays one block', async ({ context, extensionId, serviceWorker }) => {
  await openBlocks(context, extensionId, serviceWorker, PAGE(adGroup('Alpha'), organic('Delta')), 2)

  expect(await foundTypes(serviceWorker)).toEqual(['ad', 'organic'])
})

test('a result nested inside a result counts once', async ({ context, extensionId, serviceWorker }) => {
  const nested = textAd('Alpha').replace('<a ', '<div data-rpos="9"></div><a ')

  await openBlocks(context, extensionId, serviceWorker, PAGE(`<div>${nested}${textAd('Beta')}</div>`, ''), 2)

  expect(await foundTypes(serviceWorker)).toEqual(['ad', 'ad'])
})

test('a click on the second grouped ad records that ad\'s block', async ({ context, extensionId, serviceWorker }) => {
  const page = await openBlocks(context, extensionId, serviceWorker, PAGE(adGroup('Alpha', 'Beta', 'Gamma'), ''), 3)
  const second = (await foundBlocks(serviceWorker))[1]

  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.getByText('Beta Plumbing').click()
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).length).toBe(1)
  const [click] = await searchEvents(serviceWorker, 'click')

  expect([click.type, click.position, click.block_id]).toEqual(['ad', 2, second.block_id])
})

test('an ad block records its title, displayed address, advertiser, link and domain', async ({ context, extensionId, serviceWorker }) => {
  await openBlocks(context, extensionId, serviceWorker, PAGE(adGroup('Alpha', 'Beta'), ''), 2)
  const second = (await foundBlocks(serviceWorker))[1]

  expect({ title: second.title, citation: second.citation, site_name: second.site_name, link: second.link, domain: second.domain, snippet: second.snippet }).toEqual({
    title: 'Beta Plumbing',
    citation: 'https://www.beta-plumbing.example',
    site_name: 'Beta Co',
    link: 'https://www.beta-plumbing.example/offer',
    domain: 'beta-plumbing.example',
    snippet: null,
  })
})

test('a click on an ad carries the ad\'s link and block_id', async ({ context, extensionId, serviceWorker }) => {
  const page = await openBlocks(context, extensionId, serviceWorker, PAGE(adGroup('Alpha', 'Beta'), ''), 2)
  const second = (await foundBlocks(serviceWorker))[1]

  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.getByText('Beta Plumbing').click()
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).length).toBe(1)
  const [click] = await searchEvents(serviceWorker, 'click')

  expect([click.link, click.block_id]).toEqual(['https://www.beta-plumbing.example/offer', second.block_id])
})

test('an ad whose heading holds its link records its title, link and domain', async ({ context, extensionId, serviceWorker }) => {
  await openBlocks(context, extensionId, serviceWorker, PAGE(`<div>${placeAd('Alpha')}${textAd('Beta')}</div>`, ''), 2)
  const first = (await foundBlocks(serviceWorker))[0]

  expect({ type: first.type, title: first.title, link: first.link, domain: first.domain }).toEqual({
    type: 'ad',
    title: 'Alpha Plumbing',
    link: 'https://www.alpha-plumbing.example/offer',
    domain: 'alpha-plumbing.example',
  })
})

test('content beside grouped results that holds a link stays a block, and a heading alone does not', async ({ context, extensionId, serviceWorker }) => {
  const strip = '<div><div><a href="/search?q=plumbers&udm=local">Sponsored plumbers near you</a></div></div>'

  await openBlocks(context, extensionId, serviceWorker, PAGE(`<div>${strip}<div><h2>Sponsored results</h2>${textAd('Alpha')}${textAd('Beta')}</div></div>`, ''), 3)

  expect(await foundTypes(serviceWorker)).toEqual(['local_pack', 'ad', 'ad'])
})

test('a labeled block that is itself a result is not split into the results inside it', async ({ context, extensionId, serviceWorker }) => {
  const inner = (name) => `<div data-rpos="2"><a href="/goto?${name}">${name} details</a></div>`
  const outer = `<div data-rpos="1"><a href="/goto?Alpha"><h3>Alpha</h3></a><cite>https://alpha.example › page</cite>${inner('Hours')}${inner('Menu')}</div>`

  await openBlocks(context, extensionId, serviceWorker, PAGE('', `${outer}${organic('Delta')}`), 2)

  expect(await foundTypes(serviceWorker)).toEqual(['organic', 'organic'])
})

test('a click beside the results of a group that grew after load records no block', async ({ context, extensionId, serviceWorker }) => {
  const page = await openBlocks(context, extensionId, serviceWorker, PAGE(adGroup('Alpha'), ''), 1)

  await page.evaluate((html) => document.querySelector('#tads > div').insertAdjacentHTML('beforeend', html), textAd('Beta'))
  await expect.poll(async () => (await foundBlocks(serviceWorker)).length).toBe(3)
  await page.evaluate(() => window.addEventListener('click', (event) => event.preventDefault(), true))
  await page.getByText('Sponsored results').click()
  await expect.poll(async () => (await searchEvents(serviceWorker, 'click')).length).toBe(1)
  const [click] = await searchEvents(serviceWorker, 'click')

  expect(click.type).toBe('none')
})
