export interface LiinoKitNavItem {
  id: string;
  label: string;
  to: string;
  icon?: string;
  order?: number;
}

export interface RegisteredNavItem extends LiinoKitNavItem {
  order: number;
}

export class NavigationRegistry {
  private readonly items = new Map<string, RegisteredNavItem>();
  private readonly listeners = new Set<() => void>();

  register(item: LiinoKitNavItem): () => void {
    const entry: RegisteredNavItem = { ...item, order: item.order ?? 100 };
    this.items.set(item.id, entry);
    this.notify();
    return () => {
      if (this.items.get(item.id) === entry) this.unregister(item.id);
    };
  }

  unregister(id: string): void {
    if (!this.items.delete(id)) return;
    this.notify();
  }

  get(id: string): RegisteredNavItem | undefined {
    return this.items.get(id);
  }

  list(): RegisteredNavItem[] {
    return [...this.items.values()].sort((left, right) => left.order - right.order);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.items.clear();
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('LiinoKit navigation registry listener failed', error);
      }
    }
  }
}
