import type { InjectionKey } from 'vue';
import type { Router } from 'vue-router';
import type { RendererRuntime } from '@liinokit/renderer';
import type { NavigationRegistry } from './navigation';
import type { SettingsRegistry } from './registries';
import type { LiinoKitShellOptions } from './types';

export interface LiinoKitContext {
  runtime: RendererRuntime;
  router: Router;
  appName: string;
  title: string;
  shell: LiinoKitShellOptions;
  themeNamespace: string;
  loggingNamespace: string;
  settings: SettingsRegistry;
  navigation: NavigationRegistry;
}

export const liinoKitContextKey: InjectionKey<LiinoKitContext> = Symbol('liinoKit');
