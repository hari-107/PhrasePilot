declare module '*.txt' { const content: string; export default content }
type Tab = { id?: number, url?: string }
type Sender = { tab?: Tab, url?: string, frameId?: number }
type Origins = { origins: string[] }
type RegisteredScript = { id: string, matches: string[], excludeMatches?: string[], js?: string[] }
type ChromeEvent<T> = { addListener(fn: T): void }
declare const chrome: {
  runtime: {
    id: string
    onMessage: ChromeEvent<(message: import('./protocol').Request, sender: Sender, respond: (result: unknown) => void) => boolean | void>
    onInstalled: ChromeEvent<(details: { reason: string }) => void>
    sendMessage<T>(message: import('./protocol').Request): Promise<T>
    openOptionsPage(): Promise<void>
    reload(): void
  }
  tabs: {
    sendMessage(tabId: number, request: import('./protocol').Request): Promise<unknown>
    query(query: { active?: boolean, currentWindow?: boolean }): Promise<Tab[]>
  }
  permissions: {
    getAll(): Promise<Partial<Origins>>
    request(p: Origins): Promise<boolean>
    remove(p: Origins): Promise<boolean>
    onAdded: ChromeEvent<() => void>
    onRemoved: ChromeEvent<() => void>
  }
  scripting: {
    getRegisteredContentScripts(): Promise<RegisteredScript[]>
    registerContentScripts(scripts: RegisteredScript[]): Promise<void>
    updateContentScripts(scripts: RegisteredScript[]): Promise<void>
    unregisterContentScripts(filter: { ids:string[] }):Promise<void>
    executeScript(options:{ target:{tabId:number}, files:string[] }): Promise<unknown>
  }
}
