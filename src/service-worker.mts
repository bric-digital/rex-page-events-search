import { DateString, type REXMessage, type REXMessageResponse, type REXPersistentEventMessage } from '@bric/rex-core/types'
import rexCorePlugin, { REXServiceWorkerModule, registerREXModule } from '@bric/rex-core/service-worker'
import pageEventsPlugin from '@bric/rex-page-events/service-worker'

import { CONFIGURATION_DETAILS } from './configuration.mjs'
import { MESSAGE_TYPE, type PageEventsSearchMessage } from './types.mjs'

const MODULE_NAME = 'rex-page-events-search'
const REQUIRED_MODULES = [pageEventsPlugin]

class PageEventsSearchServiceWorkerModule extends REXServiceWorkerModule {
  moduleName() {
    return 'PageEventsSearchModule'
  }

  setup() {
    console.log(`[rex-page-events-search] Requires ${REQUIRED_MODULES.join(', ')}`)
  }

  configurationDetails() {
    return CONFIGURATION_DETAILS
  }

  handleMessage(message: REXMessage, sender: chrome.runtime.MessageSender | null, sendResponse: (response: REXMessageResponse) => void): boolean {
    if (message?.messageType !== MESSAGE_TYPE) {
      return false
    }

    const event = (message as PageEventsSearchMessage).event

    if (event === undefined) {
      sendResponse({ messageType: MESSAGE_TYPE, handler: MODULE_NAME, outcome: 'error', error: { message: `${MESSAGE_TYPE} needs an event.` } })

      return true
    }

    persist(event.name, {
      ...event.payload,
      tab_id: sender?.tab?.id ?? null,
      window_id: sender?.tab?.windowId ?? null,
    })
    sendResponse({ messageType: MESSAGE_TYPE, handler: MODULE_NAME, outcome: 'success' })

    return true
  }
}

function persist(name: string, payload: Record<string, unknown>): void {
  const message: REXPersistentEventMessage = {
    messageType: 'persistEvent',
    name,
    source: MODULE_NAME,
    when: new DateString(new Date()),
    payload,
  }

  rexCorePlugin.handleMessage(message, null, (responses: REXMessageResponse[]) => {
    for (const response of responses) {
      if (response.outcome === 'error') {
        console.warn(`[rex-page-events-search] ${response.handler} could not persist a record`, response.error)
      }
    }
  })
}

const plugin = new PageEventsSearchServiceWorkerModule()

registerREXModule(plugin)

export default plugin
