// @ts-nocheck

// Test-only module: keeps every record dispatched on rex-core's event bus so specs can read them.
// It stands in for rex-local-download, which the module itself does not need.

import { REXServiceWorkerModule, registerREXModule } from '@bric/rex-core/service-worker'

class RecordEventsModule extends REXServiceWorkerModule {
  events = []

  moduleName() {
    return 'RecordEventsModule'
  }

  setup() {
    // Nothing to set up; records arrive through logEvent.
  }

  logEvent(event) {
    this.events.push(event)
  }

  clear() {
    this.events = []
  }
}

const plugin = new RecordEventsModule()

registerREXModule(plugin)

export default plugin
