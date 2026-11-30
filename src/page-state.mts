export type PageState = 'hidden' | 'visible' | 'blur' | 'focus'

export function currentPageState(doc: Document): 'hidden' | 'visible' {
  return doc.visibilityState === 'hidden' ? 'hidden' : 'visible'
}

export function watchPageState(onState: (state: PageState) => void, win: Window): void {
  win.document.addEventListener('visibilitychange', () => onState(currentPageState(win.document)))
  win.addEventListener('blur', () => onState('blur'))
  win.addEventListener('focus', () => onState('focus'))
}

// A prerendered page (Chrome preloading a likely search) is not tracked until it is actually shown.
export function startWhenShown(start: () => void, doc: Document): void {
  if ((doc as Document & { prerendering?: boolean }).prerendering === true) {
    doc.addEventListener('prerenderingchange', () => start(), { once: true })
  } else {
    start()
  }
}
