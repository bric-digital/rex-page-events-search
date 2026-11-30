// @ts-nocheck

// Loads the bundled configuration through rex-core and shows the test extension's main screen.

import { type REXUIDefinition } from '@bric/rex-core/common'
import { rexCorePlugin, REXExtensionModule, registerREXModule } from '@bric/rex-core/extension'

rexCorePlugin.loadInitialConfigation('config.json')
  .then(function (result) {
    console.log(`Initial configuration loaded: ${result}`)

    rexCorePlugin.refreshInterface()
  }, function (error) {
    console.log(`Error loading initial configuration: ${error}`)

    rexCorePlugin.refreshInterface()
  })

class MainScreenExtensionModule extends REXExtensionModule {
  setup() {
    // The main screen has no controls.
  }

  activateInterface(uiDefinition: REXUIDefinition): boolean {
    if (uiDefinition.identifier === 'main') {
      return true
    }

    return false
  }
}

registerREXModule(new MainScreenExtensionModule())
