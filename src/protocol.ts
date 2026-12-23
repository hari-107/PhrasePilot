export type Settings = { enabled: boolean, learning: boolean, inline: boolean }
export type Entry = { text: string, count: number, time: number, saved: boolean }
export type SiteAccess = { sites: string[], allSiteGrants: string[], excludedSites: string[] }
export type Summary = SiteAccess & { settings: Settings, entries: Entry[] }
export type Prediction = { words: string[], inline: boolean }
export type Typing = { op: 'predict', before: string } | { op: 'learn', words: string[] }
type SummaryRequest = { op: 'summary' | 'refresh' } | { op: 'site-exception', origin: string, excluded: boolean }
export type Request = Typing | SummaryRequest | { op: 'status' | 'clear' | 'site-exceptions' } |
  { op: 'change', key: keyof Settings, value: boolean } | { op: 'save' | 'forget', text: string }
export type Send = <T>(request: Request) => Promise<T>

export function pattern(url?: string) {
  if (!url || !/^https?:\/\//.test(url)) return ''
  const { protocol, hostname } = new URL(url)
  return protocol + '//' + hostname + '/*'
}

// Match search hosts specifically, so mail and document editors on sibling hosts still work.
export function isSearchSite(url?: string) {
  if (!url || !/^https?:\/\//.test(url)) return false
  const host = new URL(url).hostname.replace(/\.$/, '').replace(/^www\./, '')
  return /^(?:(?:images|encrypted|search)\.)?google\.(?:(?:com|co)\.)?[a-z]{2,3}$/.test(host) ||
    /^(?:[a-z]+\.)?search\.yahoo\./.test(host) ||
    /^(?:[a-z]+\.)?(?:bing\.com|duckduckgo\.com|startpage\.com|ecosia\.org|qwant\.com|baidu\.com|yandex\.(?:ru|com))$/.test(host) ||
    ['search.brave.com', 'kagi.com', 'search.aol.com'].includes(host)
}

export const allWebOrigins = ['https://*/*', 'http://*/*']

export function grantedSites(origins: string[] = []) {
  return {
    sites: origins.filter(o => /^https?:\/\/[^*/]+\/\*$/.test(o)),
    allSiteGrants: origins.filter(o => allWebOrigins.includes(o) || o === '*://*/*')
  }
}

export function hasWideAccess({allSiteGrants}: SiteAccess, origin: string) {
  return !!origin && allSiteGrants.some(grant => grant === '*://*/*' || origin.startsWith(grant.split('://')[0] + '://'))
}

export function hasSiteAccess(access: SiteAccess, origin: string) {
  return !access.excludedSites.includes(origin) &&
    (access.sites.includes(origin) || hasWideAccess(access, origin))
}

export const send: Send = async <T>(request: Request) => {
  const result = await chrome.runtime.sendMessage<T | { error:string }>(request)
  if (typeof result === 'object' && result && 'error' in result) throw new Error(result.error)
  return result as T
}

// An unpacked extension's popup can update before its running worker does.
export async function getSummary(message: SummaryRequest, request: Send = send) {
  const reply = await request<Partial<Summary>>(message)
  if (!reply?.settings || !Array.isArray(reply.entries)) {
    throw Error('Reload PhrasePilot on the extensions page, then reopen the popup.')
  }
  const needsReload = !Array.isArray(reply.allSiteGrants) && !Array.isArray(reply.excludedSites)
  const grants = Array.isArray(reply.sites) && Array.isArray(reply.allSiteGrants)
    ? { sites: reply.sites, allSiteGrants: reply.allSiteGrants }
    : grantedSites((await chrome.permissions.getAll()).origins)
  return {
    settings: reply.settings,
    entries: reply.entries,
    sites: grants.sites,
    allSiteGrants: needsReload ? [] : grants.allSiteGrants,
    excludedSites: Array.isArray(reply.excludedSites) ? reply.excludedSites : [],
    needsReload
  }
}
