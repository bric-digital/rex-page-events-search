import { findBlocks, type FoundBlock } from './blocks.mjs'
import { type BlockRules, type BlockRulesSource, type LinkRole, type REXPageEventsSearchSiteRuleOverrides } from './types.mjs'

export class SearchSite {
  constructor() {
    if (new.target === SearchSite) {
      throw new Error('Cannot be instantiated')
    }
  }

  identifier(): string {
    return 'implement-in-subclasses'
  }

  onSite(location: Location): boolean { // eslint-disable-line @typescript-eslint/no-unused-vars
    return false
  }

  extractQuery(location: Location): string { // eslint-disable-line @typescript-eslint/no-unused-vars
    return ''
  }

  // Address parameters kept in a page view's `search_url`; all others are dropped.
  recordedUrlParameters(): string[] {
    return []
  }

  // The start of every label class the site's rules add to its pages.
  labelClassPrefix(): string {
    throw new Error('Implement labelClassPrefix in subclasses.')
  }

  // The label class names the site's rules add.
  labelClassNames(): string[] {
    return this.blockRules().block_labels.map((label) => label.class_name)
  }

  blockRules(): BlockRules {
    throw new Error('Implement blockRules in subclasses.')
  }

  blockRulesSource(): BlockRulesSource {
    return 'default'
  }

  // Which part of a result a click was on; null when the click is not on a link.
  linkRole(target: Element, block: Element, blockType: string): LinkRole | null { // eslint-disable-line @typescript-eslint/no-unused-vars
    return null
  }

  // The 1-based place of the local pack listing a click was in; null outside a listing.
  itemPosition(target: Element, block: Element, blockType: string): number | null { // eslint-disable-line @typescript-eslint/no-unused-vars
    return null
  }

  // For a click in a panel that sits outside every block, the block type it counts for when no block was clicked before it; null when the click is not in such a panel.
  panelBlockType(target: Element): string | null { // eslint-disable-line @typescript-eslint/no-unused-vars
    return null
  }

  // The site with the usable rule overrides of its configuration entry applied. A site that takes no overrides returns itself.
  configured(entry: REXPageEventsSearchSiteRuleOverrides | undefined): Promise<SearchSite> { // eslint-disable-line @typescript-eslint/no-unused-vars
    return Promise.resolve(this)
  }

  findBlocks(doc: Document): FoundBlock[] {
    return findBlocks(doc, this.blockRules())
  }
}
