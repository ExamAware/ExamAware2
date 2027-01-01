export const logLevels = ['debug', 'info', 'warn', 'error'] as const;

export type LogLevel = (typeof logLevels)[number];

export interface LogEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly level: LogLevel;
  readonly source: string;
  readonly message: string;
  readonly detail?: unknown;
}

export interface RendererLogInput {
  readonly level: LogLevel;
  readonly message: string;
  readonly source?: string;
  readonly detail?: unknown;
  readonly timestamp?: string;
}

export interface LogFilter {
  readonly level?: LogLevel | 'all';
  readonly source?: string;
  readonly search?: string;
  readonly limit?: number;
}
