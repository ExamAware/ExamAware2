import {
  deepLinkRouteText,
  type AppInfo,
  type DeepLinkDispatchResult,
  type DeepLinkPayload,
  type LiinoKitBridge,
  type PlatformSnapshot,
  type WindowsBridge
} from '@liinokit/contracts';
import { getLiinoKitBridge } from './bridge.js';
import { RendererConfigStore } from './config.js';
import { createLoggingClient, type RendererLoggingClient } from './logging.js';

export interface RendererDeepLinksClient {
  onOpened(listener: (payload: DeepLinkPayload) => void): () => void;
  dispatch(raw: string): Promise<DeepLinkDispatchResult>;
  route(payload: Pick<DeepLinkPayload, 'host' | 'segments'>): string;
}

export interface RendererRuntime {
  readonly bridge: LiinoKitBridge;
  readonly config: RendererConfigStore;
  readonly logging: RendererLoggingClient;
  readonly deepLinks: RendererDeepLinksClient;
  readonly windows: WindowsBridge;
  appInfo(): Promise<AppInfo>;
  platformSnapshot(): Promise<PlatformSnapshot>;
  dispose(): void;
}

export function createRendererRuntime(
  bridge: LiinoKitBridge = getLiinoKitBridge()
): RendererRuntime {
  const config = new RendererConfigStore(bridge.config);
  let appInfo: Promise<AppInfo> | undefined;
  return {
    bridge,
    appInfo: () =>
      (appInfo ??= bridge.app.info().catch((error: unknown) => {
        appInfo = undefined;
        throw error;
      })),
    platformSnapshot: () => bridge.app.platform(),
    config,
    logging: createLoggingClient(bridge.logging),
    deepLinks: {
      onOpened: (listener) => bridge.deepLinks.onOpened(listener),
      dispatch: (raw) => bridge.deepLinks.dispatch(raw),
      route: deepLinkRouteText
    },
    windows: bridge.windows,
    dispose: () => config.dispose()
  };
}
