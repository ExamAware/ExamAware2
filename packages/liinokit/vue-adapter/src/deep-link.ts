import { deepLinkRouteText, matchRoutePattern, type DeepLinkPayload } from '@liinokit/contracts';
import type { RendererRuntime } from '@liinokit/renderer';
import type { Router } from 'vue-router';

export interface DeepLinkNavigation {
  name: string;
  params: Record<string, string>;
  query: Record<string, string>;
  route: string;
  pattern: string;
}

export function matchDeepLinkNavigation(
  router: Router,
  payload: DeepLinkPayload
): DeepLinkNavigation | undefined {
  const routeText = deepLinkRouteText(payload);
  for (const record of router.getRoutes()) {
    if (typeof record.name !== 'string') continue;
    const declared = record.meta?.deepLink;
    const patterns =
      typeof declared === 'string' ? [declared] : Array.isArray(declared) ? declared : [];
    for (const pattern of patterns) {
      let matched: Readonly<Record<string, string>> | null;
      try {
        matched = matchRoutePattern(pattern, routeText);
      } catch (error) {
        console.warn(
          `[liinokit] Invalid deep link pattern "${pattern}" on route "${record.name}"`,
          error
        );
        continue;
      }
      if (!matched) continue;
      const params: Record<string, string> = {};
      for (const [key, value] of Object.entries(matched)) {
        if (key !== '*') params[key] = value;
      }
      return {
        name: record.name,
        params,
        query: { ...payload.query },
        route: routeText,
        pattern
      };
    }
  }
  return undefined;
}

export function installDeepLinkRouting(router: Router, runtime: RendererRuntime): () => void {
  let disposed = false;
  const handle = async (payload: DeepLinkPayload) => {
    await router.isReady().catch(() => undefined);
    if (disposed) return;
    const target = matchDeepLinkNavigation(router, payload);
    if (!target) {
      console.warn(`[liinokit] No route handles deep link "${payload.raw}"`);
      return;
    }
    try {
      await router.replace({
        name: target.name,
        params: target.params,
        query: target.query
      });
    } catch (error) {
      console.error(`[liinokit] Failed to navigate deep link "${payload.raw}"`, error);
    }
  };

  const stop = runtime.deepLinks.onOpened((payload) => {
    void handle(payload);
  });
  return () => {
    disposed = true;
    stop();
  };
}
