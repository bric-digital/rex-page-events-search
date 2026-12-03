import { REXClientModule, registerREXModule, injectREXSelectors } from '@bric/rex-core/browser'
import pageEventsPlugin from '@bric/rex-page-events/browser'
import {
  type REXConfiguration,
  type REXMessageResponse,
  type REXWaitForConfigurationMessage,
  type REXWaitForConfigurationMessageResponse,
} from '@bric/rex-core/types'

import { readConfiguration, settingsForSite } from './configuration.mjs'
import { warnAboutDefaultRules } from './site-rules.mjs'
import { watchLabelClasses } from './label-classes.mjs'
import { startWhenShown } from './page-state.mjs'
import { GoogleSearchSite } from './sites/google.mjs'
import { startSearchPageRecording } from './tracker.mjs'
import { type SearchSite } from './search-site.mjs'
import { MESSAGE_TYPE, type REXPageEventsSearchConfiguration } from './types.mjs'

export { SearchSite } from './search-site.mjs'
export type { BlockLabel, BlockRules, BlockType, FieldRule, LinkRole } from './types.mjs'

const CONFIGURATION_TIMEOUT_MS = 60000
const CONFIGURATION_GRACE_MS = 1000

const REQUIRED_MODULES = [pageEventsPlugin]

class PageEventsSearchBrowserModule extends REXClientModule {
  sites: SearchSite[] = []

  constructor() {
    super()

    this.sites.push(new GoogleSearchSite())
  }

  toString(): string {
    return 'PageEventsSearchBrowserModule'
  }

  registerSearchSite(site: SearchSite): void {
    this.sites.push(site)
  }

  setup() {
    console.log(`[rex-page-events-search] Requires ${REQUIRED_MODULES.join(', ')}`)

    injectREXSelectors()

    this.startOnSite()
      .catch((error: unknown) => {
        console.debug('[rex-page-events-search] could not start', error)
      })
  }

  startOnSite(): Promise<void> {
    return waitForConfiguration()
      .then((all: REXConfiguration) => {
        const configuration = readConfiguration(all)
        const isTopFrame = window === window.top

        if (configuration === null || isTopFrame === false) {
          return
        }

        if (configuration.debug === true) {
          console.log('[rex-page-events-search] Configuration:', configuration)
        }

        return this.startOnMatchingSite(configuration)
      })
  }

  startOnMatchingSite(configuration: REXPageEventsSearchConfiguration): Promise<void> {
    warnAboutDefaultRules(configuration.sites?.['default'])

    return configuredSites(this.sites, configuration)
      .then((sites) => {
        const site = sites.find((candidate) => candidate.onSite(window.location))

        if (site === undefined) {
          return
        }

        const settings = settingsForSite(configuration, site)
        const watchLabels = labelWatcher(site.labelClassPrefix(), site.labelClassNames())

        startWhenShown(() => startSearchPageRecording(settings, site, sendRecord, watchLabels), document)
      })
  }
}

function configuredSites(sites: SearchSite[], configuration: REXPageEventsSearchConfiguration): Promise<SearchSite[]> {
  return Promise.all(sites.map((site) => site.configured(configuration.sites?.[site.identifier()])))
}

function waitForConfiguration(): Promise<REXConfiguration> {
  const message: REXWaitForConfigurationMessage = { messageType: 'waitForConfiguration', timeoutMs: CONFIGURATION_TIMEOUT_MS }
  const answer = chrome.runtime.sendMessage(message)
    .then((responses: REXMessageResponse[] | undefined) => {
      const reply = responses?.find((response) => response.messageType === 'waitForConfiguration')

      if (reply?.outcome !== 'success') {
        throw new Error(reply?.error?.message ?? 'no waitForConfiguration reply')
      }

      return (reply as REXWaitForConfigurationMessageResponse).configuration
    })
  const noAnswer = new Promise<never>((_resolve, reject) => {
    setTimeout(() => {
      reject(new Error(`no configuration within ${CONFIGURATION_TIMEOUT_MS} ms`))
    }, CONFIGURATION_TIMEOUT_MS + CONFIGURATION_GRACE_MS)
  })

  return Promise.race([answer, noAnswer])
}

function send(name: string, payload: Record<string, unknown>): Promise<unknown> {
  return chrome.runtime.sendMessage({ messageType: MESSAGE_TYPE, event: { name, payload } })
}

function labelWatcher(prefix: string, classNames: string[]): (listener: () => void) => void {
  return (listener) => {
    watchLabelClasses(prefix, classNames, listener, document)
  }
}

function sendRecord(name: string, payload: Record<string, unknown>): Promise<void> {
  return send(name, payload)
    .then(() => undefined)
    .catch((error: unknown) => {
      console.debug('[rex-page-events-search] sendMessage failed', error)
    })
}

const plugin = new PageEventsSearchBrowserModule()

registerREXModule(plugin)

export default plugin
