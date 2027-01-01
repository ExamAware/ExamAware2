import type { Awaitable, Disposable } from './lifecycle.js';

export type WindowReusePolicy = 'focus' | 'recreate' | 'multiple';
export type WindowShowPolicy = 'on-ready' | 'immediate';

export interface WindowPresentation {
  readonly title?: string;
  readonly width?: number;
  readonly height?: number;
  readonly minWidth?: number;
  readonly minHeight?: number;
  readonly resizable?: boolean;
  readonly fullscreen?: boolean;
  readonly alwaysOnTop?: boolean;
  readonly frame?: 'native' | 'custom';
  readonly backgroundColor?: string;
}

export interface WindowDescriptor<TContext = unknown> {
  readonly id: string;
  readonly route: string;
  readonly context?: TContext;
  readonly policy?: {
    readonly reuse?: WindowReusePolicy;
    readonly show?: WindowShowPolicy;
  };
  readonly presentation?: WindowPresentation;
}

export type WindowLifecycleEvent = 'ready' | 'shown' | 'focused' | 'closed';

export interface WindowHandle extends Disposable {
  readonly id: string;
  readonly descriptorId: string;
  readonly closed: boolean;
  isVisible(): Promise<boolean>;
  show(): Promise<void>;
  focus(): Promise<void>;
  close(reason?: string): Promise<void>;
  on(event: WindowLifecycleEvent, listener: () => void): Disposable;
}

export interface WindowSurface {
  readonly id: string;
}

export interface WindowProvider {
  create<TContext>(descriptor: WindowDescriptor<TContext>): Awaitable<WindowSurface>;
  ready(surface: WindowSurface): Promise<void>;
  show(surface: WindowSurface): Awaitable<void>;
  focus(surface: WindowSurface): Awaitable<void>;
  close(surface: WindowSurface, reason?: string): Awaitable<void>;
  isVisible(surface: WindowSurface): Awaitable<boolean>;
  on(surface: WindowSurface, event: WindowLifecycleEvent, listener: () => void): Disposable;
}
