import type { ConfigNamespace, ConfigSchema, LogLevel } from '@liinokit/contracts';
import { logLevels } from '@liinokit/contracts';

export interface AppearanceConfig {
  readonly theme: 'system' | 'light' | 'dark';
}

export interface LoggingConfig {
  readonly level: LogLevel;
}

export interface ExampleConfig {
  readonly welcomeMessage: string;
}

const THEMES = new Set(['system', 'light', 'dark']);
const LEVELS = new Set<string>(logLevels as readonly string[]);

const appearanceSchema: ConfigSchema<AppearanceConfig> = {
  validate(value) {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !('theme' in value)
    ) {
      return [{ path: 'theme', message: 'must be system, light, or dark' }];
    }
    return typeof value.theme === 'string' && THEMES.has(value.theme)
      ? []
      : [{ path: 'theme', message: 'must be system, light, or dark' }];
  },
  parse(value) {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !('theme' in value) ||
      typeof value.theme !== 'string' ||
      !THEMES.has(value.theme)
    ) {
      throw new Error('Invalid appearance configuration');
    }
    return { theme: value.theme as AppearanceConfig['theme'] };
  }
};

const loggingSchema: ConfigSchema<LoggingConfig> = {
  validate(value) {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !('level' in value)
    ) {
      return [{ path: 'level', message: 'must be debug, info, warn, or error' }];
    }
    return typeof value.level === 'string' && LEVELS.has(value.level)
      ? []
      : [{ path: 'level', message: 'must be debug, info, warn, or error' }];
  },
  parse(value) {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !('level' in value) ||
      typeof value.level !== 'string' ||
      !LEVELS.has(value.level)
    ) {
      throw new Error('Invalid logging configuration');
    }
    return { level: value.level as LogLevel };
  }
};

const exampleSchema: ConfigSchema<ExampleConfig> = {
  validate(value) {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !('welcomeMessage' in value) ||
      typeof value.welcomeMessage !== 'string' ||
      !value.welcomeMessage.trim() ||
      value.welcomeMessage.length > 200
    ) {
      return [
        {
          path: 'welcomeMessage',
          message: 'must be a non-empty string up to 200 characters'
        }
      ];
    }
    return [];
  },
  parse(value) {
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      !('welcomeMessage' in value) ||
      typeof value.welcomeMessage !== 'string' ||
      !value.welcomeMessage.trim() ||
      value.welcomeMessage.length > 200
    ) {
      throw new Error('Invalid example configuration');
    }
    return { welcomeMessage: value.welcomeMessage };
  }
};

export const appearanceNamespace: ConfigNamespace<AppearanceConfig> = {
  id: 'app.appearance',
  version: 1,
  defaults: { theme: 'system' },
  schema: appearanceSchema
};

export const loggingNamespace: ConfigNamespace<LoggingConfig> = {
  id: 'app.logging',
  version: 1,
  defaults: { level: 'info' },
  schema: loggingSchema
};

export const exampleNamespace: ConfigNamespace<ExampleConfig> = {
  id: 'app.example',
  version: 1,
  defaults: { welcomeMessage: 'Hello LiinoKit' },
  schema: exampleSchema
};

export const starterConfigNamespaces = [appearanceNamespace, loggingNamespace, exampleNamespace];
