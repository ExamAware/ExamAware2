export interface ConfigValidationIssue {
  path: string;
  message: string;
  code?: string;
}

export interface ConfigSchema<T> {
  validate(value: unknown): readonly ConfigValidationIssue[];
  parse(value: unknown): T;
  migrate?(fromVersion: number, value: unknown): unknown;
}

export interface ConfigNamespace<T> {
  readonly id: string;
  readonly version: number;
  readonly defaults: T;
  readonly schema: ConfigSchema<T>;
}

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface ConfigChangeEvent<T = unknown> {
  readonly namespace: string;
  readonly previous: Readonly<T>;
  readonly current: Readonly<T>;
  readonly revision: number;
}

export type ConfigWriteOperation = 'update' | 'replace' | 'migration';

export interface ConfigWriteRequest<T = unknown> {
  readonly namespace: string;
  readonly operation: ConfigWriteOperation;
  readonly previous?: Readonly<T>;
  readonly next: Readonly<T>;
}

export type ConfigWritePolicyResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason?: string };

export type ConfigWritePolicy = (
  request: ConfigWriteRequest
) => ConfigWritePolicyResult | Promise<ConfigWritePolicyResult>;

export interface ConfigHandle<T> {
  readonly id: string;
  get(): Readonly<T>;
  update(patch: DeepPartial<T>): Promise<void>;
  replace(value: T): Promise<void>;
  onChanged(listener: (event: ConfigChangeEvent<T>) => void): () => void;
}

export interface ConfigBackend {
  load(): Promise<unknown>;
  save(snapshot: unknown): Promise<void>;
  flush(): Promise<void>;
  close?(): Promise<void>;
}

export interface ConfigService {
  register<T>(namespace: ConfigNamespace<T>): Promise<ConfigHandle<T>>;
  addWritePolicy(policy: ConfigWritePolicy): () => void;
  flush(): Promise<void>;
  dispose(): Promise<void>;
}
