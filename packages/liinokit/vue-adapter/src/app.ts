import { createApp, defineComponent, h, type App, type Component } from 'vue';
import {
  createRouter,
  createWebHashHistory,
  RouterView,
  type RouteRecordRaw,
  type Router
} from 'vue-router';
import type { LiinoKitBridge } from '@liinokit/contracts';
import { createRendererRuntime, getLiinoKitBridge, type RendererRuntime } from '@liinokit/renderer';
import { liinoKitContextKey, type LiinoKitContext } from './context';
import { installDeepLinkRouting } from './deep-link';
import { NavigationRegistry, type LiinoKitNavItem } from './navigation';
import { SettingsRegistry, type LiinoKitSettingsPage } from './registries';
import type { LiinoKitShellOptions } from './types';
import LiinoKitShell from './views/LiinoKitShell.vue';
import HomeView from './views/HomeView.vue';
import SettingsShell from './views/SettingsShell.vue';
import LogsView from './views/LogsView.vue';
import NotFoundView from './views/NotFoundView.vue';
import AppearanceSettings from './views/settings/AppearanceSettings.vue';
import LoggingSettings from './views/settings/LoggingSettings.vue';
import AboutSettings from './views/settings/AboutSettings.vue';

export interface LiinoKitVueOptions {
  bridge?: LiinoKitBridge;
  appName: string;
  routes?: RouteRecordRaw[];
  navigation?: LiinoKitNavItem[];
  settings?: LiinoKitSettingsPage[];
  themeNamespace: string;
  loggingNamespace: string;
  shell: LiinoKitShellOptions;
  homeComponent?: Component;
  title?: string;
}

export interface LiinoKitAppInstance {
  app: App<Element>;
  router: Router;
  runtime: RendererRuntime;
  settings: SettingsRegistry;
  navigation: NavigationRegistry;
  mount(target?: string | Element): Promise<void>;
  unmount(): void;
  dispose(): Promise<void> | void;
}

function toChildPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed || trimmed === '/') return '';
  return trimmed.replace(/^\/+/, '');
}

export function createLiinoKitApp(options: LiinoKitVueOptions): LiinoKitAppInstance {
  const runtime = createRendererRuntime(options.bridge ?? getLiinoKitBridge());
  const settings = new SettingsRegistry();
  const navigation = new NavigationRegistry();
  const { shell } = options;

  settings.register({
    id: shell.settingsPages.appearance.id,
    title: shell.settingsPages.appearance.title,
    order: 10,
    component: AppearanceSettings
  });
  settings.register({
    id: shell.settingsPages.logging.id,
    title: shell.settingsPages.logging.title,
    order: 20,
    component: LoggingSettings
  });
  settings.register({
    id: shell.settingsPages.about.id,
    title: shell.settingsPages.about.title,
    order: 100,
    component: AboutSettings
  });
  for (const page of options.settings ?? []) settings.register(page);

  navigation.register({
    id: 'home',
    label: shell.home.label ?? shell.home.title,
    to: shell.home.path,
    order: 0
  });
  for (const item of options.navigation ?? []) navigation.register(item);

  const appRoutes: RouteRecordRaw[] = [
    {
      path: '/',
      component: LiinoKitShell,
      children: [
        {
          path: toChildPath(shell.home.path),
          name: 'home',
          component: options.homeComponent ?? HomeView,
          meta: { title: shell.home.title, deepLink: shell.home.deepLink }
        },
        {
          path: toChildPath(shell.settings.path),
          name: 'settings',
          component: SettingsShell,
          meta: { title: shell.settings.title, deepLink: shell.settings.deepLink }
        },
        {
          path: toChildPath(shell.logs.path),
          name: 'logs',
          component: LogsView,
          meta: { title: shell.logs.title, deepLink: shell.logs.deepLink }
        },
        ...(options.routes ?? []),
        {
          path: '/:pathMatch(.*)*',
          name: 'not-found',
          component: NotFoundView,
          meta: { title: shell.notFoundTitle }
        }
      ]
    }
  ];

  const router = createRouter({
    history: createWebHashHistory(),
    routes: appRoutes
  });

  const context: LiinoKitContext = {
    runtime,
    router,
    appName: options.appName,
    title: options.title ?? options.appName,
    shell,
    themeNamespace: options.themeNamespace,
    loggingNamespace: options.loggingNamespace,
    settings,
    navigation
  };

  const Root = defineComponent({
    name: 'LiinoKitRoot',
    render: () => h(RouterView)
  });
  const app = createApp(Root) as App<Element>;
  app.use(router);
  app.provide(liinoKitContextKey, context);
  if (typeof document !== 'undefined') document.title = context.title;

  const stopDeepLinks = installDeepLinkRouting(router, runtime);
  let mounted = false;
  let disposed = false;
  let mountPromise: Promise<void> | undefined;

  const mount = (target: string | Element = '#app'): Promise<void> => {
    if (mounted) return Promise.resolve();
    if (disposed) return Promise.reject(new Error('LiinoKit app instance is disposed'));
    if (mountPromise) return mountPromise;
    mountPromise = (async () => {
      const container = typeof target === 'string' ? document.querySelector(target) : target;
      if (!container) throw new Error(`LiinoKit mount target not found: ${String(target)}`);
      app.mount(container);
      mounted = true;
      await router.isReady();
      if (!disposed) runtime.windows.ready();
    })().catch((error: unknown) => {
      mountPromise = undefined;
      throw error;
    });
    return mountPromise;
  };

  const unmount = () => {
    if (!mounted) return;
    app.unmount();
    mounted = false;
    mountPromise = undefined;
  };

  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    stopDeepLinks();
    unmount();
    runtime.dispose();
    settings.dispose();
    navigation.dispose();
  };

  return { app, router, runtime, settings, navigation, mount, unmount, dispose };
}
