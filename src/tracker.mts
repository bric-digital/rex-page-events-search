import { listingAt, textOutsideDialogs, type FoundBlock } from './blocks.mjs'
import { claimLinkClick } from './claims.mjs'
import { type BlockClick, watchClicks } from './clicks.mjs'
import { resultDomain } from './domain.mjs'
import { type BlockGeometry, geometryChanged, measureBlock } from './geometry.mjs'
import { type SearchSite } from './search-site.mjs'
import { type BlockRulesSource, type Listing, type ListingClicked, type SearchSettings } from './types.mjs'
import { measureStickyHeader } from './header.mjs'
import { currentPageState, watchPageState } from './page-state.mjs'
import { createVisibilityObserver, type VisibilityChange } from './visibility.mjs'

export const EVENTS = {
  page: 'page-events-search-page',
  block: 'page-events-search-block',
  exposure: 'page-events-search-exposure',
  state: 'page-events-search-state',
  header: 'page-events-search-header',
  click: 'page-events-search-click',
} as const

export const PAGE_VIEW_ID_ATTRIBUTE = 'data-rex-search-page-view-id'
export const PAGE_VIEW_EVENT = 'rex-search-page-view'

export type SendEvent = (name: string, payload: Record<string, unknown>) => Promise<void>

type StartReason = 'load' | 'query_change' | 'bfcache_restore'

interface TrackedBlock {
  blockId: string
  type: string
  column: string
  position: number
  typePosition: number
  fields: Record<string, string | null>
  flags: Record<string, boolean>
  listings: Listing[] | null
  blockRules: BlockRulesSource
  geometry: BlockGeometry
  removed: boolean
}

interface ClickedBlock {
  block: TrackedBlock
  container: Element
  item: ListingClicked | null
  viaPanel: boolean
}

interface LastBlockClick {
  blockId: string
  item: ListingClicked | null
}

interface PageView {
  pageViewId: string
  query: string
  startedAtMs: number
  blocks: Map<Element, TrackedBlock>
  blocksFound: number
}

export function startSearchPageRecording(settings: SearchSettings, site: SearchSite, send: SendEvent, watchLabels: (listener: () => void) => void, win: Window = window): void {
  const doc = win.document
  const retiredElements = new WeakSet<Element>()
  const lastFraction = new Map<string, number>()
  const pendingExposure = new Map<string, VisibilityChange>()
  let view: PageView | null = null
  let headerPx = 0
  let exposureTimer = 0
  let headerFrame = 0
  let blockTimer = 0
  let sawBlockLabels = false
  let lastBlockClick: LastBlockClick | null = null

  const visibility = createVisibilityObserver(queueExposure, settings.visibility_step)
  const blockSizes = new ResizeObserver(onBlockSizes)
  const sizedBlocks = new WeakSet<Element>()

  win.addEventListener('scroll', scheduleHeaderCheck, { passive: true })
  win.addEventListener('resize', scheduleHeaderCheck)
  win.addEventListener('resize', scheduleBlockCheck)
  new MutationObserver(scheduleBlockCheck).observe(doc.documentElement, { childList: true, subtree: true })
  watchLabels(onLabelsAdded)
  win.setInterval(checkForNewQuery, settings.query_check_ms)

  watchPageState((state) => {
    if (state === 'hidden') {
      flushExposure()
    }

    record(EVENTS.state, { state })
  }, win)

  if (settings.record_clicks === true) {
    watchClicks(recordClick, doc)
  }

  win.addEventListener('pagehide', () => {
    endPageView(false)
  })
  win.addEventListener('pageshow', (event) => {
    if ((event as PageTransitionEvent).persisted === true) {
      beginPageView('bfcache_restore')
    }
  })

  beginPageView('load')

  function beginPageView(startReason: StartReason): void {
    endPageView(startReason === 'query_change')

    view = { pageViewId: crypto.randomUUID(), query: site.extractQuery(win.location), startedAtMs: win.performance.now(), blocks: new Map(), blocksFound: 0 }
    sawBlockLabels = false
    lastBlockClick = null

    record(EVENTS.page, {
      phase: 'start',
      start_reason: startReason,
      search_url: searchUrl(),
      viewport_width: win.innerWidth,
      viewport_height: win.innerHeight,
      tab_visible: tabIsVisible(),
      window_focused: doc.hasFocus(),
      page_language: doc.documentElement.getAttribute('lang'),
    })
    announcePageView(view.pageViewId, startReason)
    updateHeader(true)
    refreshBlocks()
  }

  function announcePageView(pageViewId: string, startReason: StartReason): void {
    doc.documentElement.setAttribute(PAGE_VIEW_ID_ATTRIBUTE, pageViewId)
    doc.dispatchEvent(new CustomEvent(PAGE_VIEW_EVENT, { detail: { page_view_id: pageViewId, start_reason: startReason } }))
  }

  function endPageView(retireBlocks: boolean): void {
    if (view === null) {
      return
    }

    doc.documentElement.removeAttribute(PAGE_VIEW_ID_ATTRIBUTE)

    flushExposure()

    for (const [blockId, fraction] of lastFraction) {
      if (fraction > 0) {
        recordExposure(blockId, 0, 0)
      }
    }

    record(EVENTS.page, { phase: 'end' })
    if (sawBlockLabels === false) {
      console.debug('[rex-page-events-search] no block labels in this page view')
    }

    if (retireBlocks === true) {
      for (const element of view.blocks.keys()) {
        retiredElements.add(element)
      }
    }

    visibility.unwatchAll()
    blockSizes.disconnect()
    lastFraction.clear()
    view = null
  }

  function checkForNewQuery(): void {
    if (view !== null && site.extractQuery(win.location) !== view.query) {
      beginPageView('query_change')
    }
  }

  function refreshBlocks(): void {
    if (view === null) {
      return
    }

    noteBlockLabels()

    const current = site.findBlocks(doc).filter((found) => retiredElements.has(found.element) === false)
    const blockRules = site.blockRulesSource()

    markRemovedAndRestored(new Set(current.map((found) => found.element)))

    const countByType = new Map<string, number>()

    current.forEach((found, index) => {
      const typePosition = (countByType.get(found.type) ?? 0) + 1

      countByType.set(found.type, typePosition)
      trackFoundBlock(found, index + 1, typePosition, blockRules)
    })
  }

  function markRemovedAndRestored(present: Set<Element>): void {
    if (view === null) {
      return
    }

    for (const [element, block] of view.blocks) {
      const isPresent = present.has(element)

      if (isPresent === false && block.removed === false) {
        endBlock(element, block)
      } else if (isPresent === true && block.removed === true) {
        block.removed = false
        block.geometry = measureBlock(element)
        visibility.watch(element, block.blockId)
        blockSizes.observe(element)
        record(EVENTS.block, { ...blockPayload(block), change: 'restored' })
      }
    }
  }

  function endBlock(element: Element, block: TrackedBlock): void {
    block.removed = true
    visibility.unwatch(element)
    blockSizes.unobserve(element)
    record(EVENTS.block, { ...blockPayload(block), change: 'removed' })
  }

  function trackFoundBlock(found: FoundBlock, position: number, typePosition: number, blockRules: BlockRulesSource): void {
    if (view === null) {
      return
    }

    const existing = view.blocks.get(found.element)

    if (existing !== undefined && existing.type !== found.type) {
      endBlock(found.element, existing)
    }

    if (existing === undefined || existing.type !== found.type) {
      view.blocksFound += 1

      const block: TrackedBlock = {
        blockId: `b${view.blocksFound}`,
        type: found.type,
        column: found.column,
        position,
        typePosition,
        fields: found.fields,
        flags: found.flags,
        listings: found.listings,
        blockRules,
        geometry: measureBlock(found.element),
        removed: false,
      }

      view.blocks.set(found.element, block)
      visibility.watch(found.element, block.blockId)
      blockSizes.observe(found.element)
      record(EVENTS.block, { ...blockPayload(block), change: 'found' })

      return
    }

    const geometry = measureBlock(found.element)
    const moved = existing.position !== position || existing.typePosition !== typePosition
    const fieldsChanged = JSON.stringify(existing.fields) !== JSON.stringify(found.fields) || JSON.stringify(existing.listings) !== JSON.stringify(found.listings)

    if (moved === false && fieldsChanged === false) {
      recordIfResized(existing, geometry)

      return
    }

    Object.assign(existing, { position, typePosition, fields: found.fields, flags: found.flags, listings: found.listings, blockRules, geometry })
    record(EVENTS.block, { ...blockPayload(existing), change: 'moved' })
  }

  function recordIfResized(block: TrackedBlock, geometry: BlockGeometry): void {
    if (geometryChanged(block.geometry, geometry, settings.geometry_step_px) === false) {
      return
    }

    block.geometry = geometry
    record(EVENTS.block, { ...blockPayload(block), change: 'resized' })
  }

  function blockPayload(block: TrackedBlock): Record<string, unknown> {
    return {
      block_id: block.blockId,
      type: block.type,
      column: block.column,
      position: block.position,
      type_position: block.typePosition,
      block_rules: block.blockRules,
      ...block.geometry,
      ...block.fields,
      domain: resultDomain(block.fields.link ?? null, block.fields.citation ?? null),
      ...block.flags,
      ...(block.listings === null ? {} : { listings: block.listings }),
    }
  }

  function noteBlockLabels(): void {
    if (sawBlockLabels === true) {
      return
    }

    sawBlockLabels = site.blockRules().block_labels.some((label) => doc.getElementsByClassName(label.class_name).length > 0)
  }

  // Visibility changes for one block are coalesced; the latest values win.
  function queueExposure(change: VisibilityChange): void {
    pendingExposure.set(change.blockId, change)

    if (exposureTimer === 0) {
      exposureTimer = win.setTimeout(flushExposure, settings.coalesce_ms)
    }
  }

  function flushExposure(): void {
    win.clearTimeout(exposureTimer)
    exposureTimer = 0

    for (const change of pendingExposure.values()) {
      lastFraction.set(change.blockId, change.fraction)
      recordExposure(change.blockId, change.fraction, change.visiblePx)
    }

    pendingExposure.clear()
  }

  function recordExposure(blockId: string, fraction: number, visiblePx: number): void {
    record(EVENTS.exposure, {
      ...blockReference(blockId),
      fraction,
      visible_px: visiblePx,
      viewport_height: win.innerHeight,
      header_px: headerPx,
      tab_visible: tabIsVisible(),
    })
  }

  // What exposure and click records say about their block, whether or not it is still tracked.
  function blockReference(blockId: string, block: TrackedBlock | undefined = trackedById(blockId)): Record<string, unknown> {
    return {
      block_id: blockId,
      type: block?.type ?? null,
      position: block?.position ?? null,
      link: block?.fields.link ?? null,
    }
  }

  function scheduleHeaderCheck(): void {
    if (headerFrame !== 0) {
      return
    }

    headerFrame = win.requestAnimationFrame(() => {
      headerFrame = 0
      updateHeader(false)
    })
  }

  function updateHeader(force: boolean): void {
    if (settings.compensate_sticky_header === false) {
      return
    }

    const measured = measureStickyHeader(win)

    if (force === false && measured === headerPx) {
      return
    }

    headerPx = measured
    visibility.setTopInset(headerPx)
    record(EVENTS.header, { header_px: headerPx })
  }

  function searchUrl(): string {
    const source = new URL(win.location.href)
    const kept = new URL(`${source.origin}${source.pathname}`)

    for (const name of site.recordedUrlParameters()) {
      const value = source.searchParams.get(name)

      if (value !== null) {
        kept.searchParams.set(name, value)
      }
    }

    return kept.href
  }

  function trackedBlockAt(origin: Element | null): { element: Element, block: TrackedBlock } | null {
    for (let element: Element | null = origin; element !== null; element = element.parentElement) {
      const block = view?.blocks.get(element)

      if (block !== undefined && block.removed === false) {
        return { element, block }
      }
    }

    return null
  }

  function recordClick(click: BlockClick): void {
    const clicked = clickedBlock(click)

    if (clicked === null) {
      record(EVENTS.click, { type: 'none', click_id: click.clickId, on_link: click.onLink })

      return
    }

    claimLinkClick(click, clicked.container, clicked.block.type, settings.unclaimed_block_types)

    if (clicked.viaPanel === false) {
      rememberBlockClick(clicked.block.blockId, clicked.item)
    }

    record(EVENTS.click, { ...blockReference(clicked.block.blockId, clicked.block), click_id: click.clickId, on_link: click.onLink, ...clickParts(click, clicked) })
  }

  // The block a click counts for, and the listing in it. A click in a panel outside every block counts for the latest block clicked, which opened it.
  function clickedBlock(click: BlockClick): ClickedBlock | null {
    const tracked = trackedBlockAt(click.origin)

    if (tracked !== null) {
      const item = click.target === null ? null : listingClicked(click.target, tracked.element, tracked.block.type)

      return { block: tracked.block, container: tracked.element, item, viaPanel: false }
    }

    const panelType = click.target === null ? null : site.panelBlockType(click.target)

    if (panelType === null) {
      return null
    }

    const lastClick = lastBlockClick
    const opener = lastClick === null ? undefined : trackedById(lastClick.blockId)

    if (lastClick !== null && opener !== undefined) {
      return { block: opener, container: doc.documentElement, item: lastClick.item, viaPanel: true }
    }

    const panelBlock = [...(view?.blocks.values() ?? [])].find((block) => block.type === panelType && block.removed === false)

    if (panelBlock === undefined) {
      return null
    }

    return { block: panelBlock, container: doc.documentElement, item: null, viaPanel: true }
  }

  function trackedById(blockId: string): TrackedBlock | undefined {
    if (view === null) {
      return undefined
    }

    return [...view.blocks.values()].find((block) => block.blockId === blockId)
  }

  // The link_role, listing and button text of a click, left out when they do not apply.
  function clickParts(click: BlockClick, clicked: ClickedBlock): Record<string, unknown> {
    if (click.target === null) {
      return {}
    }

    const parts = {
      link_role: site.linkRole(click.target, clicked.container, clicked.block.type),
      item_position: clicked.item?.position ?? null,
      item_name: clicked.item?.name ?? null,
      item_domain: clicked.item?.domain ?? null,
      button_text: buttonText(click, clicked),
    }

    return Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== null))
  }

  // The text of the button a click is on, for a click off every link and every listing, inside a block of a type listed in button_text_types.
  function buttonText(click: BlockClick, clicked: ClickedBlock): string | null {
    const types = site.blockRules().button_text_types ?? []

    if (click.onLink === true || click.target === null || clicked.viaPanel === true || clicked.item !== null) {
      return null
    }

    if (types.includes(clicked.block.type) === false) {
      return null
    }

    const button = click.target.closest('[role="button"]')

    if (button === null || clicked.container.contains(button) === false) {
      return null
    }

    const text = textOutsideDialogs(button)

    return text === '' ? null : text
  }

  function rememberBlockClick(blockId: string, item: ListingClicked | null): void {
    const earlierInSameBlock = lastBlockClick?.blockId === blockId ? lastBlockClick.item : null

    lastBlockClick = { blockId, item: item ?? earlierInSameBlock }
  }

  // The listing a click was in, from the block type's listing rule, or from a registered site's itemPosition when the type has no rule.
  function listingClicked(target: Element, block: Element, blockType: string): ListingClicked | null {
    const rule = site.blockRules().listing_rules?.[blockType]

    if (rule !== undefined) {
      return listingAt(target, block, rule)
    }

    const position = site.itemPosition(target, block, blockType)

    return position === null ? null : { position, name: null, domain: null }
  }

  function record(name: string, payload: Record<string, unknown>): Promise<void> {
    if (view === null) {
      return Promise.resolve()
    }

    return send(name, { page_view_id: view.pageViewId, query: view.query, engine: site.identifier(), elapsed_ms: elapsedMs(), ...payload })
  }

  function elapsedMs(): number {
    if (view === null) {
      return 0
    }

    return Math.round(win.performance.now() - view.startedAtMs)
  }

  function tabIsVisible(): boolean {
    return currentPageState(doc) === 'visible'
  }

  function onLabelsAdded(): void {
    checkForNewQuery()
    refreshBlocks()
  }

  // A ResizeObserver reports each element once when it starts observing it; only later reports are changes.
  function onBlockSizes(entries: ResizeObserverEntry[]): void {
    let changed = false

    for (const entry of entries) {
      if (sizedBlocks.has(entry.target)) {
        changed = true
      } else {
        sizedBlocks.add(entry.target)
      }
    }

    if (changed === true) {
      scheduleBlockCheck()
    }
  }

  function scheduleBlockCheck(): void {
    if (blockTimer !== 0) {
      return
    }

    blockTimer = win.setTimeout(() => {
      blockTimer = 0
      refreshBlocks()
    }, settings.block_check_ms)
  }
}
