// @ts-nocheck

// Test-only sites at an address that is not Google's, added the way a host adds a site. Each uses its
// own label prefix, so a test fails if the module still depends on Google's.

import rexPageEventsSearchPlugin, { SearchSite } from '@bric/rex-page-events-search/browser'

const TEST_HOST = 'results.test'

const TEST_RULES = {
  block_labels: [{ name: 'main', class_name: 'results-block', column: 'main' }],
  types: [{ name: 'organic', has_all: ['a h3'] }],
  fields: {},
  fields_for_types: [],
  flags: {},
  heading_selector: 'h1, h2, h3',
}

class TestResultsSite extends SearchSite {
  identifier() {
    return 'test-results'
  }

  onSite(location) {
    return location.host === TEST_HOST && location.pathname === '/find'
  }

  extractQuery(location) {
    return new URL(location.href).searchParams.get('q') ?? ''
  }

  recordedUrlParameters() {
    return ['q']
  }

  labelClassPrefix() {
    return 'results-'
  }

  blockRules() {
    return TEST_RULES
  }
}

class NoPrefixSite extends SearchSite {
  identifier() {
    return 'test-no-prefix'
  }

  onSite(location) {
    return location.host === TEST_HOST && location.pathname === '/noprefix'
  }

  extractQuery(location) {
    return new URL(location.href).searchParams.get('q') ?? ''
  }

  blockRules() {
    return TEST_RULES
  }
}

const testSites = [new TestResultsSite(), new NoPrefixSite()]

for (const site of testSites) {
  rexPageEventsSearchPlugin.registerSearchSite(site)
}

export default testSites
