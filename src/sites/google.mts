import { findBlocks, type FoundBlock } from '../blocks.mjs'
import { SearchSite } from '../search-site.mjs'
import { configuredSiteRules, hasRuleOverrides, warnIgnored } from '../site-rules.mjs'
import { LINK_SELECTOR, type BlockRules, type BlockRulesSource, type LinkRole, type LinkTexts, type REXPageEventsSearchSiteRuleOverrides, type SiteRules } from '../types.mjs'

const LABEL_CLASS_PREFIX = 'rex-serp-'

const GOOGLE_BLOCK_RULES: BlockRules = {
  block_labels: [
    { name: 'top', class_name: 'rex-serp-block-top', column: 'top' },
    { name: 'main', class_name: 'rex-serp-block-main', column: 'main' },
    { name: 'right', class_name: 'rex-serp-block-right', column: 'right' },
  ],
  types: [
    { name: 'treated_result', is: '.rex-local-search-collapsed', has: '.rex-local-search-collapsed' },
    { name: 'local_pack', has: 'a[href*="udm=local"]' },
    { name: 'hotel_pack', has: 'a[href^="/travel/search"]' },
    { name: 'people_also_ask', first_heading: ':trimmedTextEquals("People also ask")' },
    { name: 'ai_overview', any_heading: ':trimmedTextEquals("AI Overview")' },
    { name: 'knowledge_panel', is: '#rhs' },
    { name: 'videos', has: 'a[href*="udm=vids"], a[href*="udm=39"]', first_heading: ':trimmedTextEquals("(Videos|Short videos)")' },
    { name: 'top_stories', has: 'a[href*="tbm=nws"]', first_heading: ':trimmedTextEquals("(Top stories|Local news)")' },
    { name: 'images', first_heading: ':trimmedTextEquals("Images")' },
    { name: 'discussions', first_heading: ':trimmedTextEquals("(What people are saying|Discussions and forums)")' },
    { name: 'shopping', first_heading: ':trimmedTextEquals("(Popular products|More products|In stores nearby|Deals on.*)")' },
    { name: 'direct_answer', first_heading: ':trimmedTextEquals("Weather Result")' },
    { name: 'things_to_know', first_heading: ':trimmedTextEquals("Things to know")' },
    { name: 'people_also_search_for', first_heading: ':trimmedTextEquals("People also search for")' },
    { name: 'ad', is: '[data-text-ad], [data-travel-ad]', has: '[data-text-ad], [data-travel-ad]' },
    { name: 'organic', has_all: ['a h3', 'cite'] },
    { name: 'directions', has: 'div[aria-label^="Directions"]' },
    { name: 'business_panel', has: 'a[href^="/maps/place/"], a[aria-label$=" reviews"]' },
    { name: 'top_sights', first_heading: ':trimmedTextEquals("(Top sights|Top experiences|Things to do)( in .*)?")' },
  ],
  fields: {
    link: { selector: 'a:has(h3), a:has([role="heading"]), [role="heading"] a', attribute: 'href' },
    title: { selector: 'a h3, a [role="heading"], [role="heading"] a' },
    // The displayed address: only a cite that holds an address, or an ad's displayed address.
    citation: { selector: 'cite:containsInsensitive("://"), [role="text"]:containsInsensitive("://")' },
    // The site line Google shows above the title: in the result's link, the div just before the div
    // that holds the cite. In an ad, the advertiser name just before the displayed address.
    site_name: { selector: 'a:has(h3) div:has(+ div > cite) > span, a:has([role="heading"]) span:has(+ span > [role="text"]) div > span' },
    // The description under the title. data-sncf="2" holds extras such as "Missing:" and ratings.
    snippet: { selector: '[data-sncf="1"]' },
  },
  fields_for_types: ['organic', 'ad'],
  listing_rules: {
    local_pack: { item: '[data-record-click-time]', name: '[role="heading"]', sponsored: '[data-is-ad]' },
    hotel_pack: { item: 'a[data-lat][data-index]', name: '', sponsored: '[data-is-ad]' },
    business_panel: { item: ':scope:has([data-attrid="title"])', name: '[data-attrid="title"]', sponsored: '[data-is-ad]' },
    knowledge_panel: { item: ':scope:has(a[href*="/maps/place/"])', name: '[data-attrid="title"]', sponsored: '[data-is-ad]' },
  },
  flags: {
    contains_ads: '[data-is-ad], [data-text-ad], [data-travel-ad], [role="region"][aria-label="Ads"], a[href*="/aclk?"], [data-rex-local-search-contains-ads="true"]',
  },
  heading_selector: 'h1, h2, h3, [role="heading"]',
  result_selector: '[data-rpos]:not(#rhs *), [data-text-ad]',
}

const GOOGLE_SITE_RULES: SiteRules = {
  host: 'www.google.com',
  path: '/search',
  query_parameter: 'q',
  recorded_url_parameters: ['q', 'udm', 'tbm', 'start'],
  block_rules: GOOGLE_BLOCK_RULES,
  panel: { class_name: 'rex-serp-local-panel', block_type: 'local_pack' },
  link_texts: {
    website: ['Website'],
    schedule: ['Schedule'],
    directions: ['Directions'],
    call: ['Call', 'Call us'],
  },
}

const MAIN_LINK_SELECTOR = 'a:has(h3), [role="heading"] a'

function linkText(link: Element): string {
  return (link.textContent ?? '').trim()
}

function isDirections(link: Element, texts: LinkTexts): boolean {
  return (link.getAttribute('href') ?? '').includes('/maps/dir') || texts.directions.includes(linkText(link))
}

function leadsToResultsPage(link: Element, rules: SiteRules): boolean {
  const href = link.getAttribute('href')

  if (href === null) {
    return false
  }

  try {
    const url = new URL(href, link.ownerDocument.baseURI)

    return url.host === rules.host && url.pathname === rules.path
  } catch {
    return false
  }
}

// A button or other control that is not a link and is labeled Call, such as an ad's Call us.
function isCallControl(target: Element, block: Element, texts: LinkTexts): boolean {
  for (let element: Element | null = target; element !== null && element !== block; element = element.parentElement) {
    if (texts.call.includes(linkText(element))) {
      return true
    }
  }

  return false
}

function directionsLinks(block: Element, texts: LinkTexts): Element[] {
  return Array.from(block.querySelectorAll(LINK_SELECTOR)).filter((link) => isDirections(link, texts))
}

// The outermost element inside the block that holds the node and exactly one Directions link.
function listingOf(node: Element, block: Element, directions: Element[]): Element | null {
  let listing: Element | null = null

  for (let element: Element | null = node; element !== null && element !== block; element = element.parentElement) {
    if (directions.filter((link) => element?.contains(link)).length === 1) {
      listing = element
    }
  }

  return listing
}

export class GoogleSearchSite extends SearchSite {
  rules: SiteRules
  fallbackBlockRules: BlockRules | null

  constructor(rules: SiteRules = GOOGLE_SITE_RULES, fallbackBlockRules: BlockRules | null = null) {
    super()

    this.rules = rules
    this.fallbackBlockRules = fallbackBlockRules
  }

  identifier(): string {
    return 'google'
  }

  onSite(location: Location): boolean {
    return location.host === this.rules.host && location.pathname === this.rules.path
  }

  extractQuery(location: Location): string {
    return new URL(location.href).searchParams.get(this.rules.query_parameter) ?? ''
  }

  recordedUrlParameters(): string[] {
    return this.rules.recorded_url_parameters
  }

  labelClassPrefix(): string {
    return LABEL_CLASS_PREFIX
  }

  labelClassNames(): string[] {
    return [...super.labelClassNames(), this.rules.panel.class_name]
  }

  blockRules(): BlockRules {
    return this.rules.block_rules
  }

  blockRulesSource(): BlockRulesSource {
    return this.fallbackBlockRules === null ? 'default' : 'configured'
  }

  configured(entry: REXPageEventsSearchSiteRuleOverrides | undefined): Promise<SearchSite> {
    if (entry === undefined || hasRuleOverrides(entry) === false) {
      return Promise.resolve(this)
    }

    return configuredSiteRules(this.rules, entry)
      .then((rules) => new GoogleSearchSite(rules, this.rules.block_rules))
  }

  // With configured rules, a rule that fails on a page switches this page to the default rules.
  findBlocks(doc: Document): FoundBlock[] {
    if (this.fallbackBlockRules === null) {
      return findBlocks(doc, this.blockRules())
    }

    try {
      return findBlocks(doc, this.blockRules())
    } catch (error: unknown) {
      warnIgnored(`a configured rule failed on this page, so the default rules are used until the page is loaded again: ${error}`)

      this.rules = { ...this.rules, block_rules: this.fallbackBlockRules }
      this.fallbackBlockRules = null

      return findBlocks(doc, this.blockRules())
    }
  }

  linkRole(target: Element, block: Element, blockType: string): LinkRole | null {
    const link = target.closest(LINK_SELECTOR)

    if (link === null || block.contains(link) === false) {
      return isCallControl(target, block, this.rules.link_texts) ? 'call' : null
    }

    if (isDirections(link, this.rules.link_texts)) {
      return 'directions'
    }

    if ((link.getAttribute('href') ?? '').startsWith('tel:')) {
      return 'call'
    }

    if (this.rules.link_texts.website.includes(linkText(link))) {
      return 'website'
    }

    if (this.rules.link_texts.schedule.includes(linkText(link))) {
      return 'schedule'
    }

    if (leadsToResultsPage(link, this.rules)) {
      return 'search'
    }

    if (link.matches(MAIN_LINK_SELECTOR)) {
      return 'main'
    }

    return blockType === 'organic' ? 'sitelink' : 'other'
  }

  panelBlockType(target: Element): string | null {
    const { class_name: className, block_type: blockType } = this.rules.panel

    return target.closest(`.${CSS.escape(className)}`) === null ? null : blockType
  }

  itemPosition(target: Element, block: Element, blockType: string): number | null {
    if (blockType !== 'local_pack') {
      return null
    }

    const directions = directionsLinks(block, this.rules.link_texts)
    const listing = listingOf(target, block, directions)

    if (listing === null) {
      return null
    }

    const listings = directions.map((link) => listingOf(link, block, directions))

    return listings.indexOf(listing) + 1
  }
}
