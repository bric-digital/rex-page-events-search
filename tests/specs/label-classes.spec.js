import { test, expect, openTestHome, openSearch, searchEvents } from './fixtures.js'

const LABEL = 'rex-serp-block-main'

async function blockRecord(serviceWorker, change, title) {
  return (await searchEvents(serviceWorker, 'block')).some((event) => event.change === change && event.title === title)
}

async function turnLabelingOff(home) {
  await home.evaluate(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration
    configuration.page_manipulation.enabled = false
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  })
}

const organic = (position, title, classes = '') => `<div class="${classes}" data-rpos="${position}"><a href="/goto?${title}"><h3>${title}</h3></a><cite>https://${title.toLowerCase()}.example › page</cite></div>`
const RESULTS = (first, second) => `<!doctype html><body><div id="rcnt"><div id="center_col"><div id="rso">${first}${second}</div></div></div></body>`

test('a block is found as soon as its label class is added, with no other change to the page', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await turnLabelingOff(home)
  const page = await openSearch(context, RESULTS(organic(1, 'Alpha'), organic(2, 'Beta')), 'label classes')

  await expect.poll(async () => (await searchEvents(serviceWorker, 'page')).some((event) => event.phase === 'start'), { timeout: 15000 }).toBe(true)
  await page.waitForTimeout(1000)
  expect(await searchEvents(serviceWorker, 'block')).toEqual([])

  await page.evaluate((label) => document.querySelector('[data-rpos="1"]').classList.add(label), LABEL)

  await expect.poll(() => blockRecord(serviceWorker, 'found', 'Alpha'), { timeout: 2000 }).toBe(true)
})

test('a class change that adds no label class does not measure the blocks again', async ({ context, extensionId, serviceWorker }) => {
  const home = await openTestHome(context, extensionId)
  await turnLabelingOff(home)
  const page = await openSearch(context, RESULTS(organic(1, 'Alpha', LABEL), organic(2, 'Beta')), 'label classes')

  await expect.poll(() => blockRecord(serviceWorker, 'found', 'Alpha'), { timeout: 15000 }).toBe(true)

  await page.evaluate(() => { document.querySelector('[data-rpos="1"]').className = 'unrelated' })
  await page.waitForTimeout(1000)
  expect(await blockRecord(serviceWorker, 'removed', 'Alpha')).toBe(false)

  await page.evaluate((label) => document.querySelector('[data-rpos="2"]').classList.add(label), LABEL)

  await expect.poll(async () => [await blockRecord(serviceWorker, 'found', 'Beta'), await blockRecord(serviceWorker, 'removed', 'Alpha')], { timeout: 2000 }).toEqual([true, true])
})
