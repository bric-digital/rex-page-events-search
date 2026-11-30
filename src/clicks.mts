import { clickIdFor } from '@bric/rex-page-events/browser'

const SECONDARY_BUTTON = 2

export interface BlockClick {
  clickId: string
  origin: Element | null
  onLink: boolean
  target: Element | null
}

// Reports every click on the page, including right clicks and middle-button clicks that open a link in a new tab.
export function watchClicks(onClick: (click: BlockClick) => void, doc: Document): void {
  const report = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null
    const link = target?.closest('a[href]')

    onClick({
      clickId: clickIdFor(event),
      origin: target ?? parentOf(event.target),
      onLink: link !== null && link !== undefined,
      target,
    })
  }

  doc.addEventListener('click', report, true)
  doc.addEventListener('contextmenu', report, true)
  doc.addEventListener('auxclick', (event) => {
    if (event.button !== SECONDARY_BUTTON) {
      report(event)
    }
  }, true)
}

function parentOf(node: EventTarget | null): Element | null {
  return node instanceof Node ? node.parentElement : null
}
