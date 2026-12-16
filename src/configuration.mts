import { type SearchSite } from './search-site.mjs'
import { type REXPageEventsSearchConfiguration, type REXPageEventsSearchSiteConfiguration, type SearchSettings } from './types.mjs'

export const CONFIGURATION_KEY = 'page_events_search'

const SETTINGS_DEFAULTS: SearchSettings = {
  visibility_step: 0.02,
  coalesce_ms: 250,
  record_clicks: true,
  compensate_sticky_header: true,
  unclaimed_block_types: [],
  query_check_ms: 500,
  block_check_ms: 250,
  geometry_step_px: 10,
}

// The module's section of the configuration, or null when it is missing or the module is off.
export function readConfiguration(all: Record<string, unknown> | undefined): REXPageEventsSearchConfiguration | null {
  const section = all?.[CONFIGURATION_KEY] as REXPageEventsSearchConfiguration | undefined

  if (section === undefined || section.enabled !== true) {
    return null
  }

  return section
}

const SETTING_CHECKS: { [key in keyof SearchSettings]: (value: unknown) => boolean } = {
  visibility_step: (value) => isNumber(value) && value > 0 && value <= 1,
  coalesce_ms: (value) => isNumber(value) && value >= 0,
  record_clicks: isBoolean,
  compensate_sticky_header: isBoolean,
  unclaimed_block_types: isStringArray,
  query_check_ms: (value) => isNumber(value) && value > 0,
  block_check_ms: (value) => isNumber(value) && value >= 0,
  geometry_step_px: (value) => isNumber(value) && value >= 0,
}

// Defaults first, then `sites.default`, then the site's own entry.
export function settingsForSite(configuration: REXPageEventsSearchConfiguration, site: SearchSite): SearchSettings {
  const settings: SearchSettings = { ...SETTINGS_DEFAULTS }

  applySiteEntry(settings, configuration.sites?.['default'], 'default')
  applySiteEntry(settings, configuration.sites?.[site.identifier()], site.identifier())

  return settings
}

function applySiteEntry(settings: SearchSettings, entry: REXPageEventsSearchSiteConfiguration | undefined, entryName: string): void {
  if (entry === undefined) {
    return
  }

  for (const key of Object.keys(SETTING_CHECKS) as (keyof SearchSettings)[]) {
    const value = entry[key]

    if (value === undefined) {
      continue
    }

    if (SETTING_CHECKS[key](value) === false) {
      console.warn(`[rex-page-events-search] sites.${entryName}.${key} is unusable and is ignored; the default is kept`)

      continue
    }

    Object.assign(settings, { [key]: value })
  }
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

const SITE_DETAILS = {
  visibility_step: 'Number, optional. Visibility is reported at every multiple of this share. Default 0.02.',
  coalesce_ms: 'Number, optional. Visibility changes for one block within this window become one record. Default 250.',
  record_clicks: 'Boolean, optional. Record every click on the results page, with on_link. When false, clicks are neither recorded nor claimed. Default true.',
  compensate_sticky_header: 'Boolean, optional. Exclude a fixed or sticky header from the visible area. Default true.',
  unclaimed_block_types: 'Array of strings, optional. Clicks on links in blocks of these types are not claimed. Default [].',
  query_check_ms: 'Number, optional. Milliseconds between checks for a new search in the same tab. Default 500.',
  block_check_ms: 'Number, optional. After the page changes, its blocks are checked again within this many milliseconds. Default 250.',
  geometry_step_px: 'Number, optional. A block whose box moves or changes size by at least this many pixels is recorded again as resized. Default 10.',
}

const LISTING_RULE_DETAILS = {
  item: 'String. A CSS selector for one listing inside the block, such as a place in a local pack. One that starts with :scope is the block itself when the block matches it. A configured rule replaces the default for its block type, null removes it, and any block type can be given one. Read only from a site\'s own entry.',
  name: 'String. A CSS selector for the name inside a listing; empty means the first line of the listing\'s text.',
  page_name: 'String, optional. A CSS selector read from the whole page when name finds no text in the listing, such as a place\'s title above a panel; empty or absent means none.',
  sponsored: 'String. A CSS selector; the listing is sponsored when it, or an element inside it, matches it.',
}

const FIELD_DETAILS = {
  selector: 'String, optional. A jQuery selector for the element inside the block that holds the value.',
  enabled: 'Boolean, optional. When false the field is recorded as null. Default true.',
}

const LINK_FIELD_DETAILS = {
  ...FIELD_DETAILS,
  attribute: 'String, optional. The attribute that holds the value. Without one, the element\'s text is read.',
}

const LABEL_DETAILS = {
  class_name: 'String, optional. The label class the host\'s rules add to candidate blocks.',
  column: 'String, optional. The column recorded for blocks with this label.',
  enabled: 'Boolean, optional. When false the label is not used. Default true.',
}

const LINK_TEXT_DETAIL = 'Array of strings, optional. Whole link texts that give a link this role. A configured list replaces the default list.'

const RULE_DETAILS = {
  host: 'String, optional. The host of the site\'s results pages. Default www.google.com.',
  path: 'String, optional. The path of the site\'s results pages. Default /search.',
  query_parameter: 'String, optional. The address parameter that holds the query. Default q.',
  recorded_url_parameters: 'Array of strings, optional. The address parameters kept in search_url: some or all of the default list, never others. The query parameter is always kept. Default ["q", "udm", "tbm", "start"].',
  link_texts: {
    website: LINK_TEXT_DETAIL,
    schedule: LINK_TEXT_DETAIL,
    directions: LINK_TEXT_DETAIL,
    call: LINK_TEXT_DETAIL,
  },
  block_types: 'Array, optional. The block types in the order they are tried; the first match types a block. Each item has a name and any of has, has_all and is (CSS selectors) and first_heading and any_heading (jQuery selectors on headings). A configured list replaces the default list whole. Read only from a site\'s own entry. Default: the site\'s block types, listed in config.sample.json.',
  result_selector: 'String, optional. A CSS selector for one result. A labeled block that holds two or more results is recorded as one block per result. Read only from a site\'s own entry. Default [data-rpos]:not(#rhs *), [data-text-ad].',
  ad_selector: 'String, optional. A CSS selector for one unit of the site\'s ad area, such as a text ad or a carousel. It is a block of its own when the labeled block holds anything else with a link. Read only from a site\'s own entry. Default [role="region"][aria-label="Ads"] [data-text-ad], [role="region"][aria-label="Ads"] > [data-hb].',
  fields_for_types: 'Array of strings, optional. The block types whose fields are read; other types record their fields as null. A configured list replaces the default list. Read only from a site\'s own entry. Default ["organic", "ad"].',
  button_text_types: 'Array of strings, optional. The block types where a click on a button that is not a link records the button\'s text as button_text. A configured list replaces the default list. Read only from a site\'s own entry. Default ["ai_overview"].',
  fields: {
    link: LINK_FIELD_DETAILS,
    title: FIELD_DETAILS,
    citation: FIELD_DETAILS,
    site_name: FIELD_DETAILS,
    snippet: FIELD_DETAILS,
  },
  flags: {
    contains_ads: { selector: 'String, optional. A CSS selector; the flag is true when the block, or an element inside it, matches it.' },
  },
  block_labels: {
    top: LABEL_DETAILS,
    main: LABEL_DETAILS,
    right: LABEL_DETAILS,
  },
  listing_rules: {
    ad: {
      ...LISTING_RULE_DETAILS,
      domain_attribute: 'String, optional. The attribute of a listing that holds its advertiser\'s domain. Without it, listings have no domain.',
    },
    local_pack: LISTING_RULE_DETAILS,
    hotel_pack: LISTING_RULE_DETAILS,
    business_panel: LISTING_RULE_DETAILS,
    knowledge_panel: LISTING_RULE_DETAILS,
    ai_overview: LISTING_RULE_DETAILS,
  },
  panel: {
    class_name: 'String, optional. The label class the host\'s rules add to a panel outside every block. Default rex-serp-local-panel.',
    block_type: 'String, optional. The block type a click in the panel counts for when no block was clicked before it. Default local_pack.',
  },
}

export const CONFIGURATION_DETAILS = {
  [CONFIGURATION_KEY]: {
    enabled: 'Boolean. When false the module records nothing. Default false.',
    debug: 'Boolean, optional. Log the module\'s configuration to the console. Default false.',
    sites: {
      default: SITE_DETAILS,
      '<site identifier, e.g. google>': { ...SITE_DETAILS, ...RULE_DETAILS },
    },
  },
}
