import type {
  CommandHandler,
  CommandMetadata,
  CommandRegistry as CommandRegistryContract,
  CommandToken,
  Disposable,
  EventBus as EventBusContract,
  EventToken
} from '@liinokit/contracts';
import { DisposableScope } from './disposable-scope.js';

interface CommandEntry {
  readonly owner: string;
  readonly handler: (args: unknown) => unknown | Promise<unknown>;
  readonly metadata?: CommandMetadata<unknown>;
}

export class CommandRegistry implements CommandRegistryContract {
  private readonly entries = new Map<symbol, CommandEntry>();
  private readonly ownerKeys = new Map<string, Set<symbol>>();

  register<TArgs, TResult>(
    token: CommandToken<TArgs, TResult>,
    handler: CommandHandler<TArgs, TResult>,
    options: { readonly owner: string; readonly metadata?: CommandMetadata<TArgs> }
  ): Disposable {
    if (!options.owner.trim()) throw new Error('Command owner cannot be empty');
    if (this.entries.has(token.key)) throw new Error(`Command already registered: ${token.id}`);
    const entry: CommandEntry = {
      owner: options.owner,
      handler: handler as (args: unknown) => unknown | Promise<unknown>,
      metadata: options.metadata as CommandMetadata<unknown> | undefined
    };
    this.entries.set(token.key, entry);
    let keys = this.ownerKeys.get(options.owner);
    if (!keys) this.ownerKeys.set(options.owner, (keys = new Set()));
    keys.add(token.key);
    let active = true;
    return {
      dispose: () => {
        if (!active) return;
        active = false;
        if (this.entries.get(token.key) !== entry) return;
        this.entries.delete(token.key);
        keys?.delete(token.key);
        if (keys?.size === 0) this.ownerKeys.delete(options.owner);
      }
    };
  }

  async execute<TArgs, TResult>(
    token: CommandToken<TArgs, TResult>,
    args: TArgs
  ): Promise<TResult> {
    const entry = this.entries.get(token.key);
    if (!entry) throw new Error(`Command not registered: ${token.id}`);
    const enabled = entry.metadata?.enabled;
    if (enabled && !enabled(args)) throw new Error(`Command is disabled: ${token.id}`);
    return (await entry.handler(args)) as TResult;
  }

  has(token: CommandToken<unknown, unknown>): boolean {
    return this.entries.has(token.key);
  }

  removeOwner(owner: string): void {
    for (const key of this.ownerKeys.get(owner) ?? []) this.entries.delete(key);
    this.ownerKeys.delete(owner);
  }
}

interface EventListenerEntry<TPayload> {
  readonly listener: (payload: TPayload) => void;
  active: boolean;
}

export class EventBus implements EventBusContract {
  private readonly listeners = new Map<symbol, Set<EventListenerEntry<unknown>>>();

  on<TPayload>(token: EventToken<TPayload>, listener: (payload: TPayload) => void): Disposable {
    const entry: EventListenerEntry<TPayload> = { listener, active: true };
    let entries = this.listeners.get(token.key);
    if (!entries) this.listeners.set(token.key, (entries = new Set()));
    entries.add(entry as EventListenerEntry<unknown>);
    return { dispose: () => this.remove(token.key, entry as EventListenerEntry<unknown>) };
  }

  once<TPayload>(token: EventToken<TPayload>, listener: (payload: TPayload) => void): Disposable {
    let subscription: Disposable | undefined;
    subscription = this.on(token, (payload) => {
      subscription?.dispose();
      listener(payload);
    });
    return subscription;
  }

  emit<TPayload>(token: EventToken<TPayload>, payload: TPayload): void {
    const snapshot = Array.from(this.listeners.get(token.key) ?? []);
    for (const entry of snapshot) {
      if (entry.active) entry.listener(payload);
    }
  }

  private remove(key: symbol, entry: EventListenerEntry<unknown>): void {
    if (!entry.active) return;
    entry.active = false;
    const entries = this.listeners.get(key);
    entries?.delete(entry);
    if (entries?.size === 0) this.listeners.delete(key);
  }
}

export class OwnedEventSubscriptions extends DisposableScope {}
