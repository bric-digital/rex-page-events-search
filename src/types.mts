import { type REXMessage } from '@bric/rex-core/types'

export const MESSAGE_TYPE = 'pageEventsSearchEvent'

export const LINK_SELECTOR = 'a[href], [role="link"]'

export interface PageEventsSearchMessage extends REXMessage {
  event?: { name: string, payload: Record<string, unknown> }
}

export interface REXPageEventsSearchSiteSettings {
  visibility_step?: number,
  coalesce_ms?: number,
  record_clicks?: boolean,
  compensate_sticky_header?: boolean,
  unclaimed_block_types?: string[],
  query_check_ms?: number,
  block_check_ms?: number,
  geometry_step_px?: number,
}

// Overrides of a site's default rules. They are read only from the site's own entry.
export interface REXPageEventsSearchSiteRuleOverrides {
  block_types?: BlockType[],
  fields?: Record<string, FieldOverride>,
  flags?: Record<string, FlagOverride>,
  block_labels?: Record<string, BlockLabelOverride>,
  panel?: Partial<PanelRule>,
  host?: string,
  path?: string,
  query_parameter?: string,
  recorded_url_parameters?: string[],
  link_texts?: Partial<LinkTexts>,
  result_selector?: string,
  ad_selector?: string,
  fields_for_types?: string[],
  button_text_types?: string[],
  listing_rules?: Record<string, ListingRule | null>,
}

export interface FieldOverride {
  selector?: string,
  attribute?: string,
  enabled?: boolean,
}

export interface FlagOverride {
  selector?: string,
}

export interface BlockLabelOverride {
  class_name?: string,
  column?: string,
  enabled?: boolean,
}

export type REXPageEventsSearchSiteConfiguration = REXPageEventsSearchSiteSettings & REXPageEventsSearchSiteRuleOverrides

export interface REXPageEventsSearchConfiguration {
  enabled: boolean,
  debug?: boolean,
  sites?: { [key: string]: REXPageEventsSearchSiteConfiguration },
}

// The measurement settings for one site after defaults, `sites.default` and the site's own entry are merged.
export type SearchSettings = Required<REXPageEventsSearchSiteSettings>

// A label class added to candidate blocks, and the column those blocks are in.
export interface BlockLabel {
  name: string,
  class_name: string,
  column: string,
}

export interface BlockType {
  name: string,
  has?: string,
  has_all?: string[],
  is?: string,
  // A jQuery selector matched against the block's first heading only, so rex-core's pseudo-selectors
  // (such as :trimmedTextEquals) can match its text. Requires injectREXSelectors().
  first_heading?: string,
  // The same kind of selector, matched against every heading in the block.
  any_heading?: string,
}

export interface FieldRule {
  // A jQuery selector, so rex-core's pseudo-selectors can be used.
  selector: string,
  attribute?: string,
  // When false the field is recorded as null.
  enabled?: boolean,
}

// How a site's results page is divided into blocks and how each block is typed.
export interface BlockRules {
  block_labels: BlockLabel[],
  types: BlockType[],
  fields: Record<string, FieldRule>,
  fields_for_types: string[],
  button_text_types?: string[],
  flags: Record<string, string>,
  heading_selector: string,
  result_selector?: string,
  ad_selector?: string,
  listing_rules?: Record<string, ListingRule>,
}

// How a place block's listings are read. An `item` that starts with `:scope` is the block itself when the block matches it.
export interface ListingRule {
  item: string,
  name: string,
  page_name?: string,
  sponsored: string,
  domain_attribute?: string,
}

export interface Listing {
  position: number,
  name: string | null,
  sponsored: boolean,
  domain?: string | null,
}

export interface ListingClicked {
  position: number,
  name: string | null,
  domain: string | null,
}

// The parts of a site that configuration can override.
export interface SiteRules {
  host: string,
  path: string,
  query_parameter: string,
  recorded_url_parameters: string[],
  block_rules: BlockRules,
  panel: PanelRule,
  link_texts: LinkTexts,
}

// The texts that give a link its role, each a list of whole link texts.
export interface LinkTexts {
  website: string[],
  schedule: string[],
  directions: string[],
  call: string[],
}

// A label on a panel that sits outside every block, and the block type its clicks count for when no block was clicked before.
export interface PanelRule {
  class_name: string,
  block_type: string,
}

export type LinkRole = 'main' | 'website' | 'directions' | 'call' | 'schedule' | 'search' | 'sitelink' | 'other'

// Where the block rules in use came from: the site's configuration entry, or the site's own defaults.
export type BlockRulesSource = 'configured' | 'default'
