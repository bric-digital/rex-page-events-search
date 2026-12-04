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
