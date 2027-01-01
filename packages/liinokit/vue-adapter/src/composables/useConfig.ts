import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue';
import type { DeepPartial } from '@liinokit/contracts';
import { useLiinoKit } from './useLiinoKit';

export interface UseConfigReturn<T> {
  value: Ref<T>;
  loading: Ref<boolean>;
  error: Ref<unknown>;
  update(patch: DeepPartial<T>): Promise<T>;
  replace(value: T): Promise<T>;
}

export function useConfig<T>(namespace: string, defaults: T): UseConfigReturn<T> {
  const { runtime } = useLiinoKit();
  const value = ref(defaults) as Ref<T>;
  const loading = ref(runtime.config.peek(namespace) === undefined);
  const error = ref<unknown>(null);

  const apply = (next: unknown) => {
    if (next === undefined) return;
    if (
      next !== null &&
      typeof next === 'object' &&
      !Array.isArray(next) &&
      defaults !== null &&
      typeof defaults === 'object' &&
      !Array.isArray(defaults)
    ) {
      value.value = { ...defaults, ...next } as T;
    } else {
      value.value = next as T;
    }
  };

  let stop: (() => void) | undefined;
  try {
    stop = runtime.config.subscribe<T>(
      namespace,
      (next) => {
        apply(next);
        loading.value = false;
        error.value = null;
      },
      (cause) => {
        error.value = cause;
        loading.value = false;
      }
    );
  } catch (cause) {
    error.value = cause;
    loading.value = false;
  }
  if (stop && getCurrentScope()) onScopeDispose(stop);

  const update = async (patch: DeepPartial<T>): Promise<T> => {
    error.value = null;
    try {
      const next = await runtime.config.update<T>(namespace, patch as Record<string, unknown>);
      apply(next);
      return value.value;
    } catch (cause) {
      error.value = cause;
      throw cause;
    }
  };

  const replace = async (next: T): Promise<T> => {
    error.value = null;
    try {
      const stored = await runtime.config.replace<T>(namespace, next);
      apply(stored);
      return value.value;
    } catch (cause) {
      error.value = cause;
      throw cause;
    }
  };

  return { value, loading, error, update, replace };
}
