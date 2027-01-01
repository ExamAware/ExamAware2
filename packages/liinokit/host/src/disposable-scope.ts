import type { Disposable, DisposableLike } from '@liinokit/contracts';

function toDisposable(value: DisposableLike): Disposable {
  return typeof value === 'function' ? { dispose: value } : value;
}

export class DisposableScope implements Disposable {
  private readonly resources: Disposable[] = [];
  private disposePromise: Promise<void> | undefined;
  private disposedState = false;

  get disposed(): boolean {
    return this.disposedState;
  }

  add<T extends DisposableLike>(value: T): T {
    if (this.disposedState) throw new Error('Cannot add a resource to a disposed scope');
    this.resources.push(toDisposable(value));
    return value;
  }

  defer(dispose: () => void | Promise<void>): () => void | Promise<void> {
    this.add(dispose);
    return dispose;
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposedState = true;
    this.disposePromise = this.disposeAll();
    return this.disposePromise;
  }

  private async disposeAll(): Promise<void> {
    const errors: unknown[] = [];
    for (let index = this.resources.length - 1; index >= 0; index -= 1) {
      try {
        await this.resources[index].dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    this.resources.length = 0;
    if (errors.length > 0)
      throw new AggregateError(errors, 'One or more scoped resources failed to dispose');
  }
}
