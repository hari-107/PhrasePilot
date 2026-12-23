export const plain = (el: HTMLElement): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement

// Normalize field metadata like user_name, userName and "User name" alike.
function normalize(text: string) {
  return text.replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

const login = /\b(?:log ?in\w*|sign ?in|sign ?up|register|registration|authenticate|authentication|auth|credentials?|oauth|sso|mfa|2fa|pass ?(?:word|wd|code|phrase|key)\w*|pwd|captcha|verification|one ?time|t?otp\d*|pin\d*|security (?:code|answer|question))\b/
const secrets = /\b(?:api ?key|access ?key|private ?key|public ?key|secret\w*|\w*token|seed phrase|recovery (?:key|code|phrase)|backup code|mnemonic|ssh key|bearer)\b/
const financial = /\b(?:check ?out|billing|payment|credit|debit|card|cardnumber|cardholder|ccnum|cvc2?|cvv2?|expiry|expiration|iban|routing|bank|account|upi|ifsc|swift|ssn|social security|tax id)\b/
const identity = /\b(?:user ?(?:name|id|handle)\w*|identifier\w*|screen ?name|phone|mobile|address|postal|zip ?code|birth|dob|passport|aadhaar|recipients?|bcc|cc|mail ?to)\b/
const search = /\b(?:search\w*|query|keywords?|lookup|filter)\b/
const excludedContainers = [
  '[data-kanga-ignore]', '[inert]', '[aria-disabled="true"]', '[aria-readonly="true"]',
  'search', '[role="search"]', '[role="searchbox"]', '[role="combobox"]',
  '[aria-autocomplete="list"]', '[aria-autocomplete="both"]', '[enterkeyhint="search" i]',
  '.search', '.search-box', '.search-bar', '#search', '.recipients'
].join(',')

function blockedForm(el: HTMLElement) {
  const form = (plain(el) && el.form) || el.closest('form,[role="form"]')
  if (!form) return false
  if (form.querySelector('input[type="password" i], [autocomplete*="password" i], [autocomplete*="cc-" i], [autocomplete~="one-time-code" i]')) return true
  const description = normalize(['id','name','class','action','aria-label']
    .map(attr => form.getAttribute(attr)).join(' '))
  return login.test(description) || search.test(description) || financial.test(description)
}

function fieldHints(el: HTMLElement) {
  const hints = ['id','name','placeholder','aria-label','title','data-placeholder','data-testid']
    .map(attr => el.getAttribute(attr))
  if (plain(el)) {
    for (const label of el.labels ?? []) hints.push(label.textContent)
  }
  for (const id of el.getAttribute('aria-labelledby')?.split(/\s+/) ?? []) {
    hints.push(document.getElementById(id)?.textContent ?? null)
  }
  return hints.filter((hint): hint is string => !!hint)
    .map(hint => hint.includes('@') ? 'email' : normalize(hint))
}

function blockedHint(hint: string) {
  // Check each attribute separately so a subject placeholder cannot override a login name.
  if (login.test(hint) || secrets.test(hint) || financial.test(hint) || identity.test(hint) || search.test(hint)) return true
  if (/^(?:(?:send |reply )?(?:to|from)(?: field| input| box)?|sender|user|usr|uid|uname|handle|pass|q|s|find|code|pan|mail|mail id)$/.test(hint)) return true
  const withoutWritingLabel = hint.replace(/\be ?mail ?(?:subject(?:box|line)?|body|content|message)\b/g, '')
  return /\b(?:e ?mail\w*|mail address)\b/.test(withoutWritingLabel)
}

// Run before reading the value or selection, for both predictions and learning.
export function allowed(el: HTMLElement) {
  if (el instanceof HTMLInputElement && (el.type !== 'text' || el.hasAttribute('list'))) return false
  if (plain(el) ? el.readOnly || el.disabled : !el.isContentEditable) return false
  if (el.closest(excludedContainers)) return false
  if (/^(?:login|signin|auth|accounts)\./i.test(location.hostname) ||
      /\/(?:log-?in|sign-?in|sign-?up|register|checkout|reset-password|forgot-password)(?:\/|$)/i.test(location.pathname)) return false
  if (el.inputMode && el.inputMode !== 'text') return false
  const autocomplete = el.getAttribute('autocomplete')?.trim().toLowerCase()
  if (autocomplete && autocomplete !== 'on' && autocomplete !== 'off') return false
  if (blockedForm(el)) return false
  const hints = fieldHints(el)
  if (hints.some(blockedHint)) return false
  const classes = normalize(el.className)
  if (blockedHint(classes)) return false
  const mask = getComputedStyle(el).getPropertyValue('-webkit-text-security')
  return !['disc','circle','square'].includes(mask)
}
