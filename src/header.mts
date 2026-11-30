const HEADER_SAMPLE_POINTS = [0.1, 0.5, 0.9]
const OVERLAY_MIN_SHARE = 0.5
const HEADER_MIN_WIDTH_SHARE = 0.5

// The height of whatever is pinned across the top of the viewport. Needs no knowledge of the page's markup.
export function measureStickyHeader(win: Window): number {
  const doc = win.document
  const width = doc.documentElement.clientWidth
  let bottom = 0

  for (const share of HEADER_SAMPLE_POINTS) {
    for (const element of doc.elementsFromPoint(Math.floor(width * share), 1)) {
      const pinned = pinnedAncestor(element, win)

      if (pinned === null) {
        continue
      }

      const rect = pinned.getBoundingClientRect()

      if (rect.width < width * HEADER_MIN_WIDTH_SHARE) {
        continue
      }

      if (rect.bottom < win.innerHeight * OVERLAY_MIN_SHARE) {
        bottom = Math.max(bottom, rect.bottom)
      }
    }
  }

  return Math.round(bottom)
}

function pinnedAncestor(element: Element, win: Window): Element | null {
  for (let node: Element | null = element; node !== null && node !== win.document.documentElement; node = node.parentElement) {
    const { position } = win.getComputedStyle(node)

    if (position === 'fixed' || position === 'sticky') {
      return node
    }
  }

  return null
}
