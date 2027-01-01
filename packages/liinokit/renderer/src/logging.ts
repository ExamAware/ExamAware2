import type { LogEntry, LogFilter, LoggingBridge, RendererLogInput } from '@liinokit/contracts';

export interface RendererLoggingClient {
  list(filter?: LogFilter): Promise<readonly LogEntry[]>;
  push(input: RendererLogInput): void;
  clear(): Promise<void>;
  openDirectory(): Promise<void>;
  subscribe(listener: (entry: LogEntry) => void): () => void;
}

export function createLoggingClient(bridge: LoggingBridge): RendererLoggingClient {
  return {
    list: (filter) => bridge.list(filter),
    push: (input) => bridge.push(input),
    clear: () => bridge.clear(),
    openDirectory: () => bridge.openDirectory(),
    subscribe: (listener) => bridge.onEntry(listener)
  };
}
