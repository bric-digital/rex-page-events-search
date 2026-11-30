export interface VisibilityChange {
  blockId: string
  fraction: number
  visiblePx: number
}

export interface VisibilityObserver {
  watch(element: Element, blockId: string): void
  unwatch(element: Element): void
  setTopInset(px: number): void
  unwatchAll(): void
}

// Reports how much of each watched element is inside the viewport, below a top inset (the sticky header).
export function createVisibilityObserver(onChange: (change: VisibilityChange) => void, step: number): VisibilityObserver {
  const thresholds = Array.from({ length: Math.round(1 / step) + 1 }, (_, index) => Math.min(1, index * step))
  const blockIdByElement = new Map<Element, string>()
  let topInsetPx = 0
  let observer = newObserver()

  function newObserver(): IntersectionObserver {
    return new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const blockId = blockIdByElement.get(entry.target)

        if (blockId === undefined) {
          continue
        }

        onChange({
          blockId,
          fraction: Math.round(entry.intersectionRatio * 100) / 100,
          visiblePx: Math.round(entry.intersectionRect.height),
        })
      }
    }, { rootMargin: `-${topInsetPx}px 0px 0px 0px`, threshold: thresholds })
  }

  return {
    watch(element, blockId) {
      blockIdByElement.set(element, blockId)
      observer.observe(element)
    },
    unwatch(element) {
      blockIdByElement.delete(element)
      observer.unobserve(element)
    },
    setTopInset(px) {
      if (px === topInsetPx) {
        return
      }

      topInsetPx = px
      observer.disconnect()
      observer = newObserver()

      for (const element of blockIdByElement.keys()) {
        observer.observe(element)
      }
    },
    unwatchAll() {
      observer.disconnect()
      blockIdByElement.clear()
      observer = newObserver()
    },
  }
}
