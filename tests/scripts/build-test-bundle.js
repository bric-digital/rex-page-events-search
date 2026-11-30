#!/usr/bin/env node

// Bundles the test extension's three entry files with esbuild.

import * as esbuild from 'esbuild'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const srcDir = join(__dirname, '../src')
const moduleRoot = join(__dirname, '../..')

// Resolves rex-core and jQuery from this module's install for every bundled file.
const sharedPackages = {
  name: 'shared-packages',
  setup(build) {
    build.onResolve({ filter: /^(@bric\/rex-core|jquery)(\/|$)/ }, (args) => {
      if (args.pluginData === 'shared') {
        return undefined
      }

      return build.resolve(args.path, { kind: args.kind, resolveDir: moduleRoot, pluginData: 'shared' })
    })
  },
}
const outputDir = join(__dirname, '../extension/js')

const bundles = [
  { name: 'serviceWorker', input: join(srcDir, 'service-worker.ts') },
  { name: 'extension', input: join(srcDir, 'extension.ts') },
  { name: 'browser', input: join(srcDir, 'browser.ts') },
]

try {
  for (const bundle of bundles) {
    const output = join(outputDir, bundle.name, 'bundle.js')

    await esbuild.build({
      entryPoints: [bundle.input],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2021',
      outfile: output,
      sourcemap: true,
      resolveExtensions: ['.mts', '.ts', '.js', '.mjs'],
      mainFields: ['module', 'main'],
      conditions: ['import', 'module', 'default'],
      plugins: [sharedPackages],
      define: {
        'chrome': 'globalThis.chrome',
      },
    })

    console.log(`Built ${bundle.name} bundle: ${output}`)
  }
} catch (error) {
  console.error('Test bundle build failed:', error)
  process.exit(1)
}
