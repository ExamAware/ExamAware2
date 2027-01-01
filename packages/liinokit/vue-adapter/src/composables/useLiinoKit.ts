import { inject } from 'vue';
import { liinoKitContextKey, type LiinoKitContext } from '../context';

export function useLiinoKit(): LiinoKitContext {
  const context = inject(liinoKitContextKey);
  if (!context) {
    throw new Error('LiinoKit Vue context is missing; create the app with createLiinoKitApp()');
  }
  return context;
}

export { liinoKitContextKey };
export type { LiinoKitContext };
