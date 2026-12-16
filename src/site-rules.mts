import $ from 'jquery'

import { type BlockLabel, type BlockLabelOverride, type BlockType, type FieldOverride, type FieldRule, type FlagOverride, type LinkTexts, type ListingRule, type PanelRule, type REXPageEventsSearchSiteRuleOverrides, type SiteRules } from './types.mjs'

const RULE_KEYS = ['block_types', 'fields', 'flags', 'block_labels', 'panel', 'host', 'path', 'query_parameter', 'recorded_url_parameters', 'link_texts', 'result_selector', 'ad_selector', 'fields_for_types', 'button_text_types', 'listing_rules']
const BLOCK_TYPE_KEYS = ['name', 'has', 'has_all', 'is', 'first_heading', 'any_heading']
const FIELD_KEYS = ['selector', 'attribute', 'enabled']
const FLAG_KEYS = ['selector']
const LABEL_KEYS = ['class_name', 'column', 'enabled']
const PANEL_KEYS = ['class_name', 'block_type']
const LINK_TEXT_KEYS: (keyof LinkTexts)[] = ['website', 'schedule', 'directions', 'call']
const PROBE_TEXT = 'probe text'

export function warnIgnored(message: string): void {
  console.warn(`[rex-page-events-search] ${message}`)
}

export function hasRuleOverrides(entry: REXPageEventsSearchSiteRuleOverrides | undefined): boolean {
  if (entry === undefined) {
    return false
  }

  return RULE_KEYS.some((key) => key in entry)
}

export function warnAboutDefaultRules(entry: REXPageEventsSearchSiteRuleOverrides | undefined): void {
  if (entry === undefined) {
    return
  }

  for (const key of RULE_KEYS) {
    if (key in entry) {
      warnIgnored(`sites.default.${key} is ignored: rule overrides are read only from a site's own entry`)
    }
  }
}

// A site's rules with the usable overrides from its configuration entry applied.
export function configuredSiteRules(defaults: SiteRules, entry: REXPageEventsSearchSiteRuleOverrides): Promise<SiteRules> {
  return new Promise((resolve) => {
    const queryParameter = configuredText('query_parameter', defaults.query_parameter, entry.query_parameter, isNonEmptyString)

    resolve({
      host: configuredText('host', defaults.host, entry.host, isHost).toLowerCase(),
      path: configuredText('path', defaults.path, entry.path, isPath),
      query_parameter: queryParameter,
      recorded_url_parameters: configuredUrlParameters(defaults, queryParameter, entry.recorded_url_parameters),
      block_rules: {
        ...defaults.block_rules,
        types: configuredBlockTypes(defaults.block_rules.types, entry.block_types),
        fields: configuredFields(defaults.block_rules.fields, entry.fields),
        flags: configuredFlags(defaults.block_rules.flags, entry.flags),
        block_labels: configuredBlockLabels(defaults.block_rules.block_labels, entry.block_labels),
        result_selector: configuredSelector('result_selector', defaults.block_rules.result_selector, entry.result_selector),
        ad_selector: configuredSelector('ad_selector', defaults.block_rules.ad_selector, entry.ad_selector),
        fields_for_types: configuredTypeNames('fields_for_types', defaults.block_rules.fields_for_types, entry.fields_for_types),
        button_text_types: configuredTypeNames('button_text_types', defaults.block_rules.button_text_types ?? [], entry.button_text_types),
        listing_rules: configuredListingRules(defaults.block_rules.listing_rules ?? {}, entry.listing_rules),
      },
      panel: configuredPanel(defaults.panel, entry.panel),
      link_texts: configuredLinkTexts(defaults.link_texts, entry.link_texts),
    })
  })
}

// Listing rules can be set for any block type: null removes a default, an object replaces it.
function configuredListingRules(defaults: Record<string, ListingRule>, configured: unknown): Record<string, ListingRule> {
  if (configured === undefined) {
    return defaults
  }

  if (isRecord(configured) === false) {
    warnIgnored('listing_rules is ignored: it maps block types to listing rules')

    return defaults
  }

  const rules = { ...defaults }

  for (const [blockType, rule] of Object.entries(configured)) {
    if (rule === null) {
      delete rules[blockType]
    } else if (isUsableListingRule(rule)) {
      rules[blockType] = rule
    } else {
      warnIgnored(`listing_rules.${blockType} is ignored and its default kept: it takes item, name, sponsored and an optional page_name, each a working CSS selector (name and page_name may be empty), and an optional domain_attribute`)
    }
  }

  return rules
}

function isUsableListingRule(rule: unknown): rule is ListingRule {
  if (isRecord(rule) === false) {
    return false
  }

  return hasOnlyKeys(rule, ['item', 'name', 'page_name', 'sponsored', 'domain_attribute'])
    && isUsableNativeSelector(rule.item)
    && (rule.name === '' || isUsableNativeSelector(rule.name))
    && (rule.page_name === undefined || rule.page_name === '' || isUsableNativeSelector(rule.page_name))
    && isUsableNativeSelector(rule.sponsored)
    && (rule.domain_attribute === undefined || isNonEmptyString(rule.domain_attribute))
}

function configuredBlockTypes(defaults: BlockType[], configured: unknown): BlockType[] {
  if (configured === undefined) {
    return defaults
  }

  if (Array.isArray(configured) === false || configured.every(isUsableBlockType) === false) {
    warnIgnored('block_types is ignored and the default block types are used: every item needs a name, and every selector must work in its engine')

    return defaults
  }

  return configured
}

// Fields can change how an existing field is read, never add one.
function configuredFields(defaults: Record<string, FieldRule>, configured: unknown): Record<string, FieldRule> {
  if (configured === undefined) {
    return defaults
  }

  if (isRecord(configured) === false) {
    warnIgnored('fields is ignored: it maps field names to overrides')

    return defaults
  }

  const fields = { ...defaults }

  for (const [name, override] of Object.entries(configured)) {
    if (defaults[name] === undefined) {
      warnIgnored(`fields.${name} is ignored: configuration can change how a recorded field is read, not add one`)
    } else if (isUsableFieldOverride(override) === false) {
      warnIgnored(`fields.${name} is ignored and its default kept: it takes selector (a jQuery selector), attribute and enabled`)
    } else {
      fields[name] = { ...defaults[name], ...override }
    }
  }

  return fields
}

// Flags can change the selector of an existing flag, never add one.
function configuredFlags(defaults: Record<string, string>, configured: unknown): Record<string, string> {
  if (configured === undefined) {
    return defaults
  }

  if (isRecord(configured) === false) {
    warnIgnored('flags is ignored: it maps flag names to overrides')

    return defaults
  }

  const flags = { ...defaults }

  for (const [name, override] of Object.entries(configured)) {
    if (defaults[name] === undefined) {
      warnIgnored(`flags.${name} is ignored: configuration can change how a recorded flag is read, not add one`)
    } else if (isUsableFlagOverride(override) === false) {
      warnIgnored(`flags.${name} is ignored and its default kept: it takes selector (a CSS selector)`)
    } else {
      flags[name] = override.selector ?? defaults[name]
    }
  }

  return flags
}

function configuredText(key: string, defaultValue: string, configured: unknown, isUsable: (value: unknown) => boolean): string {
  if (configured === undefined) {
    return defaultValue
  }

  if (typeof configured !== 'string' || isUsable(configured) === false) {
    warnIgnored(`${key} is ignored and its default kept: ${JSON.stringify(configured)} is not usable`)

    return defaultValue
  }

  return configured
}

function configuredSelector(key: string, defaultValue: string | undefined, configured: unknown): string | undefined {
  if (configured === undefined) {
    return defaultValue
  }

  if (isUsableNativeSelector(configured) === false) {
    warnIgnored(`${key} is ignored and its default kept: it takes a CSS selector`)

    return defaultValue
  }

  return configured as string
}

function configuredTypeNames(key: string, defaults: string[], configured: unknown): string[] {
  if (configured === undefined) {
    return defaults
  }

  if (isTextList(configured) === false) {
    warnIgnored(`${key} is ignored and its default kept: it is a list of block type names`)

    return defaults
  }

  return configured
}

// The kept parameters can only shrink. The configured query parameter takes the default query parameter's place.
function configuredUrlParameters(defaults: SiteRules, queryParameter: string, configured: unknown): string[] {
  const allowed = defaults.recorded_url_parameters.map((name) => (name === defaults.query_parameter ? queryParameter : name))

  if (configured === undefined) {
    return allowed
  }

  if (isTextList(configured) === false) {
    warnIgnored('recorded_url_parameters is ignored and its default kept: it is a list of parameter names')

    return allowed
  }

  for (const name of configured) {
    if (allowed.includes(name) === false) {
      warnIgnored(`recorded_url_parameters: ${name} is ignored: configuration can only remove parameters from the default list`)
    }
  }

  return allowed.filter((name) => name === queryParameter || configured.includes(name))
}

function configuredLinkTexts(defaults: LinkTexts, configured: unknown): LinkTexts {
  if (configured === undefined) {
    return defaults
  }

  if (isRecord(configured) === false) {
    warnIgnored('link_texts is ignored: it maps website, schedule, directions and call to lists of texts')

    return defaults
  }

  for (const key of Object.keys(configured)) {
    if ((LINK_TEXT_KEYS as readonly string[]).includes(key) === false) {
      warnIgnored(`link_texts.${key} is ignored: the link texts are ${LINK_TEXT_KEYS.join(', ')}`)
    }
  }

  const texts = { ...defaults }

  for (const key of LINK_TEXT_KEYS) {
    const list = configured[key]

    if (list === undefined) {
      continue
    }

    if (isTextList(list) && list.length > 0) {
      texts[key] = list
    } else {
      warnIgnored(`link_texts.${key} is ignored and its default kept: it is a list of texts`)
    }
  }

  return texts
}

// Labels are keyed by name: an override replaces parts of a label, a new name adds one, and enabled false removes one.
function configuredBlockLabels(defaults: BlockLabel[], configured: unknown): BlockLabel[] {
  if (configured === undefined) {
    return defaults
  }

  if (isRecord(configured) === false) {
    warnIgnored('block_labels is ignored: it maps label names to overrides')

    return defaults
  }

  let labels = [...defaults]

  for (const [name, override] of Object.entries(configured)) {
    const existing = labels.find((label) => label.name === name)

    if (isUsableLabelOverride(override, existing === undefined) === false) {
      warnIgnored(`block_labels.${name} is ignored and its default kept: it takes class_name and column (non-empty, without spaces) and enabled`)
    } else if (override.enabled === false) {
      labels = labels.filter((label) => label.name !== name)
    } else if (existing === undefined) {
      labels.push({ name, class_name: override.class_name ?? '', column: override.column ?? '' })
    } else {
      labels = labels.map((label) => (label.name === name ? { ...label, ...labelParts(override) } : label))
    }
  }

  return labels
}

function labelParts(override: BlockLabelOverride): Partial<BlockLabel> {
  const parts: Partial<BlockLabel> = {}

  if (override.class_name !== undefined) {
    parts.class_name = override.class_name
  }

  if (override.column !== undefined) {
    parts.column = override.column
  }

  return parts
}

function configuredPanel(defaults: PanelRule, configured: unknown): PanelRule {
  if (configured === undefined) {
    return defaults
  }

  if (isUsablePanelOverride(configured) === false) {
    warnIgnored('panel is ignored and its default kept: it takes class_name (non-empty, without spaces) and block_type')

    return defaults
  }

  return { ...defaults, ...configured }
}

function isUsablePanelOverride(override: unknown): override is Partial<PanelRule> {
  return isRecord(override)
    && hasOnlyKeys(override, PANEL_KEYS)
    && isAbsentOr(override.class_name, isClassName)
    && isAbsentOr(override.block_type, isNonEmptyString)
}

function isUsableLabelOverride(override: unknown, isNew: boolean): override is BlockLabelOverride {
  if (isRecord(override) === false || hasOnlyKeys(override, LABEL_KEYS) === false || isAbsentOr(override.enabled, isBoolean) === false) {
    return false
  }

  if (override.enabled === false) {
    return true
  }

  if (isNew) {
    return isClassName(override.class_name) && isClassName(override.column)
  }

  return isAbsentOr(override.class_name, isClassName) && isAbsentOr(override.column, isClassName)
}

function isUsableFieldOverride(override: unknown): override is FieldOverride {
  return isRecord(override)
    && hasOnlyKeys(override, FIELD_KEYS)
    && isAbsentOr(override.selector, isUsableJquerySelector)
    && isAbsentOr(override.attribute, isNonEmptyString)
    && isAbsentOr(override.enabled, isBoolean)
}

function isUsableFlagOverride(override: unknown): override is FlagOverride {
  return isRecord(override)
    && hasOnlyKeys(override, FLAG_KEYS)
    && isAbsentOr(override.selector, isUsableNativeSelector)
}

function isUsableBlockType(item: unknown): boolean {
  if (isRecord(item) === false || hasOnlyKeys(item, BLOCK_TYPE_KEYS) === false) {
    return false
  }

  if (typeof item.name !== 'string' || item.name === '') {
    return false
  }

  const hasAll = item.has_all === undefined || (Array.isArray(item.has_all) && item.has_all.every(isUsableNativeSelector))

  return hasAll
    && isAbsentOr(item.has, isUsableNativeSelector)
    && isAbsentOr(item.is, isUsableNativeSelector)
    && isAbsentOr(item.first_heading, isUsableJquerySelector)
    && isAbsentOr(item.any_heading, isUsableJquerySelector)
}

function isAbsentOr(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value)
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key))
}

function isNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString)
}

function isHost(value: unknown): boolean {
  return typeof value === 'string' && /^[^\s/]+$/.test(value)
}

function isPath(value: unknown): boolean {
  return typeof value === 'string' && /^\/\S*$/.test(value)
}

function isClassName(value: unknown): boolean {
  return typeof value === 'string' && /^\S+$/.test(value)
}

function isBoolean(value: unknown): boolean {
  return typeof value === 'boolean'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && Array.isArray(value) === false
}

// A small element with text, on which a selector is run once to find whether its engine accepts it.
function probe(): HTMLElement {
  const element = document.createElement('div')

  element.innerHTML = `<h3>${PROBE_TEXT}</h3><a href="#probe"><span>${PROBE_TEXT}</span></a>`

  return element
}

function isUsableNativeSelector(selector: unknown): boolean {
  if (typeof selector !== 'string' || selector.trim() === '') {
    return false
  }

  const element = probe()

  try {
    element.querySelector(selector)
    element.matches(selector)

    return true
  } catch {
    return false
  }
}

function isUsableJquerySelector(selector: unknown): boolean {
  if (typeof selector !== 'string' || selector.trim() === '') {
    return false
  }

  const element = probe()

  try {
    $(element).find(selector)
    $(element).is(selector)

    return true
  } catch {
    return false
  }
}
