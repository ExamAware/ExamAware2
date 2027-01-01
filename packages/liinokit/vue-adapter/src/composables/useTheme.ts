import { getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue';
import { useConfig } from './useConfig';
import { useLiinoKit } from './useLiinoKit';

export type LiinoKitTheme = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeConfig {
  theme: LiinoKitTheme;
}

export interface UseThemeOptions {
  namespace?: string;
}

export interface UseThemeReturn {
  theme: Ref<LiinoKitTheme>;
  resolved: Ref<ResolvedTheme>;
  setTheme(theme: LiinoKitTheme): Promise<void>;
}

const defaultTheme: ThemeConfig = { theme: 'system' };

function isTheme(value: unknown): value is LiinoKitTheme {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function useTheme(options: UseThemeOptions = {}): UseThemeReturn {
  const context = useLiinoKit();
  const namespace = options.namespace ?? context.themeNamespace;
  const config = useConfig<ThemeConfig>(namespace, defaultTheme);
  const theme = ref<LiinoKitTheme>('system');
  const resolved = ref<ResolvedTheme>('light');
  const media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : undefined;

  const apply = () => {
    const dark = theme.value === 'dark' || (theme.value === 'system' && Boolean(media?.matches));
    resolved.value = dark ? 'dark' : 'light';
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-theme', resolved.value);
    root.setAttribute('theme-mode', resolved.value);
    root.style.colorScheme = resolved.value;
  };

  watch(
    config.value,
    (next) => {
      theme.value = isTheme(next?.theme) ? next.theme : 'system';
      apply();
    },
    { immediate: true }
  );

  const onSystemChange = () => {
    if (theme.value === 'system') apply();
  };
  media?.addEventListener('change', onSystemChange);
  const stopMedia = () => media?.removeEventListener('change', onSystemChange);
  if (getCurrentScope()) onScopeDispose(stopMedia);

  const setTheme = async (next: LiinoKitTheme) => {
    if (!isTheme(next)) throw new Error(`Unsupported theme: ${String(next)}`);
    await config.update({ theme: next });
  };

  return { theme, resolved, setTheme };
}
