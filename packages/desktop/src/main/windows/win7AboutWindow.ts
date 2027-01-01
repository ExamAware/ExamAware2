import { app, BrowserWindow, shell } from 'electron'
import path from 'node:path'
import {
  APP_CODENAME,
  APP_GIT_HASH_SHORT,
  APP_NAME,
  composeVersionLabel
} from '../../shared/appInfo'

const GITHUB_URL = 'https://github.com/ExamAware/ExamAware2'

let win7AboutWindow: BrowserWindow | null = null

function openGithubExternally(): void {
  void shell.openExternal(GITHUB_URL).catch(() => undefined)
}

function loadAboutPage(win: BrowserWindow): void {
  const query = {
    name: APP_NAME,
    version: composeVersionLabel(app.getVersion()),
    codename: APP_CODENAME,
    gitHash: APP_GIT_HASH_SHORT || 'unknown'
  }
  const devUrl = process.env.ELECTRON_RENDERER_URL
  const load = devUrl
    ? win.loadURL(
        `${devUrl.replace(/\/+$/, '')}/win7-about.html?${new URLSearchParams(query).toString()}`
      )
    : win.loadFile(path.resolve(__dirname, '../renderer/win7-about.html'), { query })
  void load.catch(() => {
    if (!win.isDestroyed()) win.destroy()
  })
}

export function openWin7AboutWindow(): boolean {
  if (win7AboutWindow && !win7AboutWindow.isDestroyed()) {
    if (win7AboutWindow.isMinimized()) win7AboutWindow.restore()
    win7AboutWindow.show()
    win7AboutWindow.focus()
    return true
  }

  const win = new BrowserWindow({
    width: 440,
    height: 320,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    autoHideMenuBar: true,
    center: true,
    title: 'ExamAware 关于',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false
    }
  })
  win7AboutWindow = win

  win.webContents.setWindowOpenHandler((details) => {
    if (details.url === GITHUB_URL) openGithubExternally()
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    if (url === GITHUB_URL) openGithubExternally()
  })
  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  win.on('closed', () => {
    if (win7AboutWindow === win) win7AboutWindow = null
  })

  loadAboutPage(win)
  return true
}
