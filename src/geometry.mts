export interface BlockGeometry {
  top_px: number | null
  height_px: number
  width_px: number
}

// The block's box as rendered, with its top measured from the top of the document.
export function measureBlock(element: Element): BlockGeometry {
  if (element.getClientRects().length === 0) {
    return { top_px: null, height_px: 0, width_px: 0 }
  }

  const box = element.getBoundingClientRect()
  const scrollY = element.ownerDocument.defaultView?.scrollY ?? 0

  return {
    top_px: Math.round(box.top + scrollY),
    height_px: Math.round(box.height),
    width_px: Math.round(box.width),
  }
}

// True when the top or a size differs by at least stepPx, or the block gained or lost its box.
export function geometryChanged(before: BlockGeometry, after: BlockGeometry, stepPx: number): boolean {
  if (before.top_px === null || after.top_px === null) {
    if (before.top_px !== after.top_px) {
      return true
    }
  } else if (differsBy(before.top_px, after.top_px, stepPx)) {
    return true
  }

  return differsBy(before.height_px, after.height_px, stepPx) || differsBy(before.width_px, after.width_px, stepPx)
}

function differsBy(before: number, after: number, stepPx: number): boolean {
  const difference = Math.abs(after - before)

  return difference > 0 && difference >= stepPx
}
