import { allowed, plain } from './fields'
import type { Prediction, Send } from './protocol'

type Field = HTMLElement
type Snapshot = { before: string, after: string, range?: Range }

function snapshot(el: Field): Snapshot | undefined {
  if (document.activeElement !== el || !allowed(el)) return
  if (plain(el)) {
    const pos = el.selectionStart
    if (pos === null || pos !== el.selectionEnd) return
    return { before: el.value.slice(0, pos), after: el.value.slice(pos) }
  }
  const selection = getSelection()
  if (!selection?.isCollapsed || !selection.rangeCount || !el.contains(selection.anchorNode)) return
  const range = selection.getRangeAt(0).cloneRange()
  const block = range.startContainer.parentElement?.closest('p,li,div,pre,blockquote')
  const contents = document.createRange()
  contents.selectNodeContents(block && el.contains(block) ? block : el)
  const tail = contents.cloneRange()
  contents.setEnd(range.startContainer, range.startOffset)
  tail.setStart(range.endContainer, range.endOffset)
  return { before: contents.toString().replace(/\u00a0/g, ' '), after: tail.toString(), range }
}

function overlay() {
  const host = document.createElement('div')
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;'
  const shadow = host.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `<style>
    :host {color-scheme:light}
    * {box-sizing:border-box}
    aside {position:absolute;display:flex;align-items:center;max-width:calc(100vw - 16px);padding:4px;gap:2px;
      background:white;border:1px solid #dce0eb;box-shadow:0 4px 14px #1329551f,0 1px 3px #13295512;
      border-radius:12px;pointer-events:auto;font:500 14px/20px system-ui,sans-serif;direction:ltr}
    button {border:none;min-width:0;max-width:256px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
      cursor:pointer;font:inherit;border-radius:8px;background:transparent;padding:6px 10px;color:#3d455e}
    button:hover {background:#f3f5fa}
    button[aria-selected=true] {background:#eaf0ff;color:#194dcc}
    kbd {font:500 11px system-ui;color:#586584;border:1px solid #dce1ec;border-radius:5px;padding:1px 5px;margin:0 5px}
    span {position:absolute;white-space:pre;overflow:hidden;opacity:.47;pointer-events:none}
    div {visibility:hidden;position:absolute;overflow:hidden;pointer-events:none}
    [hidden]{display:none}
  </style><div></div><span aria-hidden="true" hidden></span><aside role="listbox" aria-label="PhrasePilot suggestions" hidden></aside>`
  const mirror = shadow.querySelector('div')!
  const ghost = shadow.querySelector('span')!
  const bar = shadow.querySelector('aside')!

  function draw(el: Field, snap: Snapshot, prediction: Prediction, index: number, accept: (i:number)=>void) {
    const style = getComputedStyle(el)
    if (style.direction === 'rtl') return
    if (!host.isConnected) document.documentElement.append(host)
    const box = el.getBoundingClientRect()
    let x: number, y: number
    const height = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.25
    if (snap.range) {
      const rect = snap.range.getBoundingClientRect()
      if (!rect.height) return
      x = rect.left
      y = rect.top + (rect.height - height)/2
    } else {
      for (const property of ['font','letter-spacing','word-spacing','line-height','text-align','text-indent','text-transform','tab-size','padding','border','word-break']) {
        mirror.style.setProperty(property, style.getPropertyValue(property))
      }
      mirror.style.width = el.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) + 'px'
      mirror.style.whiteSpace = el instanceof HTMLInputElement ? 'pre' : 'pre-wrap'
      mirror.style.overflowWrap = 'break-word'
      const marker = document.createElement('i')
      marker.textContent = snap.after || '\u200b'
      marker.style.font = 'inherit'
      mirror.replaceChildren(snap.before, marker)
      const rect = marker.getClientRects()[0] || marker.getBoundingClientRect()
      const origin = mirror.getBoundingClientRect()
      x = box.left + rect.left - origin.left - el.scrollLeft
      y = el instanceof HTMLInputElement ? box.top + (box.height - height)/2
        : box.top + rect.top - origin.top + (rect.height - height)/2 - el.scrollTop
      mirror.replaceChildren()
    }
    if (x < box.left - 1 || x > box.right + 1 || y < -height || y > innerHeight || y > box.bottom) return
    const buttons = prediction.words.map((text, i) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.tabIndex = -1
      button.setAttribute('role', 'option')
      button.setAttribute('aria-selected', String(i === index))
      button.textContent = button.title = text
      button.onpointerdown = event => { if (event.isTrusted) { event.preventDefault(); accept(i) } }
      return button
    })
    const hint = document.createElement('kbd')
    hint.textContent = 'Tab'
    bar.replaceChildren(...buttons, hint)
    bar.hidden = false
    bar.style.left = '0'
    const left = Math.min(Math.max(8, x - 12), innerWidth - bar.offsetWidth - 8)
    const top = y + height + 7
    bar.style.left = left + 'px'
    bar.style.top = (top + bar.offsetHeight > innerHeight - 8 ? Math.max(4, y - bar.offsetHeight - 7) : top) + 'px'
    ghost.hidden = !prediction.inline || !!snap.after
    if (!ghost.hidden) {
      ghost.textContent = suffix(snap, prediction.words[index])
      Object.assign(ghost.style, { left:x+'px', top:y+'px', lineHeight:height+'px', font:style.font,
        letterSpacing:style.letterSpacing, color:style.color, maxWidth:Math.max(0, box.right - x - 6)+'px' })
      ghost.style.lineHeight = height+'px'
    }
    return true
  }
  return { draw, hide() { bar.hidden = ghost.hidden = true; host.remove() } }
}

function suffix(snap: Snapshot, suggestion: string) {
  return suggestion.slice(snap.before.match(/[A-Za-z']+$/)?.[0].length || 0)
}

// In a message, resume suggestions after an address without sending it as context.
function predictionContext(snap: Snapshot) {
  const before = snap.before.slice(-200)
  const at = before.lastIndexOf('@')
  if (/^\S*@/.test(snap.after)) return ''
  if (at < 0) return before
  const boundary = before.slice(at).search(/\s/)
  return boundary < 0 ? '' : before.slice(at + boundary + 1)
}

export function attach(send: Send, scope?: Field) {
  let enabled = !!scope, learning = !!scope
  const view = overlay()
  let active: Field | undefined, last: Snapshot | undefined
  let prediction: Prediction | undefined
  let index = 0, revision = 0
  let typed = '', previousEnd = '', inserting = false, skipToken = false
  function hide() {
    revision++
    prediction = undefined
    view.hide()
  }
  function reset() {
    hide()
    active = last = undefined
    typed = previousEnd = ''
    skipToken = false
  }
  function valid() {
    if (!active || !last) return false
    const now = snapshot(active)
    return now && now.before === last.before && now.after === last.after &&
      now.range?.startContainer === last.range?.startContainer && now.range?.startOffset === last.range?.startOffset
  }
  function draw() {
    if (!active || !last || !prediction || !view.draw(active,last,prediction,index,accept)) hide()
  }
  function accept(i: number) {
    if (!last || !active || !prediction || !valid()) return reset()
    const text = suffix(last, prediction.words[i])
    const field = active
    hide()
    inserting = true
    try {
      // The native editing command keeps undo history and rich-text formatting.
      if (!document.execCommand?.('insertText', false, text) && plain(field)) {
        field.setRangeText(text, field.selectionStart!, field.selectionEnd!, 'end')
        field.dispatchEvent(new InputEvent('input', { bubbles:true, inputType:'insertText', data:text }))
      }
    } finally { inserting = false; reset() }
  }
  function learn() {
    const words = typed.trim().replace(/\.$/, '').split(/\s+/).slice(-8)
    if (words.at(-1)) void send({ op:'learn', words }).catch(reset)
  }
  async function onInput(event: Event, sample = false) {
    if (inserting || !enabled) return
    hide()
    const el = sample ? scope : event.target
    if (!(event instanceof InputEvent) || (!event.isTrusted && !sample) || event.isComposing ||
        !(el instanceof HTMLElement) || (scope && el !== scope)) return reset()
    const snap = snapshot(el)
    if (!snap || !['insertText','deleteContentBackward','insertLineBreak','insertParagraph'].includes(event.inputType)) return reset()
    const data = (event.data || '').replace(/\u00a0/g, ' ')
    if (el !== active || event.inputType !== 'insertText' || data.length !== 1 ||
        !snap.before.endsWith(previousEnd + data)) {
      typed = ''
      // Never memorize the tail of a pasted or previously existing word.
      skipToken = /\S$/.test(snap.before.slice(0, snap.before.length - data.length))
    }
    if (learning && event.inputType === 'insertText' && data.length === 1) {
      if (/\s/.test(data)) {
        if (!skipToken && typed && !typed.endsWith(' ')) learn()
        typed = skipToken || typed.endsWith('.') ? '' : typed.trimEnd() + ' '
        skipToken = false
      } else if (typed.endsWith('.') || /^\S*@/.test(snap.after)) {
        typed = ''
        skipToken = true
      } else if (!skipToken && data === '.') {
        // Wait for a boundary before learning "first" in first.last@example.org.
        typed += data
      } else if (!skipToken && /[,!?]/.test(data)) {
        if (typed && !typed.endsWith(' ')) learn()
        typed = ''
        skipToken = true
      } else if (!/[a-z']/i.test(data) || /^[a-z]/i.test(snap.after)) {
        typed = ''
        skipToken = true
      } else if (!skipToken) typed = (typed + data).slice(-180)
    }
    previousEnd = snap.before.slice(-60)
    active = el
    last = snap
    const before = predictionContext(snap)
    if (/^[\w']/.test(snap.after) || !before.trim()) return
    const ticket = revision
    try {
      const result = await send<Prediction>({ op:'predict', before })
      if (ticket !== revision || !result.words.length || !valid()) return
      index = 0
      prediction = result
      draw()
    } catch { reset() }
  }
  document.addEventListener('input', onInput, true)
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || !enabled || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Enter') {
      if (active && typed.trim() && !typed.endsWith(' ') && valid()) learn()
      return reset()
    }
    if (!prediction || !valid()) {
      if (['Escape','Tab'].includes(event.key)) reset()
      return
    }
    if (!['Tab','Escape','ArrowDown','ArrowUp'].includes(event.key)) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === 'Tab') accept(index)
    else if (event.key === 'Escape') hide()
    else {
      index = (index + (event.key === 'ArrowDown' ? 1 : -1) + prediction.words.length) % prediction.words.length
      draw()
    }
  }, true)
  document.addEventListener('selectionchange', () => { if (active && !valid()) reset() })
  document.addEventListener('pointerdown', hide)
  document.addEventListener('focusout', reset, true)
  document.addEventListener('compositionstart', reset, true)
  document.addEventListener('scroll', hide, true)
  window.addEventListener('resize', hide)
  window.addEventListener('blur', reset)
  if (!scope) {
    async function check() {
      reset()
      enabled = learning = false
      const status = await send<{enabled:boolean,learning:boolean}>({op:'status'})
      enabled = status.enabled
      learning = status.learning
    }
    chrome.runtime.onMessage.addListener(message => {
      if (message.op === 'status') void check().catch(reset)
    })
    window.addEventListener('pageshow', e => { if (e.persisted) void check().catch(reset) })
    void check().catch(reset)
  }
  return () => onInput(new InputEvent('input', { inputType:'insertText' }), true)
}
