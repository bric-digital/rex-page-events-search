import $ from 'jquery'

import { LINK_SELECTOR, type BlockRules, type BlockType, type FieldRule, type Listing, type ListingClicked, type ListingRule } from './types.mjs'

const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'LINK', 'META', 'TEMPLATE'])

export interface FoundBlock {
  element: Element
  column: string
  type: string
  fields: Record<string, string | null>
  flags: Record<string, boolean>
  listings: Listing[] | null
}

interface Candidate {
  element: Element
  column: string
}

export function findBlocks(doc: Document, rules: BlockRules): FoundBlock[] {
  const candidates: Candidate[] = []

  for (const label of rules.block_labels) {
    for (const element of Array.from(doc.getElementsByClassName(label.class_name))) {
      candidates.push({ element, column: label.column })
    }
  }

  return splitGroups(outermost(candidates), rules)
    .filter(({ element }) => hasContent(element))
    .map((candidate) => describe(candidate, rules))
}

// A block nested inside another block is part of the outer block.
function outermost(candidates: Candidate[]): Candidate[] {
  return candidates.filter(({ element }) => {
    const insideAnother = candidates.some((other) => other.element !== element && other.element.contains(element))

    return insideAnother === false
  })
}

function splitGroups(candidates: Candidate[], rules: BlockRules): Candidate[] {
  const { result_selector: resultSelector, ad_selector: adSelector } = rules
  const selector = [resultSelector, adSelector].filter((part) => part !== undefined).join(', ')

  if (selector === '') {
    return candidates
  }

  return candidates.flatMap((candidate) => {
    if (candidate.element.matches(selector)) {
      return [candidate]
    }

    const results = outermostResults(candidate.element, selector).filter(hasContent)
    const holdsAd = adSelector !== undefined && results.some((result) => result.matches(adSelector))

    if (results.length < 2 && holdsAd === false) {
      return [candidate]
    }

    const pieces = piecesOf(candidate.element, results)

    if (pieces.length < 2) {
      return [candidate]
    }

    return pieces.map((element) => ({ element, column: candidate.column }))
  })
}

// Each result, and each part beside the results that holds a link, in page order.
function piecesOf(element: Element, results: Element[]): Element[] {
  return Array.from(element.children).flatMap((child) => {
    if (results.includes(child)) {
      return [child]
    }

    if (results.some((result) => child.contains(result))) {
      return piecesOf(child, results)
    }

    if (child.matches(LINK_SELECTOR) || child.querySelector(LINK_SELECTOR) !== null) {
      return [child]
    }

    return []
  })
}

function outermostResults(block: Element, resultSelector: string): Element[] {
  const matches = Array.from(block.querySelectorAll(resultSelector))

  return matches.filter((element) => matches.some((other) => other !== element && other.contains(element)) === false)
}

function describe({ element, column }: Candidate, rules: BlockRules): FoundBlock {
  const type = rules.types.find((rule) => matchesType(element, rule, rules.heading_selector))?.name ?? 'unknown'
  const wantsFields = rules.fields_for_types.includes(type)
  const fields: Record<string, string | null> = {}
  const flags: Record<string, boolean> = {}

  for (const [name, rule] of Object.entries(rules.fields)) {
    fields[name] = wantsFields && rule.enabled !== false ? readField(element, rule) : null
  }

  for (const [name, selector] of Object.entries(rules.flags)) {
    flags[name] = element.matches(selector) || element.querySelector(selector) !== null
  }

  const listingRule = rules.listing_rules?.[type]
  const listings = listingRule === undefined ? null : readListings(element, listingRule)

  return { element, column, type, fields, flags, listings }
}

function readListings(block: Element, rule: ListingRule): Listing[] {
  return listingElements(block, rule).map((listing, index) => ({
    position: index + 1,
    name: listingName(listing, rule),
    sponsored: listing.matches(rule.sponsored) || listing.querySelector(rule.sponsored) !== null,
    ...(rule.domain_attribute === undefined ? {} : { domain: listingDomain(listing, rule) }),
  }))
}

// The block's listings in page order: outermost `item` matches that hold text.
export function listingElements(block: Element, rule: ListingRule): Element[] {
  if (rule.item.startsWith(':scope')) {
    return block.matches(rule.item) ? [block] : []
  }

  const matches = Array.from(block.querySelectorAll(rule.item))

  return matches
    .filter((element) => matches.some((other) => other !== element && other.contains(element)) === false)
    .filter((element) => firstTextLine(element) !== null)
}

// The listing that holds the target, with its 1-based place among the block's listings; null outside every listing.
export function listingAt(target: Element, block: Element, rule: ListingRule): ListingClicked | null {
  const listings = listingElements(block, rule)
  const index = listings.findIndex((listing) => listing.contains(target))

  if (index === -1) {
    return null
  }

  return { position: index + 1, name: listingName(listings[index], rule), domain: listingDomain(listings[index], rule) }
}

function listingDomain(listing: Element, rule: ListingRule): string | null {
  return rule.domain_attribute === undefined ? null : listing.getAttribute(rule.domain_attribute)
}

function listingName(listing: Element, rule: ListingRule): string | null {
  const ownName = selectedText(listing, rule.name)

  if (ownName !== '') {
    return ownName
  }

  const pageName = selectedText(listing.ownerDocument, rule.page_name ?? '')

  if (pageName !== '') {
    return pageName
  }

  return firstTextLine(listing)
}

function selectedText(scope: ParentNode, selector: string): string {
  const selected = selector === '' ? null : scope.querySelector(selector)

  if (selected === null) {
    return ''
  }

  return textOutsideDialogs(selected)
}

// The element's text, leaving out every dialog inside it.
export function textOutsideDialogs(element: Element): string {
  const copy = element.cloneNode(true) as Element

  for (const dialog of Array.from(copy.querySelectorAll('[role="dialog"]'))) {
    dialog.remove()
  }

  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function firstTextLine(element: Element): string | null {
  const text = element instanceof HTMLElement ? element.innerText : (element.textContent ?? '')

  return text.split('\n').map((line) => line.trim()).find((line) => line !== '') ?? null
}

// `has_all` must hold if given; of `has`, `is`, `first_heading` and `any_heading`, any one given condition is enough.
function matchesType(element: Element, rule: BlockType, headingSelector: string): boolean {
  if (rule.has_all !== undefined) {
    const hasAll = rule.has_all.every((selector) => element.querySelector(selector) !== null)

    if (hasAll === false) {
      return false
    }
  }

  const conditions: boolean[] = []

  if (rule.has !== undefined) {
    conditions.push(element.querySelector(rule.has) !== null)
  }

  if (rule.is !== undefined) {
    conditions.push(element.matches(rule.is))
  }

  if (rule.first_heading !== undefined) {
    const heading = element.querySelector(headingSelector)

    conditions.push(heading !== null && $(heading).is(rule.first_heading))
  }

  if (rule.any_heading !== undefined) {
    conditions.push($(element).find(headingSelector).is(rule.any_heading))
  }

  if (conditions.length === 0) {
    return rule.has_all !== undefined
  }

  return conditions.includes(true)
}

// Field selectors may use rex-core's pseudo-selectors (injectREXSelectors), so they go through jQuery.
function readField(element: Element, rule: FieldRule): string | null {
  const target = $(element).find(rule.selector).get(0)

  if (target === undefined) {
    return null
  }

  const value = rule.attribute === undefined ? target.textContent : target.getAttribute(rule.attribute)

  if (value === null) {
    return null
  }

  return collapseWhitespace(value)
}

export function hasContent(element: Element): boolean {
  if (IGNORED_TAGS.has(element.tagName)) {
    return false
  }

  if (element.querySelector('img') !== null) {
    return true
  }

  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (IGNORED_TAGS.has(node.parentElement?.tagName ?? '') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.nodeValue ?? '').trim() !== '') {
      return true
    }
  }

  return false
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}
