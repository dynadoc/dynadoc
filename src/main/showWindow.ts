import { ipcMain, screen, type BrowserWindow } from 'electron'
import { IPC_SHOW_ARRANGE, SHOW_WINDOW_NAME } from '../renderer/src/shared/ipc'

// The slide show's second window. The renderer opens a blank window and draws
// in it (CustomPresentationExtension/show); here it is given its screen.

const isMac = process.platform === 'darwin'

/** The screen the application is not on, when there is one. */
function otherDisplay(window: BrowserWindow): Electron.Display | undefined {
  const own = screen.getDisplayMatching(window.getBounds())
  return screen.getAllDisplays().find((display) => display.id !== own.id)
}

/** Nothing but a blank window with this name: it can use what its opener can. */
export const isShowWindow = ({ url, frameName }: Electron.HandlerDetails): boolean =>
  frameName === SHOW_WINDOW_NAME && url === 'about:blank'

function setFullScreen(window: BrowserWindow, on: boolean): void {
  // The other full screen of macOS takes a second to slide to its own space.
  if (isMac) window.setSimpleFullScreen(on)
  else window.setFullScreen(on)
}

const isFullScreen = (window: BrowserWindow): boolean =>
  isMac ? window.isSimpleFullScreen() : window.isFullScreen()

/** Lets `main` open the window of the show, and nothing else in it. */
export function setupShowWindow(
  main: BrowserWindow,
  openExternal: (url: string) => void
): (details: Electron.HandlerDetails) => Electron.WindowOpenHandlerResponse {
  let show: BrowserWindow | null = null

  main.webContents.on('did-create-window', (window, { frameName }) => {
    if (frameName !== SHOW_WINDOW_NAME) return
    show = window
    window.on('closed', () => {
      if (show === window) show = null
    })
    window.webContents.on('will-navigate', (event, url) => {
      event.preventDefault()
      openExternal(url)
    })
    window.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url)
      return { action: 'deny' }
    })
    setFullScreen(window, true)
    // With two screens the speaker goes on in the presenter view.
    if (otherDisplay(main)) main.focus()
    else window.focus()
  })

  const arrange = (event: Electron.IpcMainEvent, place: string): void => {
    if (event.sender !== main.webContents || !show) return
    if (place === 'presenter') {
      main.show()
      main.focus()
    } else if (place === 'audience') {
      show.focus()
    } else if (place === 'fullscreen') {
      setFullScreen(show, !isFullScreen(show))
    } else if (place === 'swap') {
      const [target, own] = [screen.getDisplayMatching(show.getBounds()), otherDisplay(show)]
      if (!own) return
      setFullScreen(show, false)
      show.setBounds(own.bounds)
      if (!main.isFullScreen()) main.setBounds(target.workArea)
      setFullScreen(show, true)
      main.focus()
    }
  }
  ipcMain.on(IPC_SHOW_ARRANGE, arrange)
  main.on('closed', () => ipcMain.off(IPC_SHOW_ARRANGE, arrange))

  return (details) => {
    if (!isShowWindow(details)) {
      openExternal(details.url)
      return { action: 'deny' }
    }
    const { x, y, width, height } = (
      otherDisplay(main) ?? screen.getDisplayMatching(main.getBounds())
    ).bounds
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        x,
        y,
        width,
        height,
        minWidth: 320,
        minHeight: 180,
        titleBarStyle: 'default',
        vibrancy: undefined,
        backgroundMaterial: 'none',
        backgroundColor: '#000000',
        autoHideMenuBar: true,
        show: true
      }
    }
  }
}
