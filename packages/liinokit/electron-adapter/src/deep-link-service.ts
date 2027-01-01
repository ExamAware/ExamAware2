import type { Awaitable, DeepLinkDispatchResult, DeepLinkPayload } from '@liinokit/contracts';
import { parseDeepLink } from '@liinokit/contracts';
import { app } from 'electron';
import type { Event as ElectronEvent } from 'electron';
import { resolve } from 'node:path';
import {
  DeepLinkRouter,
  type DeepLinkHandler,
  type DeepLinkLogger,
  type DeepLinkMiddleware
} from './deep-link-router.js';

export interface ElectronDeepLinkServiceOptions {
  readonly scheme: string;
  readonly logger: DeepLinkLogger;
  readonly isReady?: () => boolean;
  readonly sendToRenderer?: (payload: DeepLinkPayload) => boolean;
  readonly onEnsureReady?: () => void | Promise<void>;
  readonly onSecondInstance?: () => void | Promise<void>;
}

function isDefaultApp(): boolean {
  const candidate = process as NodeJS.Process & { readonly defaultApp?: boolean };
  return candidate.defaultApp === true;
}

export class ElectronDeepLinkService {
  private readonly router: DeepLinkRouter;
  private readonly options: ElectronDeepLinkServiceOptions;
  private readonly pendingRenderer: DeepLinkPayload[] = [];
  private readonly appListeners: Array<() => void> = [];
  private initialized = false;
  private disposed = false;

  constructor(options: ElectronDeepLinkServiceOptions) {
    this.options = options;
    const logger: DeepLinkLogger = {
      warn: (message, detail) => options.logger.warn(message, detail),
      error: (message, detail) => options.logger.error(message, detail)
    };
    this.router = new DeepLinkRouter({
      scheme: options.scheme,
      isReady: options.isReady ?? (() => app.isReady()),
      logger,
      onResult: (raw, result) => this.handleResult(raw, result)
    });
    if (options.onEnsureReady) {
      this.router.setEnsureReadyCallback(() => {
        const outcome = options.onEnsureReady?.();
        if (outcome && typeof (outcome as Promise<void>).catch === 'function') {
          void outcome.catch((error: unknown) =>
            options.logger.error('Deep-link ensure-ready failed', error)
          );
        }
      });
    }
  }

  get scheme(): string {
    return this.router.scheme;
  }

  registerRoute(pattern: string, handler: DeepLinkHandler): () => void {
    return this.router.registerRoute(pattern, handler);
  }

  registerHandler(name: string, handler: DeepLinkHandler): () => void {
    return this.router.registerHandler(name, handler);
  }

  use(middleware: DeepLinkMiddleware): () => void {
    return this.router.use(middleware);
  }

  setEnsureReadyCallback(callback?: () => void): void {
    this.router.setEnsureReadyCallback(callback);
  }

  enqueue(raw: string): void {
    this.router.enqueue(raw);
  }

  async flushQueue(): Promise<void> {
    await this.router.flushQueue();
  }

  async dispatch(raw: string): Promise<DeepLinkDispatchResult> {
    return this.router.dispatch(raw);
  }

  notifyRendererReady(): void {
    if (this.pendingRenderer.length === 0) return;
    const pending = this.pendingRenderer.splice(0);
    for (const payload of pending) {
      if (!this.trySend(payload)) this.pendingRenderer.push(payload);
    }
  }

  initialize(): void {
    if (this.initialized || this.disposed) return;
    this.initialized = true;
    try {
      if (isDefaultApp() && process.argv.length >= 2) {
        app.setAsDefaultProtocolClient(this.scheme, process.execPath, [resolve(process.argv[1])]);
      } else {
        app.setAsDefaultProtocolClient(this.scheme);
      }
    } catch (error) {
      this.options.logger.warn('Failed to register deep-link protocol client', error);
    }
    const openUrl = (event: ElectronEvent, url: string) => {
      event.preventDefault();
      if (typeof url === 'string' && url.trim()) this.router.enqueue(url);
    };
    const secondInstance = (_event: ElectronEvent, argv: string[]) => {
      const url = this.findDeepLink(argv);
      if (url) this.router.enqueue(url);
      try {
        const outcome = this.options.onSecondInstance?.();
        if (outcome && typeof (outcome as Promise<void>).catch === 'function') {
          void outcome.catch((error: unknown) =>
            this.options.logger.error('Deep-link focus callback failed', error)
          );
        }
      } catch (error) {
        this.options.logger.error('Deep-link second-instance callback failed', error);
      }
    };
    app.on('open-url', openUrl);
    app.on('second-instance', secondInstance);
    this.appListeners.push(() => app.removeListener('open-url', openUrl));
    this.appListeners.push(() => app.removeListener('second-instance', secondInstance));
    const initialUrl = this.findDeepLink(process.argv);
    if (initialUrl) this.router.enqueue(initialUrl);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const remove of this.appListeners.splice(0)) {
      try {
        remove();
      } catch {
        // Listener may already be detached.
      }
    }
    this.pendingRenderer.length = 0;
  }

  private findDeepLink(args: readonly string[]): string | undefined {
    return args.find((arg) => parseDeepLink(arg, { schemes: [this.scheme] }) !== null);
  }

  private handleResult(raw: string, result: DeepLinkDispatchResult): void {
    if (result.handled) return;
    const payload = parseDeepLink(raw, { schemes: [this.scheme] });
    if (!payload) return;
    this.forwardToRenderer(payload);
  }

  private forwardToRenderer(payload: DeepLinkPayload): void {
    if (this.trySend(payload)) return;
    this.pendingRenderer.push(payload);
  }

  private trySend(payload: DeepLinkPayload): boolean {
    if (!this.options.sendToRenderer || this.disposed) return false;
    try {
      return Boolean(this.options.sendToRenderer(payload));
    } catch (error) {
      this.options.logger.error('Failed to forward deep link to renderer', error);
      return false;
    }
  }
}
