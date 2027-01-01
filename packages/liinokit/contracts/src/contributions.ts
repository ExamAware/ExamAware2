import type { Awaitable, Disposable, ServiceToken } from './lifecycle.js';

export interface ContributionKinds {}

export type ContributionKind = keyof ContributionKinds extends never
  ? string
  : Extract<keyof ContributionKinds, string>;

export type ContributionScope = 'app' | `window:${string}`;

export interface Contribution<TKind extends string = string, TPayload = unknown> {
  readonly kind: TKind;
  readonly owner: string;
  readonly id: string;
  readonly order?: number;
  readonly scope: ContributionScope;
  readonly payload: TPayload;
}

export type DuplicateContributionPolicy = 'reject' | 'replace';

export interface ContributionRegisterOptions {
  readonly duplicate?: DuplicateContributionPolicy;
}

export interface ContributionRegistry<TKind extends string = string, TPayload = unknown> {
  register(
    contribution: Contribution<TKind, TPayload>,
    options?: ContributionRegisterOptions
  ): Disposable;
  list(kind?: TKind, scope?: ContributionScope): readonly Contribution<TKind, TPayload>[];
  removeOwner(owner: string): void;
  subscribe(listener: () => void): Disposable;
}

export interface CommandToken<TArgs = void, TResult = void> {
  readonly id: string;
  readonly key: symbol;
  readonly __commandType?: { readonly args: TArgs; readonly result: TResult };
}

export function createCommandToken<TArgs = void, TResult = void>(
  id: string
): CommandToken<TArgs, TResult> {
  const normalized = id.trim();
  if (!normalized) throw new Error('Command token id cannot be empty');
  return Object.freeze({ id: normalized, key: Symbol(normalized) });
}

export interface CommandMetadata<TArgs = void> {
  readonly title?: string;
  readonly description?: string;
  readonly enabled?: (args: TArgs) => boolean;
}

export type CommandHandler<TArgs, TResult> = (args: TArgs) => Awaitable<TResult>;

export interface CommandRegistrationOptions<TArgs = void> {
  readonly owner: string;
  readonly metadata?: CommandMetadata<TArgs>;
}

export interface CommandRegistry {
  register<TArgs, TResult>(
    token: CommandToken<TArgs, TResult>,
    handler: CommandHandler<TArgs, TResult>,
    options: CommandRegistrationOptions<TArgs>
  ): Disposable;
  execute<TArgs, TResult>(token: CommandToken<TArgs, TResult>, args: TArgs): Promise<TResult>;
  has(token: CommandToken<unknown, unknown>): boolean;
  removeOwner(owner: string): void;
}

export interface EventToken<TPayload = void> {
  readonly id: string;
  readonly key: symbol;
  readonly __eventType?: TPayload;
}

export function createEventToken<TPayload = void>(id: string): EventToken<TPayload> {
  const normalized = id.trim();
  if (!normalized) throw new Error('Event token id cannot be empty');
  return Object.freeze({ id: normalized, key: Symbol(normalized) });
}

export interface EventBus {
  on<TPayload>(token: EventToken<TPayload>, listener: (payload: TPayload) => void): Disposable;
  once<TPayload>(token: EventToken<TPayload>, listener: (payload: TPayload) => void): Disposable;
  emit<TPayload>(token: EventToken<TPayload>, payload: TPayload): void;
  removeOwner?(owner: string): void;
}

export type ContributionToken<TPayload = unknown> = ServiceToken<TPayload>;
