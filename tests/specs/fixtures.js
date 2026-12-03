import { test as base, chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const EXTENSION_PATH = path.join(__dirname, '../extension')
const FIXTURE_DIR = path.join(__dirname, '../fixtures')
const CONFIGURATION_TIMEOUT_MS = 15000
// rex-page-events checks for its configuration once a second and drops events until it has one.
const PAGE_EVENTS_CONFIGURATION_RETRY_MS = 1000

export const test = base.extend({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    })

    await use(context)
    await context.close()
  },
  serviceWorker: async ({ context }, use) => {
    const [existing] = context.serviceWorkers()

    await use(existing ?? (await context.waitForEvent('serviceworker')))
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host)
  },
})

export const expect = test.expect

// rex-core opens the extension page in its own window on install, closing any other copy of it.
// The test uses that window. Its page loads config.json through rex-core; the test waits until the
// configuration is stored and rex-page-events has picked it up.
export async function openTestHome(context, extensionId) {
  const homeUrl = `chrome-extension://${extensionId}/index.html`
  const isHome = (page) => page.url() === homeUrl
  const home = context.pages().find(isHome) ?? (await context.waitForEvent('page', { predicate: isHome }))

  await home.waitForLoadState()
  await home.waitForFunction(async () => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration

    return configuration?.page_events_search !== undefined
  }, null, { timeout: CONFIGURATION_TIMEOUT_MS, polling: 250 })
  await home.waitForTimeout(PAGE_EVENTS_CONFIGURATION_RETRY_MS + 500)

  return home
}

// Playwright routing, not the Express test server, because these modules act only on www.google.com.
// Serves the given HTML at a Google results address, with every other request blocked.
export async function openSearch(context, html, query, viewport = { width: 1200, height: 800 }) {
  await context.unrouteAll()
  await context.route('**/*', (route) => {
    const url = route.request().url()

    if (url.startsWith('chrome-extension://')) {
      return route.continue()
    }

    if (url.startsWith('https://www.google.com/search')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    }

    return route.abort()
  })

  const page = await context.newPage()

  await page.setViewportSize(viewport)
  await page.goto(`https://www.google.com/search?${new URLSearchParams({ q: query })}`)

  return page
}

export function readFixture(name) {
  return readFile(path.join(FIXTURE_DIR, name), 'utf8')
}

export function recordedEvents(serviceWorker) {
  return serviceWorker.evaluate(() => self.recordEventsPlugin.events)
}

export async function searchEvents(serviceWorker, name) {
  return (await recordedEvents(serviceWorker))
    .filter((event) => event.name === `page-events-search-${name}`)
    .map((event) => ({ ...event.payload, when: event.when }))
    .sort((a, b) => a.when - b.when || a.elapsed_ms - b.elapsed_ms)
}

// Stores the configuration with `change` applied to the page_events_search section, and with labeling by
// rex-page-manipulation on or off.
export async function configureSearch(home, change, { labeling = true } = {}) {
  await home.evaluate(async ({ sectionChange, labelingOn }) => {
    const configuration = (await chrome.runtime.sendMessage({ messageType: 'waitForConfiguration', timeoutMs: 1000 }))[0].configuration

    Object.assign(configuration.page_events_search, sectionChange)
    configuration.page_manipulation.enabled = labelingOn
    await chrome.runtime.sendMessage({ messageType: 'updateConfiguration', configuration })
  }, { sectionChange: change, labelingOn: labeling })
}

// Collects the module's console warnings from every page of the context.
export function watchWarnings(context) {
  const warnings = []

  context.on('console', (message) => {
    if (message.type() === 'warning' && message.text().startsWith('[rex-page-events-search]')) {
      warnings.push(message.text())
    }
  })

  return warnings
}

export function clearRecordedEvents(serviceWorker) {
  return serviceWorker.evaluate(() => self.recordEventsPlugin.clear())
}
