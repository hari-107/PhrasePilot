import { createService } from './store'
import { grantedSites, hasSiteAccess, isSearchSite, pattern, type Request, type SiteAccess, type Summary } from './protocol'

const dispatch = createService()
const id = 'kanga'
let access: SiteAccess = { sites: [], allSiteGrants: [], excludedSites: [] }

async function syncSites() {
  const [{ origins = [] }, excludedSites] = await Promise.all([
    chrome.permissions.getAll(),
    dispatch({op:'site-exceptions'}) as Promise<string[]>
  ])
  const {sites, allSiteGrants} = grantedSites(origins)
  access = { sites, allSiteGrants, excludedSites }
  const matches = [...sites, ...allSiteGrants].sort()
  const excludeMatches = [...excludedSites].sort()
  const registered = (await chrome.scripting.getRegisteredContentScripts()).find(s => s.id === id)
  if (!registered && matches.length) {
    await chrome.scripting.registerContentScripts([{ id, matches, excludeMatches, js: ['content.js'] }])
  } else if (registered && !matches.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [id] })
  } else if (registered && (registered.matches.join() !== matches.join() ||
      (registered.excludeMatches ?? []).join() !== excludeMatches.join())) {
    await chrome.scripting.updateContentScripts([{ id, matches, excludeMatches }])
  }
}
let ready = syncSites()
function refresh(beforeSync?: () => Promise<unknown>) {
  ready = ready.catch(() => {}).then(async () => {
    await beforeSync?.()
    await syncSites()
  })
}
async function notifyTabs() {
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id !== undefined) void chrome.tabs.sendMessage(tab.id, {op:'status'}).catch(() => {})
  }
}
chrome.permissions.onAdded.addListener(() => { refresh() })
chrome.permissions.onRemoved.addListener(() => { refresh(); void notifyTabs().catch(() => {}) })
chrome.runtime.onInstalled.addListener(({reason}) => {
  if (reason === 'install') void chrome.runtime.openOptionsPage()
})

async function handle(request: Request, sender: Sender) {
  const internal = sender.url?.startsWith('chrome-extension://' + chrome.runtime.id + '/')
  if (!internal && request.op !== 'status' && request.op !== 'predict' && request.op !== 'learn') throw Error('Unavailable')
  if (request.op === 'refresh') refresh()
  if (request.op === 'site-exception') refresh(() => dispatch(request))
  await ready
  if (!internal && (isSearchSite(sender.url) || !hasSiteAccess(access, pattern(sender.url)))) {
    return { enabled:false, learning:false, words: [], inline: false }
  }
  if (request.op === 'change' || request.op === 'refresh' || request.op === 'site-exception') {
    void notifyTabs().catch(() => {})
  }
  if (request.op === 'summary' || request.op === 'refresh' || request.op === 'site-exception') {
    return { ...await dispatch({op:'summary'}) as Summary, ...access }
  }
  const result = await dispatch(request)
  return result ?? true
}

chrome.runtime.onMessage.addListener((request, sender, respond) => {
  handle(request, sender).then(respond, error => respond({ error: error.message }))
  return true
})
