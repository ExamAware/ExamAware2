import type {
  Disposable,
  WindowDescriptor,
  WindowLifecycleEvent,
  WindowProvider,
  WindowSurface
} from '@liinokit/contracts';
import { describe, expect, it } from 'vitest';
import { WindowManager } from '../src/windows.js';

class FakeWindowProvider implements WindowProvider {
  readonly surfaces: WindowSurface[] = [];
  readonly calls: string[] = [];
  readonly listeners = new Map<string, Map<WindowLifecycleEvent, Set<() => void>>>();

  create<TContext>(descriptor: WindowDescriptor<TContext>): WindowSurface {
    const surface = { id: `surface-${this.surfaces.length + 1}` };
    this.surfaces.push(surface);
    this.calls.push(`create:${descriptor.id}:${surface.id}`);
    return surface;
  }

  async ready(surface: WindowSurface): Promise<void> {
    this.calls.push(`ready:${surface.id}`);
  }

  show(surface: WindowSurface): void {
    this.calls.push(`show:${surface.id}`);
  }

  focus(surface: WindowSurface): void {
    this.calls.push(`focus:${surface.id}`);
  }

  close(surface: WindowSurface): void {
    this.calls.push(`close:${surface.id}`);
    this.emit(surface, 'closed');
  }

  isVisible(): boolean {
    return true;
  }

  on(surface: WindowSurface, event: WindowLifecycleEvent, listener: () => void): Disposable {
    let events = this.listeners.get(surface.id);
    if (!events) this.listeners.set(surface.id, (events = new Map()));
    let listeners = events.get(event);
    if (!listeners) events.set(event, (listeners = new Set()));
    listeners.add(listener);
    return {
      dispose: () => {
        listeners?.delete(listener);
      }
    };
  }

  private emit(surface: WindowSurface, event: WindowLifecycleEvent): void {
    for (const listener of Array.from(this.listeners.get(surface.id)?.get(event) ?? [])) listener();
  }
}

const descriptor = (policy: WindowDescriptor['policy']): WindowDescriptor => ({
  id: 'settings',
  route: 'settings',
  policy
});

describe('WindowManager', () => {
  it('focuses a reused window without creating another surface', async () => {
    const provider = new FakeWindowProvider();
    const manager = new WindowManager(provider);
    const first = await manager.open(descriptor({ reuse: 'focus', show: 'immediate' }));
    const reused = await manager.open(descriptor({ reuse: 'focus', show: 'immediate' }));

    expect(reused).toBe(first);
    expect(provider.surfaces).toHaveLength(1);
    expect(provider.calls.filter((call) => call.startsWith('focus:'))).toHaveLength(1);
    await manager.dispose();
  });

  it('closes the previous surface before recreating a window', async () => {
    const provider = new FakeWindowProvider();
    const manager = new WindowManager(provider);
    const previous = await manager.open(descriptor({ reuse: 'focus', show: 'immediate' }));
    const next = await manager.open(descriptor({ reuse: 'recreate', show: 'immediate' }));

    expect(next).not.toBe(previous);
    expect(previous.closed).toBe(true);
    expect(provider.calls.indexOf('close:surface-1')).toBeLessThan(
      provider.calls.indexOf('create:settings:surface-2')
    );
    await manager.dispose();
  });

  it('closes through the provider, removes the record, and disposes lifecycle listeners', async () => {
    const provider = new FakeWindowProvider();
    const manager = new WindowManager(provider);
    const handle = await manager.open(descriptor({ reuse: 'focus', show: 'immediate' }));
    const closedEvents: string[] = [];
    const subscription = handle.on('closed', () => closedEvents.push('closed'));

    await handle.close('test');
    expect(provider.calls).toContain('close:surface-1');
    expect(handle.closed).toBe(true);
    expect(closedEvents).toEqual(['closed']);
    expect(provider.listeners.get('surface-1')?.get('closed')?.size).toBe(0);

    const reopened = await manager.open(descriptor({ reuse: 'focus', show: 'immediate' }));
    expect(reopened).not.toBe(handle);
    expect(provider.surfaces).toHaveLength(2);
    subscription.dispose();
    await manager.dispose();
  });
});
