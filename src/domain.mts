// A result's domain: from its link when the link names the result's site, otherwise from its displayed address.
// A link to an opaque redirect, such as /goto?..., gives no domain.
export function resultDomain(link: string | null, citation: string | null): string | null {
  return domainOfLink(link) ?? domainOfCitation(citation)
}

function domainOfLink(link: string | null): string | null {
  if (link === null) {
    return null
  }

  const direct = webHost(link)

  if (direct !== null && isGoogleHost(direct) === false) {
    return withoutWww(direct)
  }

  if (link.startsWith('/url?') === false) {
    return null
  }

  const parameters = new URLSearchParams(link.slice('/url?'.length))
  const target = webHost(parameters.get('q') ?? '') ?? webHost(parameters.get('url') ?? '')

  return target === null ? null : withoutWww(target)
}

function domainOfCitation(citation: string | null): string | null {
  if (citation === null) {
    return null
  }

  const address = citation.split(' › ')[0].trim()

  if (address === '') {
    return null
  }

  const host = webHost(/^https?:\/\//i.test(address) ? address : `https://${address}`)

  return host === null ? null : withoutWww(host)
}

// The host of an absolute http or https address, or null.
function webHost(address: string): string | null {
  let url: URL

  try {
    url = new URL(address)
  } catch {
    return null
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null
  }

  return url.hostname.toLowerCase()
}

function isGoogleHost(host: string): boolean {
  return /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)
}

function withoutWww(host: string): string {
  return host.startsWith('www.') ? host.slice('www.'.length) : host
}
