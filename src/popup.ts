import { allWebOrigins, getSummary, hasSiteAccess, hasWideAccess, isSearchSite, send, pattern } from './protocol'

const access = document.querySelector<HTMLButtonElement>('#access')!
const allAccess = document.querySelector<HTMLButtonElement>('#all-access')!
const status = document.querySelector<HTMLElement>('#status')!
const alert = document.querySelector<HTMLElement>('[role=alert]')!
function report(error: Error) {
  alert.hidden = false
  alert.textContent = error.message
}

async function start() {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true})
  const origin = pattern(tab?.url)
  const searchSite = isSearchSite(tab?.url)
  const permissions = { origins:[origin] }
  let summary = await getSummary({op:'summary'})
  function render() {
    const enabled = hasSiteAccess(summary, origin)
    document.querySelector('#host')!.textContent = origin ? new URL(origin).hostname : 'This page'
    status.textContent = !origin ? 'Open a regular web page to enable PhrasePilot.' :
      searchSite ? 'Suggestions and learning are off on search sites.' :
      !summary.settings.enabled ? 'PhrasePilot is paused everywhere.' :
      enabled ? 'Suggestions are on for this site.' : 'Allow PhrasePilot to suggest words here.'
    access.hidden = searchSite
    access.disabled = !origin || searchSite
    access.textContent = enabled ? 'Disable on this site' : 'Enable on this site'
    access.classList.toggle('secondary', enabled)
    allAccess.disabled = false
    allAccess.textContent = summary.needsReload ? 'Reload PhrasePilot to finish updating' :
      summary.allSiteGrants.length ? 'Disable all-site access' : 'Enable on all sites'
    for (const key of ['enabled','learning','inline'] as const) {
      const input = document.querySelector<HTMLInputElement>('#'+key)!
      input.checked = summary.settings[key]
      input.onchange = async () => {
        try {
          await send({op:'change', key, value:input.checked})
          summary.settings[key] = input.checked
        } catch (e) { report(e as Error) }
        render()
      }
    }
  }
  async function changeAccess(update: () => Promise<typeof summary | undefined>) {
    access.disabled = true
    allAccess.disabled = true
    alert.hidden = true
    try {
      const previouslyEnabled = hasSiteAccess(summary, origin)
      const updated = await update()
      if (!updated) return
      summary = updated
      if (!searchSite && !previouslyEnabled && hasSiteAccess(summary, origin) && tab?.id !== undefined) {
        await chrome.scripting.executeScript({target:{tabId:tab.id}, files:['content.js']})
      }
    } catch (e) { report(e as Error) }
    finally { render() }
  }
  access.onclick = () => changeAccess(async () => {
    const enabling = !hasSiteAccess(summary, origin)
    if (hasWideAccess(summary, origin)) {
      return getSummary({op:'site-exception', origin, excluded:!enabling})
    }
    const changed = enabling ? await chrome.permissions.request(permissions) : await chrome.permissions.remove(permissions)
    if (!changed) return
    if (enabling && summary.excludedSites.includes(origin)) {
      return getSummary({op:'site-exception', origin, excluded:false})
    }
    return getSummary({op:'refresh'})
  })
  allAccess.onclick = () => changeAccess(async () => {
    if (summary.needsReload) {
      chrome.runtime.reload()
      return
    }
    const changed = summary.allSiteGrants.length
      ? await chrome.permissions.remove({origins:summary.allSiteGrants})
      : await chrome.permissions.request({origins:allWebOrigins})
    if (changed) return getSummary({op:'refresh'})
  })
  render()
}
document.querySelector<HTMLButtonElement>('#open')!.onclick = () => chrome.runtime.openOptionsPage()
start().catch(report)
