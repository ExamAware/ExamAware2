import './styles.css';

import CustomTitleBar from './components/CustomTitleBar.vue';
import WindowControls from './components/WindowControls.vue';
import WindowFrame from './components/WindowFrame.vue';
import HomeView from './views/HomeView.vue';
import LiinoKitShell from './views/LiinoKitShell.vue';
import LogsView from './views/LogsView.vue';
import NotFoundView from './views/NotFoundView.vue';
import SettingsShell from './views/SettingsShell.vue';
import AboutSettings from './views/settings/AboutSettings.vue';
import AppearanceSettings from './views/settings/AppearanceSettings.vue';
import LoggingSettings from './views/settings/LoggingSettings.vue';

export { createLiinoKitApp } from './app';
export type { LiinoKitAppInstance, LiinoKitVueOptions } from './app';
export { installDeepLinkRouting, matchDeepLinkNavigation } from './deep-link';
export type { DeepLinkNavigation } from './deep-link';
export { NavigationRegistry } from './navigation';
export type { LiinoKitNavItem, RegisteredNavItem } from './navigation';
export { SettingsRegistry } from './registries';
export type {
  LiinoKitSettingsPage,
  RegisteredSettingsPage,
  SettingsComponentLoader
} from './registries';
export { liinoKitContextKey, useLiinoKit } from './composables/useLiinoKit';
export type { LiinoKitContext } from './context';
export { useConfig } from './composables/useConfig';
export type { UseConfigReturn } from './composables/useConfig';
export { useTheme } from './composables/useTheme';
export type {
  LiinoKitTheme,
  ResolvedTheme,
  ThemeConfig,
  UseThemeOptions,
  UseThemeReturn
} from './composables/useTheme';
export { useWindowControls } from './composables/useWindowControls';
export type { UseWindowControlsReturn } from './composables/useWindowControls';
export type {
  HomeAction,
  LiinoKitBuiltinRoute,
  LiinoKitSettingsPageDescriptor,
  LiinoKitShellOptions
} from './types';

export {
  AboutSettings,
  AppearanceSettings,
  CustomTitleBar,
  HomeView,
  LiinoKitShell,
  LoggingSettings,
  LogsView,
  NotFoundView,
  SettingsShell,
  WindowControls,
  WindowFrame
};
