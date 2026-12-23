import vocabulary from './vocabulary.txt'
import starters from './starters.txt'
import type { Entry, Settings } from './protocol'

const dictionary = vocabulary.trim().split('\n')
const phrases = starters.trim().split('\n')
const word = /^[a-zA-Z]+(?:'[a-zA-Z]+)*$/
const key = (s: string) => s.toLowerCase()
const maxLearned = 5000
export const defaults: Settings = { enabled: true, learning: true, inline: true }

// Keep only contiguous English words. Discard any fragment attached to an
// address, URL, identifier or number, including the part after its punctuation.
export function context(before: string) {
  const parts = before.slice(-200).split(/\s+/).slice(-9)
  const prefix = parts.pop() || ''
  if (prefix && !/^[a-z]+(?:'[a-z]*)*$/i.test(prefix)) return null
  const previous: string[] = []
  for (const part of parts.reverse()) {
    if (!word.test(part)) break
    previous.unshift(key(part))
  }
  return { prefix, previous }
}

export class Engine {
  entries = new Map<string, Entry>()
  constructor(entries: Entry[] = []) {
    for (const entry of entries) this.entries.set(key(entry.text), entry)
  }

  save(input: string) {
    const text = input.trim().replace(/\s+/g, ' ')
    if (!text || text.length > 100 || !/^[a-z]/i.test(text))
      throw Error('Start with a letter and use up to 100 characters.')
    if (this.entries.get(key(text))?.saved) throw Error('That phrase is already saved.')
    if ([...this.entries.values()].filter(e => e.saved).length >= 500) throw Error('Remove a saved phrase to add another.')
    this.entries.set(key(text), { text, saved: true, time: Date.now(), count: 0 })
  }

  learn(words: string[]) {
    const now = Date.now()
    // Each boundary commits one word and the phrases ending in that word.
    for (let i = words.length - 1; i >= Math.max(0, words.length - 8); i--) {
      if (!word.test(words[i]) || words[i].length > 26 || /[a-z][A-Z]/.test(words[i])) break
      const text = words.slice(i).join(' ')
      if (text.length < 2 || text.length > 90) continue
      const id = key(text)
      const old = this.entries.get(id)
      if (!old?.saved) this.entries.set(id, { text, count: (old?.count || 0) + 1, time: now, saved: false })
    }
    if (this.entries.size > maxLearned) {
      const learned = [...this.entries.values()].filter(e => !e.saved)
      if (learned.length > maxLearned) {
        learned.sort((a,b) => a.count - b.count || a.time - b.time)
        for (const e of learned.slice(0, 300)) this.entries.delete(key(e.text))
      }
    }
  }

  predict(before: string) {
    const current = context(before)
    if (!current) return []
    const { prefix, previous } = current
    if (!prefix && !previous.length) return []
    const start = key(prefix)
    const scores = new Map<string, {text:string, score:number}>()
    function add(text: string, score: number) {
      const id = key(text)
      if (!id.startsWith(start) || id === start) return
      if (prefix && (prefix.length > 1 && prefix.toUpperCase() === prefix)) text = text.toUpperCase()
      else if (/^[A-Z]/.test(prefix)) text = prefix[0] + text.slice(1)
      else if (prefix) text = prefix + text.slice(prefix.length)
      if ((scores.get(id)?.score ?? -Infinity) < score) scores.set(id, { text, score })
    }

    if (start) dictionary.forEach((text, index) => {
      if (key(text).startsWith(start)) add(text, 10 - Math.log2(index+1))
    })

    // Match the longest suffix of the current sentence to a phrase prefix.
    function match(text: string, base: number, generic = false) {
      const parts = text.split(' ')
      let n = Math.min(previous.length, parts.length - 1)
      while (n && previous.slice(-n).join(' ') !== key(parts.slice(0, n).join(' '))) n--
      if (!n && (start.length < 2 || (generic && start.length < 3))) return
      const score = base + n * 36
      const rest = parts.slice(n)
      add(rest.join(' '), score)
      if (rest.length > 1 && n) add(rest[0], score - 3)
    }

    phrases.forEach((text, i) => match(text, (previous.length ? 7 : 3) - i/50, true))
    const now = Date.now()
    for (const entry of this.entries.values()) {
      if (!entry.saved && entry.count < 2) continue
      const ageDays = Math.max(0, now - entry.time) / 86_400_000
      const score = entry.saved ? 75 : 24 + Math.log2(entry.count) * 5 + 6/(1+ageDays)
      match(entry.text, score + 4 * entry.text.split(' ').length)
    }
    return [...scores.values()].sort((a,b) => b.score - a.score).slice(0,3).map(item => item.text)
  }
}
