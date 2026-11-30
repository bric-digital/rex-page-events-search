// @ts-nocheck

// Loads the module into pages. rex-page-events is deliberately not imported here: the module
// must bring it in itself.

import rexPageManipulationPlugin from '@bric/rex-page-manipulation/browser'
import rexPageEventsSearchPlugin from '@bric/rex-page-events-search/browser'

import testSites from './test-site.js'

console.log(`Imported ${rexPageManipulationPlugin} into the browser context for ${window.location.href}...`)
console.log(`Imported ${rexPageEventsSearchPlugin} into the browser context for ${window.location.href}...`)
console.log(`Registered ${testSites.length} test sites in the browser context for ${window.location.href}...`)

self['rexPageManipulationPlugin'] = rexPageManipulationPlugin
self['rexPageEventsSearchPlugin'] = rexPageEventsSearchPlugin
