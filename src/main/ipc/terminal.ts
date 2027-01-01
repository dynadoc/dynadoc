import { app, ipcMain, type WebContents } from 'electron'
import { createTerminals } from '../terminal/terminals'
import { loadNodePty } from '../utils/optionalNative'

/** The messages between the terminal panel and the shells. */
export function registerTerminalIpc(): void {
  const terminals = createTerminals(async () => (await loadNodePty()).spawn as any)
  const watched = new WeakSet<WebContents>()

  // A shell must not stay behind a window that is gone or has loaded again.
  const watch = (contents: WebContents): void => {
    if (watched.has(contents)) return
    watched.add(contents)
    const { id } = contents
    const end = (): void => terminals.killOwnedBy(id)
    contents.once('destroyed', end)
    contents.on('render-process-gone', end)
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) end()
    })
  }

  ipcMain.handle('terminal-open', (event, request) => {
    // A page shown inside a document has no business with a shell.
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Not allowed')
    watch(event.sender)
    return terminals.open(event.sender, request)
  })
  ipcMain.handle('terminal-running', (event, id) => terminals.running(event.sender, id))
  ipcMain.on('terminal-input', (event, { id, data } = {} as any) =>
    terminals.input(event.sender, id, data)
  )
  ipcMain.on('terminal-resize', (event, { id, cols, rows } = {} as any) =>
    terminals.resize(event.sender, id, cols, rows)
  )
  ipcMain.on('terminal-drawn', (event, { id, count } = {} as any) =>
    terminals.drawn(event.sender, id, count)
  )
  ipcMain.on('terminal-kill', (event, id) => terminals.kill(event.sender, id))
  app.on('will-quit', () => terminals.killAll())
}
