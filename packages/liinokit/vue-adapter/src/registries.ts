import { markRaw, type Component } from 'vue';

export type SettingsComponentLoader = () => Promise<Component | { default: Component }>;

export interface LiinoKitSettingsPage {
  id: string;
  title: string;
  label?: string;
  icon?: string;
  order?: number;
  component: Component | SettingsComponentLoader;
}

export interface RegisteredSettingsPage {
  id: string;
  title: string;
  label: string;
  icon?: string;
  order: number;
  path: string;
  component: Component | SettingsComponentLoader;
}

function isLoader(value: Component | SettingsComponentLoader): value is SettingsComponentLoader {
  return (
    typeof value === 'function' &&
    !('setup' in value) &&
    !('render' in value) &&
    !('__vccOpts' in value)
  );
}

export class SettingsRegistry {
  private readonly pages = new Map<string, RegisteredSettingsPage>();
  private readonly listeners = new Set<() => void>();

  register(page: LiinoKitSettingsPage): () => void {
    const entry: RegisteredSettingsPage = {
      ...page,
      label: page.label ?? page.title,
      order: page.order ?? 100,
      path: `/settings/${page.id}`
    };
    if (isLoader(entry.component)) entry.component = markRaw(entry.component);
    this.pages.set(page.id, entry);
    this.notify();
    return () => {
      if (this.pages.get(page.id) === entry) this.unregister(page.id);
    };
  }

  unregister(id: string): void {
    if (!this.pages.delete(id)) return;
    this.notify();
  }

  get(id: string): RegisteredSettingsPage | undefined {
    return this.pages.get(id);
  }

  list(): RegisteredSettingsPage[] {
    return [...this.pages.values()].sort((left, right) => left.order - right.order);
  }

  async resolve(id: string): Promise<Component | undefined> {
    const page = this.pages.get(id);
    if (!page) return undefined;
    const component = page.component;
    if (!isLoader(component)) return markRaw(component as Component);
    const loaded = await component();
    return markRaw(('default' in loaded ? loaded.default : loaded) as Component);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.pages.clear();
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('LiinoKit settings registry listener failed', error);
      }
    }
  }
}
