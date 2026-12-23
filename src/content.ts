import { attach } from './typing'
import { isSearchSite, send } from './protocol'

// A newly granted page can receive both the immediate injection and the registered script.
const world = globalThis as typeof globalThis & { kangaAttached?: boolean }
if (!isSearchSite(location.href) && !world.kangaAttached) {
  world.kangaAttached = true
  attach(send)
}
