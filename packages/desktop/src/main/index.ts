import { app, BrowserWindow, Menu, protocol } from 'electron'
import fs from 'fs'
import path from 'path'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { createMainWindow } from './windows/mainWindow'
import { createEditorWindow } from './windows/editorWindow'
import { createSettingsWindow } from './windows/settingsWindow'
import { windowManager } from './windows/windowManager'
import { registerIpcHandlers } from './ipc/registerIpcHandlers'
import { patchConsoleWithLogger, appLogger, initLoggingConfig } from './logging/logger'
import { registerTimeSyncHandlers } from './timeSync/timeSyncHandlers'
import {
  initializeTimeSync,
  getTimeSyncInfo,
  getSyncedTime,
  performTimeSync,
  applyTimeConfig,
  ensureTimeSyncInitialized,
  isTimeSyncInitialized,
  getCurrentTimeMs
} from './timeSync/timeService'
import { httpApiService } from './httpApi/httpApiService'
import { castService } from './cast/castService'
import { createMainContext } from './runtime/mainContext'
import { ensureAppTray, shouldSuppressActivate, isTrayPopoverVisible } from './windows/trayManager'
import { PluginHost, createFilePreferenceStore } from './plugins'
import { deepLinkManager, type DeepLinkService } from './deepLink/deepLinkManager'
import type { DeepLinkPayload } from '../shared/types/deepLink'
import { applyDeepLinkControllers } from './deepLink/deepLinkDecorators'
import { AppDeepLinkController } from './deepLink/appDeepLinkController'
import { composeVersionLabel } from '../shared/appInfo'
import { flushConfig } from './config/configStore'
import { createShutdownCoordinator } from './runtime/shutdownCoordinator'
import bannerText from './assets/banner.txt?raw'
import { ipcChannels } from '../shared/ipc/channels'
import { sendIpcEvent } from '../shared/ipc/sender'
import { playerSessionService } from './player/playerSessionService'
import { createDesktopControlAgentService } from './control/controlRuntime'
import { controlService } from './control/controlService'
import type { ControlAgentService } from './control/controlAgentService'
import { platform } from './platform'

platform.initialize()

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'plugin',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
      bypassCSP: true
    }
  },
  {
    scheme: 'examaware',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: false,
      corsEnabled: true
    }
  },
  {
    scheme: 'examaware-sound',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

if (process.platform === 'darwin') {
  // Enable system HDR output on macOS when the display supports it.
  app.commandLine.appendSwitch('enable-features', 'UseSkiaRenderer,UseDisplayHDR')
  app.commandLine.appendSwitch('force-color-profile', 'display-p3')
}

const STARTUP_BANNER = bannerText.trim()

function printStartupBanner() {
  try {
    const version = app?.getVersion?.() ?? 'dev'
    STARTUP_BANNER.split('\n').forEach((line) => console.log(line))
    appLogger.info(` ExamAware Desktop v${version}`)
    appLogger.info(' =================================')
  } catch (error) {
    STARTUP_BANNER.split('\n').forEach((line) => appLogger.info(line))
    appLogger.warn('[banner] failed to print version', error as Error)
  }
}

printStartupBanner()
patchConsoleWithLogger()
initLoggingConfig()
appLogger.info('Logger initialized')
httpApiService.loadConfig()
if (platform.capabilities.supportsCast) {
  castService.loadConfig()
}

let pluginHost: PluginHost | null = null
let disposeDeepLinks = () => {}
let disposeMainCtx = () => {}
let disposeIpc = () => {}
let disposeTimeIpc = () => {}
let controlAgentService: ControlAgentService | null = null

// Ensure a friendly app name in development and across platforms (especially macOS About menu)
try {
  if (app.getName() !== 'ExamAware') {
    app.setName('ExamAware')
  }
  // macOS About panel info
  if (process.platform === 'darwin' && (app as any).setAboutPanelOptions) {
    const versionLabel = composeVersionLabel(app.getVersion())
    ;(app as any).setAboutPanelOptions({
      applicationName: 'ExamAware',
      applicationVersion: versionLabel,
      copyright: `© ${new Date().getFullYear()} ExamAware Contributors`,
      authors: ['ExamAware Team'],
      website: 'https://github.com/ExamAware/ExamAware2',
      license: 'GPLv3'
    })
  }
} catch {}

// 用于存储启动时的文件路径
let fileToOpen: string | null = null

const ensureTempDir = async (dir: string) => {
  await fs.promises.mkdir(dir, { recursive: true })
  return dir
}

const createTempConfigFromBase64 = async (b64: string, prefix: string) => {
  const decoded = Buffer.from(b64, 'base64').toString('utf-8')
  const tempDir = path.join(app.getPath('temp'), 'examaware-deeplink')
  await ensureTempDir(tempDir)
  const file = path.join(tempDir, `${prefix}-${Date.now()}.json`)
  await fs.promises.writeFile(file, decoded, 'utf-8')
  return file
}

// 捕获通过自定义协议传入的初始参数
const initialDeepLink = process.argv.find((arg) => arg.startsWith('examaware://')) || null
if (initialDeepLink) {
  deepLinkManager.enqueue(initialDeepLink)
}

// 支持通过环境变量传入 base64 配置，便于调试：EXAMAWARE_DEEPLINK_PLAYER / EXAMAWARE_DEEPLINK_EDITOR
const envPlayerData = process.env.EXAMAWARE_DEEPLINK_PLAYER
const envEditorData = process.env.EXAMAWARE_DEEPLINK_EDITOR
if (envPlayerData) {
  createTempConfigFromBase64(envPlayerData, 'player').then((file) => {
    deepLinkManager.enqueue(`examaware://player?file=${encodeURIComponent(file)}`)
  })
}
if (envEditorData) {
  createTempConfigFromBase64(envEditorData, 'editor').then((file) => {
    deepLinkManager.enqueue(`examaware://editor?file=${encodeURIComponent(file)}`)
  })
}

// 单实例锁，确保协议调用复用已有实例（HarmonyOS 由 UIAbility launchType 管理实例）
const gotLock = platform.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
  process.exit(0)
}

const handleBeforeQuit = createShutdownCoordinator({
  app,
  flush: flushConfig,
  block: () => (controlService.isQuitPrevented() ? '集控策略禁止退出应用' : null),
  onBlocked: (reason) => {
    appLogger.warn(`[app] quit blocked by control policy: ${reason}`)
    const main = windowManager.get('main')
    if (main) {
      if (main.isMinimized()) main.restore()
      main.show()
      main.focus()
    }
  },
  logger: appLogger,
  cleanup: () => {
    ;(app as any).isQuitting = true
    try {
      disposeTimeIpc()
    } catch {}
    try {
      disposeIpc()
    } catch {}
    try {
      void httpApiService.dispose()
    } catch {}
    if (platform.capabilities.supportsCast) {
      try {
        void castService.dispose()
      } catch {}
    }
    try {
      void controlAgentService?.dispose()
    } catch {}
    try {
      void playerSessionService.dispose()
    } catch {}
    try {
      disposeDeepLinks()
    } catch {}
    try {
      disposeMainCtx()
    } catch {}
    try {
      pluginHost?.shutdown?.()
    } catch {}
  }
})
app.on('before-quit', handleBeforeQuit)

if (platform.capabilities.supportsSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => {
    const deepLinkArg = argv.find((arg) => arg.startsWith('examaware://'))
    if (deepLinkArg) {
      deepLinkManager.enqueue(deepLinkArg)
    }
    try {
      const main = windowManager.get('main') ?? createMainWindow()
      if (main) {
        if (main.isMinimized()) main.restore()
        if (!main.isVisible()) main.show()
        main.focus()
      }
    } catch (error) {
      appLogger.error('[deeplink] failed to revive main window on second-instance', error as Error)
    }
  })
}

app.whenReady().then(async () => {
  const mainContext = createMainContext()
  const _mainCtx = mainContext.ctx
  disposeMainCtx = mainContext.dispose
  windowManager.setContext(_mainCtx)
  if (platform.capabilities.supportsApplicationModelId) {
    electronApp.setAppUserModelId('org.examaware')
  }
  ensurePluginProtocol()
  if (platform.capabilities.supportsProtocolRegistration) {
    ensureExamawareProtocol()
  }

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  disposeIpc = registerIpcHandlers(_mainCtx)
  disposeTimeIpc = registerTimeSyncHandlers()
  // 启动内置 HTTP API（端口冲突自动处理）
  try {
    await httpApiService.start()
  } catch (error) {
    appLogger.error('Failed to start HTTP API', error as Error)
  }

  // 启动共享与投送服务（独立于 HTTP API）
  if (platform.capabilities.supportsCast) {
    try {
      await castService.start()
    } catch (error) {
      appLogger.error('Failed to start Cast service', error as Error)
    }
  }

  // 初始化时间同步服务
  initializeTimeSync()

  // 恢复已注册设备的集控长连接；未注册设备保持静默等待后续接入。
  try {
    controlAgentService = createDesktopControlAgentService()
    await controlService.initializeManagedState()
    await controlAgentService.start()
  } catch (error) {
    appLogger.error('Failed to start control agent', error as Error)
  }

  // 始终注册托盘
  ensureAppTray()

  try {
    const userPluginDir = path.join(app.getPath('userData'), 'plugins')
    const pluginDirectories = [userPluginDir, path.join(app.getAppPath(), 'plugins')]
    const preferenceStore = createFilePreferenceStore(path.join(userPluginDir, 'plugins.json'))
    const fmt = (...args: any[]) =>
      args
        .map((a) => {
          if (typeof a === 'string') return a
          try {
            return JSON.stringify(a)
          } catch {
            return String(a)
          }
        })
        .join(' ')
    pluginHost = new PluginHost({
      ctx: _mainCtx,
      pluginDirectories,
      preferences: preferenceStore,
      assertPluginInstallAllowed: (pluginName) =>
        controlService.assertPluginInstallAllowed(pluginName),
      logger: {
        info: (...args: any[]) => appLogger.info(fmt('[PluginHost]', ...args)),
        warn: (...args: any[]) => appLogger.warn(fmt('[PluginHost]', ...args)),
        error: (...args: any[]) => appLogger.error(fmt('[PluginHost]', ...args)),
        debug: (...args: any[]) => appLogger.debug(fmt('[PluginHost]', ...args))
      }
    })
    pluginHost.provideService('logger', appLogger, {
      default: true,
      scope: 'main',
      owner: 'core'
    })
    const timeApi = {
      now: () => getSyncedTime(),
      nowMs: () => getCurrentTimeMs(),
      info: () => getTimeSyncInfo(),
      sync: () => performTimeSync(),
      applyConfig: (partial: any) => applyTimeConfig(partial ?? {}),
      ensure: () => ensureTimeSyncInitialized(),
      isReady: () => isTimeSyncInitialized()
    }
    pluginHost.provideService('time', timeApi, {
      default: true,
      scope: 'main',
      owner: 'core'
    })

    const httpApi = httpApiService.getPublicApi()
    pluginHost.provideService('httpApi', httpApi, {
      default: true,
      scope: 'main',
      owner: 'core'
    })
    // 提前暴露 deeplink 服务，供插件在 main 入口注入使用
    const deeplinkService: DeepLinkService = {
      scheme: 'examaware',
      registerHandler: (name, handler) => deepLinkManager.registerHandler(name, handler),
      registerRoute: (name, route, handler) => deepLinkManager.registerRoute(name, route, handler),
      use: (middleware) => deepLinkManager.use(middleware),
      dispatch: (url: string) => deepLinkManager.dispatch(url)
    }
    pluginHost.provideService('deeplink', deeplinkService, {
      default: true,
      scope: 'main',
      owner: 'core'
    })

    const coreAppApi = {
      version: () => app.getVersion(),
      openSettings: (page?: string) => createSettingsWindow(page),
      openMain: () => createMainWindow(),
      openEditor: (path?: string) => createEditorWindow(path),
      openPlayer: (path: string) => playerSessionService.start({ kind: 'file', path })
    }
    pluginHost.provideService('app', coreAppApi, {
      default: true,
      scope: 'main',
      owner: 'core'
    })

    disposeDeepLinks = applyDeepLinkControllers(
      [
        new AppDeepLinkController({
          focusMainWindow: focusMainWindowFromDeepLink,
          broadcast: broadcastDeepLink,
          createTempConfigFromBase64
        })
      ],
      deepLinkManager
    )
    deepLinkManager.flushQueue()

    pluginHost.setupIpcChannels()
    await pluginHost.scan()
    await pluginHost.loadAll()
  } catch (error) {
    appLogger.error('Failed to initialize plugin host', error as Error)
  }

  const isAutoStart = platform.autoStart.wasOpenedAtLogin() || process.argv.includes('--autostart')

  // 如果有文件要打开，直接打开编辑器
  if (fileToOpen) {
    createEditorWindow(fileToOpen)
    fileToOpen = null
  } else if (isAutoStart) {
    // 开机自启：不弹主窗口
  } else {
    createMainWindow()
  }

  if (platform.capabilities.supportsActivateEvent) {
    app.on('activate', function () {
      // 避免由托盘点击引发的 activate 误打开主窗口
      const suppressed = shouldSuppressActivate()
      const trayVisible = isTrayPopoverVisible()
      if (suppressed || trayVisible) {
        try {
          appLogger.debug(
            '[app] activate suppressed. suppressed =',
            suppressed,
            'trayVisible =',
            trayVisible
          )
        } catch {}
        return
      }
      try {
        appLogger.debug('[app] activate: window count =', BrowserWindow.getAllWindows().length)
      } catch {}
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  }

  // 设置应用菜单（macOS）：About/Preferences 等，与设置页联动
  if (process.platform === 'darwin') {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: app.getName(),
        submenu: [
          {
            label: `关于 ${app.getName()}`,
            accelerator: undefined,
            click: () => {
              try {
                createSettingsWindow('about')
              } catch (e) {
                appLogger.error('open about failed', e as Error)
              }
            }
          },
          { type: 'separator' },
          {
            label: '偏好设置…',
            accelerator: 'CommandOrControl+,',
            click: () => {
              try {
                createSettingsWindow()
              } catch (e) {
                appLogger.error('open preferences failed', e as Error)
              }
            }
          },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      { role: 'editMenu' as any },
      { role: 'windowMenu' as any }
    ]
    try {
      const menu = Menu.buildFromTemplate(template)
      Menu.setApplicationMenu(menu)
    } catch (e) {
      appLogger.error('set application menu failed', e as Error)
    }
  }
})

let pluginProtocolRegistered = false

function ensureExamawareProtocol() {
  try {
    // Windows 开发环境需要带上可执行路径；生产环境直接注册即可
    if (process.platform === 'win32' && process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('examaware', process.execPath, [path.resolve(process.argv[1])])
    } else {
      app.setAsDefaultProtocolClient('examaware')
    }
  } catch (error) {
    appLogger.error('Failed to register examaware:// protocol', error as Error)
  }
}

function focusMainWindowFromDeepLink() {
  const main = windowManager.get('main') ?? createMainWindow()
  if (main) {
    if (main.isMinimized()) main.restore()
    if (!main.isVisible()) main.show()
    main.focus()
  }
  return main
}

function broadcastDeepLink(payload: DeepLinkPayload) {
  BrowserWindow.getAllWindows().forEach((win) => {
    try {
      sendIpcEvent(win.webContents, ipcChannels.deepLink.opened, payload)
    } catch (error) {
      appLogger.warn('[deeplink] broadcast failed', error as Error)
    }
  })
}

function ensurePluginProtocol() {
  if (pluginProtocolRegistered) return
  try {
    protocol.registerFileProtocol('plugin', (request, callback) => {
      try {
        if (!pluginHost) {
          callback({ error: -6 })
          return
        }
        const url = new URL(request.url)
        const name = url.searchParams.get('name')
        const relativePath = url.searchParams.get('path') ?? ''
        if (!name) {
          callback({ error: -6 })
          return
        }
        const filePath = pluginHost.resolveAssetPath(name, relativePath)
        if (!filePath) {
          callback({ error: -6 })
          return
        }
        callback({ path: filePath })
      } catch (error) {
        appLogger.error('[plugin://] resolve failed', error as Error)
        callback({ error: -6 })
      }
    })
    pluginProtocolRegistered = true
  } catch (error) {
    appLogger.error('Failed to register plugin:// protocol', error as Error)
  }
}

// 处理打开文件的请求（macOS）
app.on('open-url', (event, url) => {
  event.preventDefault()
  deepLinkManager.enqueue(url)
})

// 处理打开文件的请求（macOS 文件关联）
app.on('open-file', (event, path) => {
  event.preventDefault()
  if (path.endsWith('.ea2') || path.endsWith('.json')) {
    if (app.isReady()) {
      createEditorWindow(path)
    } else {
      fileToOpen = path
    }
  }
})

// 处理从命令行打开文件（Windows/Linux）
if (process.argv.length > 1) {
  const filePath = process.argv[process.argv.length - 1]
  if (filePath.endsWith('.ea2') || filePath.endsWith('.json')) {
    fileToOpen = filePath
  }
}

app.on('window-all-closed', () => {
  // 保持常驻（Windows/Linux），不自动退出；macOS 默认也保持常驻
})
