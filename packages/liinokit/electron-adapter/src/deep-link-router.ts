import type {
  Awaitable,
  DeepLinkDispatchResult,
  DeepLinkPayload,
  DeepLinkRouteMatch
} from '@liinokit/contracts';
import { deepLinkRouteText, matchRoutePattern, parseDeepLink } from '@liinokit/contracts';

export interface DeepLinkLogger {
  warn(message: string, detail?: unknown): void;
  error(message: string, detail?: unknown): void;
}

export type DeepLinkHandler = (
  payload: DeepLinkPayload,
  match: DeepLinkRouteMatch
) => Awaitable<boolean | void>;

export interface DeepLinkMiddlewareContext {
  readonly payload: DeepLinkPayload;
  readonly route: string;
  handled: boolean;
  matchedRoute?: string;
}

export type DeepLinkMiddleware = (
  context: DeepLinkMiddlewareContext,
  next: () => Promise<void>
) => Awaitable<void>;

export interface DeepLinkRouterOptions {
  readonly scheme: string;
  readonly isReady?: () => boolean;
  readonly logger?: DeepLinkLogger;
  readonly onResult?: (raw: string, result: DeepLinkDispatchResult) => void;
}

interface RegisteredRoute {
  readonly pattern: string;
  readonly handler: DeepLinkHandler;
}

interface RegisteredGlobalHandler {
  readonly name: string;
  readonly handler: DeepLinkHandler;
}

export class DeepLinkRouter {
  readonly scheme: string;
  private readonly routes = new Map<string, RegisteredRoute>();
  private readonly globalHandlers = new Map<string, RegisteredGlobalHandler>();
  private readonly middleware: DeepLinkMiddleware[] = [];
  private readonly queue: string[] = [];
  private readonly isReady: () => boolean;
  private readonly logger: DeepLinkLogger;
  private readonly onResult?: (raw: string, result: DeepLinkDispatchResult) => void;
  private ensureReadyCallback?: () => void;

  constructor(options: DeepLinkRouterOptions) {
    const scheme = options.scheme.trim().replace(/:$/, '').toLowerCase();
    if (!/^[a-z][a-z0-9+.-]*$/.test(scheme))
      throw new Error(`Invalid deep-link scheme: ${options.scheme}`);
    this.scheme = scheme;
    this.isReady = options.isReady ?? (() => true);
    this.logger = options.logger ?? { warn() {}, error() {} };
    this.onResult = options.onResult;
  }

  registerRoute(pattern: string, handler: DeepLinkHandler): () => void {
    const normalized = pattern.trim();
    if (!normalized) throw new Error('Deep-link route pattern cannot be empty');
    try {
      matchRoutePattern(normalized, '');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid deep-link route pattern "${pattern}": ${reason}`);
    }
    const route: RegisteredRoute = { pattern: normalized, handler };
    const previous = this.routes.get(normalized);
    this.routes.set(normalized, route);
    return () => {
      if (this.routes.get(normalized) === route) this.routes.delete(normalized);
      else if (previous && this.routes.get(normalized) === undefined)
        this.routes.set(normalized, previous);
    };
  }

  registerHandler(name: string, handler: DeepLinkHandler): () => void {
    const normalized = name.trim();
    if (!normalized) throw new Error('Deep-link handler name cannot be empty');
    const entry: RegisteredGlobalHandler = { name: normalized, handler };
    this.globalHandlers.set(normalized, entry);
    return () => {
      if (this.globalHandlers.get(normalized) === entry) this.globalHandlers.delete(normalized);
    };
  }

  use(middleware: DeepLinkMiddleware): () => void {
    if (typeof middleware !== 'function')
      throw new TypeError('Deep-link middleware must be a function');
    this.middleware.push(middleware);
    return () => {
      const index = this.middleware.indexOf(middleware);
      if (index >= 0) this.middleware.splice(index, 1);
    };
  }

  setEnsureReadyCallback(callback?: () => void): void {
    this.ensureReadyCallback = callback;
  }

  enqueue(raw: string): void {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!this.isReady()) {
      this.queue.push(trimmed);
      return;
    }
    void this.dispatch(trimmed);
  }

  async flushQueue(): Promise<void> {
    if (!this.isReady()) return;
    const pending = this.queue.splice(0);
    for (const raw of pending) await this.dispatch(raw);
  }

  async dispatch(raw: string): Promise<DeepLinkDispatchResult> {
    const trimmed = raw.trim();
    if (!trimmed) return { handled: false };
    const payload = parseDeepLink(trimmed, { schemes: [this.scheme] });
    if (!payload) {
      this.logger.warn('Ignoring invalid deep link', { raw: trimmed });
      return { handled: false, error: 'Invalid deep link' };
    }
    const route = deepLinkRouteText(payload);
    const context: DeepLinkMiddlewareContext = { payload, route, handled: false };
    let firstError: string | undefined;
    const recordError = (error: unknown, label: string) => {
      const message = error instanceof Error ? error.message : String(error);
      firstError ??= message;
      this.logger.error(label, { message, raw: payload.raw });
    };
    const invoke = async (
      handler: DeepLinkHandler,
      match: DeepLinkRouteMatch
    ): Promise<boolean> => {
      try {
        const outcome = await handler(payload, match);
        if (outcome === false) return false;
        context.handled = true;
        return true;
      } catch (error) {
        recordError(error, 'Deep-link handler failed');
        return false;
      }
    };
    const terminal = async (): Promise<void> => {
      for (const entry of Array.from(this.globalHandlers.values())) {
        await invoke(entry.handler, {
          pattern: '*',
          route,
          params: { '*': route }
        });
      }
      for (const registered of Array.from(this.routes.values())) {
        const params = matchRoutePattern(registered.pattern, route);
        if (!params) continue;
        const match: DeepLinkRouteMatch = { pattern: registered.pattern, route, params };
        if ((await invoke(registered.handler, match)) && context.matchedRoute === undefined) {
          context.matchedRoute = registered.pattern;
        }
      }
    };
    try {
      let lastIndex = -1;
      const run = async (index: number): Promise<void> => {
        if (index <= lastIndex)
          throw new Error('Deep-link middleware called next() more than once');
        lastIndex = index;
        const handler = this.middleware[index];
        if (!handler) {
          await terminal();
          return;
        }
        await handler(context, () => run(index + 1));
      };
      await run(0);
    } catch (error) {
      recordError(error, 'Deep-link middleware failed');
    }
    if (!context.handled && this.ensureReadyCallback) {
      try {
        this.ensureReadyCallback();
      } catch (error) {
        recordError(error, 'Deep-link ensure-ready callback failed');
      }
    }
    const matchedRoute = context.matchedRoute ?? (context.handled ? route : undefined);
    const result: DeepLinkDispatchResult = {
      handled: context.handled,
      ...(matchedRoute !== undefined ? { route: matchedRoute } : {}),
      ...(firstError !== undefined ? { error: firstError } : {})
    };
    this.notifyResult(raw, result);
    return result;
  }

  private notifyResult(raw: string, result: DeepLinkDispatchResult): void {
    try {
      this.onResult?.(raw, result);
    } catch (error) {
      this.logger.error('Deep-link result listener failed', error);
    }
  }
}
