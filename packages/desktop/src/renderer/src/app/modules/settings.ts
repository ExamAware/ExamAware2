import { markRaw, type App, type Component } from 'vue'
import type { AppModule } from '../types'
import { settingsKey } from '../injectionKeys'
import { desktopPlatform } from '../../runtime/platform'

export interface SettingsPageMeta {
  id: string
  label: string
  icon?: string
  order?: number
  // 懒加载组件
  component: () => Promise<Component | any>
}

export interface RegisteredSettingsPage extends SettingsPageMeta {
  path: string
}

export class SettingsRegistry {
  private pages = new Map<string, RegisteredSettingsPage>()
  private listeners = new Set<() => void>()

  register(meta: SettingsPageMeta) {
    const path = `/settings/${meta.id}`
    const component =
      typeof meta.component === 'function' ? meta.component : markRaw(meta.component)
    const full: RegisteredSettingsPage = { order: 0, ...meta, component, path }
    this.pages.set(meta.id, full)
    this.notify()
    return () => {
      // 反注册
      if (this.pages.has(meta.id)) {
        this.pages.delete(meta.id)
        this.notify()
      }
    }
  }

  unregister(id: string) {
    this.pages.delete(id)
    this.notify()
  }

  get(id: string): RegisteredSettingsPage | undefined {
    return this.pages.get(id)
  }

  list(): RegisteredSettingsPage[] {
    return Array.from(this.pages.values()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    this.listeners.forEach((l) => {
      try {
        l()
      } catch {}
    })
  }
}

export const settingsModule: AppModule = {
  name: 'settings',
  install(app: App, ctx) {
    const registry = new SettingsRegistry()
    const supportsCast = desktopPlatform.capabilities.supportsCast
    const defaults: SettingsPageMeta[] = [
      {
        id: 'basic',
        label: '基本',
        icon: 'setting',
        order: 0,
        component: () => import('@renderer/views/settings/BasicSettings.vue')
      },
      {
        id: 'appearance',
        label: '主题',
        icon: 'palette',
        order: 1,
        component: () => import('@renderer/views/settings/AppearanceSettings.vue')
      },
      {
        id: 'subjects',
        label: '学科',
        icon: 'book',
        order: 1.5,
        component: () => import('@renderer/views/settings/SubjectSettings.vue')
      },
      {
        id: 'control',
        label: '学校集控',
        icon: 'control-platform',
        order: 2.5,
        component: () => import('@renderer/views/settings/ControlSettings.vue')
      },
      {
        id: 'player',
        label: '播放器',
        icon: 'play-circle',
        order: 3,
        component: () => import('@renderer/views/settings/PlayerSettings.vue')
      },
      {
        id: 'time',
        label: '时间同步',
        icon: 'time',
        order: 4,
        component: () => import('@renderer/views/settings/TimeSettings.vue')
      },
      {
        id: 'http-api',
        label: 'HTTP API',
        icon: 'api',
        order: 5,
        component: () => import('@renderer/views/settings/HttpApiSettings.vue')
      },
      {
        id: 'cast',
        label: '共享与投送',
        icon: 'share',
        order: 2,
        component: () => import('@renderer/views/settings/CastSettings.vue')
      },
      {
        id: 'logging',
        label: '日志',
        icon: 'file-search',
        order: 6,
        component: () => import('@renderer/views/settings/LoggingSettings.vue')
      },
      {
        id: 'plugin-source',
        label: '插件源',
        icon: 'link',
        order: 7,
        component: () => import('@renderer/views/settings/PluginSourceSettings.vue')
      },
      {
        id: 'plugins',
        label: '插件',
        icon: 'extension',
        order: 8,
        component: () => import('@renderer/views/settings/PluginSettings.vue')
      },
      {
        id: 'about',
        label: '关于',
        icon: 'info-circle',
        order: 99,
        component: () => import('@renderer/views/settings/AboutSettings.vue')
      }
    ]

    // 注册api
    ;(ctx as any).addSettingsPage = async (meta: SettingsPageMeta) => {
      const disposer = registry.register(meta)
      const path = `/settings/${meta.id}`
      if (ctx.disposable) await ctx.disposable(() => disposer)
      return { path, dispose: disposer }
    }
    ;(app.config.globalProperties as any).$settings = registry
    ctx.provides.settings = registry
    if (ctx.provide) ctx.provide(settingsKey, registry)

    const addSettingsPage = (ctx as any).addSettingsPage as
      | ((meta: SettingsPageMeta) => Promise<{ path: string; dispose: () => void }>)
      | undefined

    const registerDefault = addSettingsPage
      ? (meta: SettingsPageMeta) => addSettingsPage(meta)
      : (meta: SettingsPageMeta) => registry.register(meta)

    defaults
      .filter((page) => page.id !== 'cast' || supportsCast)
      .forEach((page) => registerDefault(page))
  },
  uninstall(app: App, ctx) {
    if ((app.config.globalProperties as any).$settings) {
      delete (app.config.globalProperties as any).$settings
    }
    delete (ctx as any).addSettingsPage
  }
}
