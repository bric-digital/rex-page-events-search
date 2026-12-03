// @ts-nocheck

// Test-only module: keeps every persistEvent message sent through rex-core so specs can read them.
// It stands in for rex-local-download, which the module itself does not need.

import { DateString } from '@bric/rex-core/types'
import { REXServiceWorkerModule, registerREXModule } from '@bric/rex-core/service-worker'

class RecordEventsModule extends REXServiceWorkerModule {
  events = []

  moduleName() {
    return 'RecordEventsModule'
  }

  setup() {
    // Nothing to set up; records arrive as persistEvent messages.
  }

  handleMessage(message, sender, sendResponse) {
    if (message.messageType !== 'persistEvent') {
      return false
    }

    this.events.push({
      name: message.name,
      source: message.source,
      when: message.when.timestamp(),
      whenIsDateString: message.when instanceof DateString,
      payload: message.payload,
    })
    sendResponse({ messageType: message.messageType, handler: 'RecordEventsModule', outcome: 'success' })

    return true
  }

  clear() {
    this.events = []
  }
}

const plugin = new RecordEventsModule()

registerREXModule(plugin)

export default plugin
