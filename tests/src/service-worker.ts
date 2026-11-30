// @ts-nocheck

// Loads the module into the test extension's service worker. rex-page-events is deliberately not
// imported here: the module must bring it in itself.

import rexCorePlugin from '@bric/rex-core/service-worker'
import rexPageEventsSearchPlugin from '@bric/rex-page-events-search/service-worker'

import recordEventsPlugin from './record-events.js'

console.log(`Imported ${rexCorePlugin} into service worker context...`)
console.log(`Imported ${rexPageEventsSearchPlugin} into service worker context...`)
console.log(`Imported ${recordEventsPlugin} into service worker context...`)

self['rexCorePlugin'] = rexCorePlugin
self['rexPageEventsSearchPlugin'] = rexPageEventsSearchPlugin
self['recordEventsPlugin'] = recordEventsPlugin

rexCorePlugin.setup()
