import { defaults, Engine } from './engine'
import type { Entry, Request, Settings } from './protocol'

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('kanga', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('entries')
      request.result.createObjectStore('settings')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function createService() {
  const db = database()
  let settings: Settings
  let engine: Engine
  let excludedSites: string[]
  async function restore() {
    const tx = (await db).transaction(['entries','settings'])
    const [entries, prefs, exclusions] = await Promise.all([
      read<Entry[]>(tx.objectStore('entries').getAll()),
      read<Settings | undefined>(tx.objectStore('settings').get('preferences')),
      read<string[] | undefined>(tx.objectStore('settings').get('excludedSites'))
    ])
    settings = { ...defaults, ...prefs }
    engine = new Engine(entries)
    excludedSites = exclusions ?? []
  }
  async function persist(old: Map<string,Entry>) {
    const tx = (await db).transaction(['entries','settings'], 'readwrite')
    const store = tx.objectStore('entries')
    // Entries are immutable. Write just the updated words, even for a large dictionary.
    for (const [id, entry] of engine.entries) if (old.get(id) !== entry) store.put(entry,id)
    for (const id of old.keys()) if (!engine.entries.has(id)) store.delete(id)
    tx.objectStore('settings').put(settings, 'preferences')
    tx.objectStore('settings').put(excludedSites, 'excludedSites')
    return new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  }

  async function handle(request: Request) {
    switch (request.op) {
      case 'predict':
        return { words: settings.enabled ? engine.predict(request.before) : [], inline: settings.inline }
      case 'status': return { enabled: settings.enabled, learning: settings.learning }
      case 'site-exceptions': return excludedSites
      case 'summary': case 'refresh':
        return { settings: { ...settings }, entries: [...engine.entries.values()], sites: [], allSiteGrants: [], excludedSites }
    }
    const old = new Map(engine.entries)
    switch (request.op) {
      case 'learn':
        if (!settings.enabled || !settings.learning) return
        engine.learn(request.words)
        break
      case 'change': settings[request.key] = request.value; break
      case 'site-exception':
        excludedSites = request.excluded
          ? [...new Set([...excludedSites, request.origin])]
          : excludedSites.filter(origin => origin !== request.origin)
        break
      case 'save': engine.save(request.text); break
      case 'forget': engine.entries.delete(request.text.toLowerCase()); break
      case 'clear':
        for (const [id, entry] of engine.entries) if (!entry.saved) engine.entries.delete(id)
        break
    }
    try { await persist(old) }
    catch (error) { await restore(); throw error }
  }
  // A single worker owns the model and serializes edits from all tabs.
  let ready = restore()
  return function dispatch(request: Request) {
    const result = ready.then(() => handle(request))
    ready = result.then(() => {}, () => {})
    return result
  }
}
