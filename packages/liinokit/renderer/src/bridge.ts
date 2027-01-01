import { BRIDGE_GLOBAL_KEY, type LiinoKitBridge } from '@liinokit/contracts';

export function getLiinoKitBridge(target?: Window): LiinoKitBridge {
  const rendererWindow = target ?? (typeof window === 'undefined' ? undefined : window);
  const bridge = (
    rendererWindow as (Window & { [BRIDGE_GLOBAL_KEY]?: LiinoKitBridge }) | undefined
  )?.[BRIDGE_GLOBAL_KEY];
  if (!bridge)
    throw new Error(`LiinoKit preload bridge is not available at window.${BRIDGE_GLOBAL_KEY}`);
  return bridge;
}
