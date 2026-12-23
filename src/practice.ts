import { attach } from './typing'
import { getSummary, hasSiteAccess, send, type Entry, type Send, type Summary } from './protocol'
import { createService } from './store'

const standalone = location.protocol !== 'chrome-extension:'
const request = standalone ? createService() as Send : send
const get = <T extends HTMLElement = HTMLElement>(id:string) => document.getElementById(id) as T
const editor = get<HTMLTextAreaElement>('editor')
const showSample = attach(request, editor)
const alert = document.querySelector<HTMLElement>('[role=alert]')!
const phrase = get<HTMLInputElement>('phrase')
const filter = get<HTMLInputElement>('filter')
let summary: Summary
let limit = 50
function report(error: Error) {
  alert.textContent = error.message
  alert.hidden = false
  alert.scrollIntoView({block:'nearest'})
}
function sample(text: string) {
  editor.value = text
  editor.focus()
  editor.setSelectionRange(text.length, text.length)
  if (text) void showSample()
}
for (const button of document.querySelectorAll<HTMLButtonElement>('.samples button')) {
  button.onclick = () => sample(button.textContent!)
}
get('clear').onclick = () => sample('')
if (standalone) get('install').textContent = 'Standalone preview · Your practice data here is separate from the installed extension.'
function row(text: string, label: string, action: () => Promise<void>, detail?: string) {
  const line = document.createElement('div')
  line.className = 'row'
  const title = document.createElement('span')
  title.textContent = text
  if (detail) {
    const note = document.createElement('small')
    note.textContent = detail
    title.append(note)
  }
  const button = document.createElement('button')
  button.textContent = label
  button.setAttribute('aria-label', label + ' ' + text)
  button.onclick = () => action().then(render).catch(report)
  line.append(title,button)
  return line
}
function list(id:string, rows:HTMLElement[], fallback:string) {
  const empty = document.createElement('p')
  empty.className = 'empty'
  empty.textContent = fallback
  get(id).replaceChildren(...(rows.length ? rows : [empty]))
}
function dictionary() {
  const saved = summary.entries.filter(e => e.saved)
  const learned = summary.entries.filter(e => !e.saved)
  const matches = learned.filter(e => e.text.toLowerCase().includes(filter.value.trim().toLowerCase()))
    .sort((a,b) => b.count - a.count || b.time - a.time)
  const item = (e:Entry) => row(e.text, 'Remove', () => request<void>({op:'forget',text:e.text}),
    e.saved ? undefined : e.count + (e.count === 1 ? ' use' : ' uses'))
  get('saved-count').textContent = String(saved.length)
  list('saved', saved.map(item), 'No saved phrases yet.')
  list('learned', matches.slice(0,limit).map(item), learned.length ? 'No matching entries.' : 'No learned words yet.')
  get('more').hidden = matches.length <= limit
  get<HTMLButtonElement>('erase').disabled = !learned.length
}

async function render() {
  alert.hidden = true
  summary = await getSummary({ op:'summary' }, request)
  const tab = ['#settings','#dictionary'].includes(location.hash) ? location.hash : '#practice'
  for (const link of document.querySelectorAll<HTMLAnchorElement>('nav a')) {
    const selected = link.hash === tab
    if (selected) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
    get(link.hash.slice(1)).hidden = !selected
  }
  const { enabled, learning } = summary.settings
  get('learn-state').textContent = !enabled ? 'PhrasePilot is paused' : learning ? 'Teach PhrasePilot a phrase' : 'Learning is paused'
  get('explanation').textContent = !enabled ? 'Turn on PhrasePilot in Settings to see completions.' :
    learning ? 'Type “meet at the library” twice, ending each with a space. Clear the pad and type “meet at” again to see your suggestion. Practice uses your personal dictionary.' :
    'Use existing suggestions without adding new words. You can turn learning back on in Settings.'
  if (tab === '#dictionary') dictionary()
  if (tab === '#settings') {
    for (const key of ['enabled','learning','inline'] as const) {
      const control = get<HTMLInputElement>(key)
      control.checked = summary.settings[key]
      control.onchange = () => request({ op:'change',key,value:control.checked }).then(render).catch(report)
    }
    const sites = summary.allSiteGrants.length
      ? [row('All-site access', 'Disable', async () => {
        await chrome.permissions.remove({origins:summary.allSiteGrants})
        await request({op:'refresh'})
      })]
      : summary.sites.filter(site => hasSiteAccess(summary, site)).map(site => row(new URL(site).hostname, 'Disable', async () => {
        await chrome.permissions.remove({ origins:[site] })
        await request({op:'refresh'})
      }))
    const exclusions = summary.excludedSites.map(site => row(new URL(site).hostname, 'Remove exception', async () => {
      await request({op:'site-exception', origin:site, excluded:false})
    }, 'Suggestions blocked'))
    list('sites', [...sites, ...exclusions], 'No websites enabled.')
  }
}

get('more').onclick = () => { limit += 50; dictionary() }
filter.oninput = () => { limit = 50; dictionary() }
get('add').onsubmit = event => {
  event.preventDefault()
  request({op:'save',text:phrase.value}).then(() => {
    phrase.value = ''
    phrase.focus()
    return render()
  }).catch(report)
}
get('erase').onclick = () => {
  if (confirm('Delete all learned words and phrases? Manually saved phrases will stay.')) {
    request({op:'clear'}).then(render).catch(report)
  }
}
window.addEventListener('hashchange', () => { render().catch(report) })
window.addEventListener('focus', () => { render().catch(report) })
render().catch(report)
