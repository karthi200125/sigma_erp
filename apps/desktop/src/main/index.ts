import { app, BrowserWindow, ipcMain, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const page = process.env.ELECTRON_RENDERER_URL
const target =
  !app.isPackaged && page
    ? new URL(page).href
    : pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href
function openWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 860,
    minHeight: 560,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  void win.loadURL(target)
}
void app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _p, answer) => answer(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  ipcMain.handle('app:version', (event) => {
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url.split('#')[0] !== target
    )
      throw new Error('Untrusted frame')
    return app.getVersion()
  })
  openWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) openWindow()
  })
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
