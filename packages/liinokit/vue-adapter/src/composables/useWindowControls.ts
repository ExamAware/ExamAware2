import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue';
import { useLiinoKit } from './useLiinoKit';

export interface UseWindowControlsReturn {
  platform: Ref<string>;
  platformLoaded: Ref<boolean>;
  isMaximized: Ref<boolean>;
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  refreshMaxState(): Promise<void>;
}

export function useWindowControls(): UseWindowControlsReturn {
  const { runtime } = useLiinoKit();
  const { windows } = runtime;
  const platform = ref('unknown');
  const platformLoaded = ref(false);
  const isMaximized = ref(false);
  const disposers: Array<() => void> = [];

  const refreshMaxState = async () => {
    try {
      isMaximized.value = await windows.isMaximized();
    } catch {
      isMaximized.value = false;
    }
  };

  void runtime
    .appInfo()
    .then((info) => {
      platform.value = info.platform;
      platformLoaded.value = true;
    })
    .catch(() => {
      platformLoaded.value = true;
    });

  const stopMaximized = windows.onMaximized(() => {
    isMaximized.value = true;
  });
  const stopUnmaximized = windows.onUnmaximized(() => {
    isMaximized.value = false;
  });
  disposers.push(stopMaximized, stopUnmaximized);
  void refreshMaxState();

  const cleanup = () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
        // Listener cleanup must not prevent the remaining disposers.
      }
    }
  };
  if (getCurrentScope()) onScopeDispose(cleanup);

  return {
    platform,
    platformLoaded,
    isMaximized,
    minimize: () => windows.minimize(),
    toggleMaximize: () => windows.toggleMaximize(),
    close: () => windows.close(),
    refreshMaxState
  };
}
