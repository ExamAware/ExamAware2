import type {
  Contribution,
  ContributionKind,
  ContributionRegisterOptions,
  ContributionRegistry as ContributionRegistryContract,
  Disposable
} from '@liinokit/contracts';

interface StoredContribution<TKind extends string, TPayload> {
  readonly value: Contribution<TKind, TPayload>;
  readonly sequence: number;
}

export class ContributionRegistry<
  TKind extends string = ContributionKind,
  TPayload = unknown
> implements ContributionRegistryContract<TKind, TPayload> {
  private readonly entries = new Map<string, StoredContribution<TKind, TPayload>>();
  private readonly listeners = new Set<() => void>();
  private sequence = 0;

  register(
    contribution: Contribution<TKind, TPayload>,
    options: ContributionRegisterOptions = {}
  ): Disposable {
    const key = this.key(contribution);
    const existing = this.entries.get(key);
    const duplicate = options.duplicate ?? 'reject';
    if (existing && duplicate === 'reject') {
      throw new Error(
        `Contribution already registered: ${contribution.owner}/${contribution.kind}/${contribution.id}`
      );
    }
    const stored = { value: Object.freeze({ ...contribution }), sequence: this.sequence++ };
    this.entries.set(key, stored);
    this.publish();
    let active = true;
    return {
      dispose: () => {
        if (!active) return;
        active = false;
        if (this.entries.get(key) !== stored) return;
        this.entries.delete(key);
        this.publish();
      }
    };
  }

  list(
    kind?: TKind,
    scope?: Contribution<TKind, TPayload>['scope']
  ): readonly Contribution<TKind, TPayload>[] {
    return Array.from(this.entries.values())
      .filter(
        ({ value }) =>
          (kind === undefined || value.kind === kind) &&
          (scope === undefined || value.scope === scope)
      )
      .sort(
        (left, right) =>
          (left.value.order ?? 0) - (right.value.order ?? 0) || left.sequence - right.sequence
      )
      .map(({ value }) => value);
  }

  removeOwner(owner: string): void {
    let changed = false;
    for (const [key, entry] of this.entries) {
      if (entry.value.owner === owner) {
        this.entries.delete(key);
        changed = true;
      }
    }
    if (changed) this.publish();
  }

  subscribe(listener: () => void): Disposable {
    this.listeners.add(listener);
    return {
      dispose: () => {
        this.listeners.delete(listener);
      }
    };
  }

  private key(entry: Contribution<TKind, TPayload>): string {
    for (const [name, value] of [
      ['owner', entry.owner],
      ['kind', entry.kind],
      ['id', entry.id]
    ] as const) {
      if (!value.trim()) throw new Error(`Contribution ${name} cannot be empty`);
    }
    return JSON.stringify([entry.owner, entry.kind, entry.id]);
  }

  private publish(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }
}
