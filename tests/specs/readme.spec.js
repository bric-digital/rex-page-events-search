import { readFile } from 'node:fs/promises'

import { test, expect } from './fixtures.js'

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'))
}

// The first fenced JSON block after the README heading `## <heading>`, before the next heading of that level.
async function readmeJsonBlock(heading) {
  const readme = await readFile(new URL('../../README.md', import.meta.url), 'utf8')
  const section = readme.split(/^## /m).find((part) => part.startsWith(`${heading}\n`))
  const block = section?.match(/```json\n([\s\S]*?)\n```/)

  return block === undefined || block === null ? null : JSON.parse(block[1])
}

test('the README\'s label rules are the test configuration\'s label rules', async () => {
  const testConfiguration = await readJson('../extension/config.json')

  expect(await readmeJsonBlock('Label rules')).toEqual(testConfiguration.page_manipulation)
})
