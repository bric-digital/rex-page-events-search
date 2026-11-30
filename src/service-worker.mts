import { REXServiceWorkerModule, registerREXModule, dispatchEvent } from '@bric/rex-core/service-worker'
import pageEventsPlugin from '@bric/rex-page-events/service-worker'

import { CONFIGURATION_DETAILS } from './configuration.mjs'
import { MESSAGE_TYPE, type PageEventsSearchMessage } from './types.mjs'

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

  handleMessage(message: PageEventsSearchMessage, sender: chrome.runtime.MessageSender, sendResponse: (response: unknown) => void): boolean {
    if (message?.messageType !== MESSAGE_TYPE || message.event === undefined) {
      return false
    }

    dispatchEvent({
      name: message.event.name,
      payload: {
        ...message.event.payload,
        tab_id: sender.tab?.id ?? null,
        window_id: sender.tab?.windowId ?? null,
        date: Date.now(),
      },
    })
    sendResponse({ success: true })

    return true
  }
}

const plugin = new PageEventsSearchServiceWorkerModule()

registerREXModule(plugin)

export default plugin
