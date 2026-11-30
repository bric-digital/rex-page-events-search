export function watchLabelClasses(prefix: string, classNames: string[], onLabelAdded: () => void, doc: Document): void {
  const observer = new MutationObserver((mutations) => {
    if (mutations.some((mutation) => addsLabelClass(mutation, prefix, classNames))) {
      onLabelAdded()
    }
  })

  observer.observe(doc.documentElement, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true })
}

function addsLabelClass(mutation: MutationRecord, prefix: string, classNames: string[]): boolean {
  if ((mutation.target instanceof Element) === false) {
    return false
  }

  const oldClasses = (mutation.oldValue ?? '').split(/\s+/)
  const classes = Array.from(mutation.target.classList)
  const isLabel = (name: string) => name.startsWith(prefix) || classNames.includes(name)

  return classes.some((name) => isLabel(name) && oldClasses.includes(name) === false)
}
