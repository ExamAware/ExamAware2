export const WINDOW_ID_ARG_PREFIX = '--liinokit-window-id=';

export const channels = {
  app: {
    info: 'liinokit:app:info',
    platform: 'liinokit:app:platform',
    openExternal: 'liinokit:app:open-external'
  },
  config: {
    get: 'liinokit:config:get',
    update: 'liinokit:config:update',
    replace: 'liinokit:config:replace',
    changed: 'liinokit:config:changed'
  },
  logging: {
    push: 'liinokit:logging:push',
    list: 'liinokit:logging:list',
    clear: 'liinokit:logging:clear',
    openDirectory: 'liinokit:logging:open-directory',
    entry: 'liinokit:logging:entry'
  },
  windows: {
    ready: 'liinokit:windows:ready',
    minimize: 'liinokit:windows:minimize',
    toggleMaximize: 'liinokit:windows:toggle-maximize',
    close: 'liinokit:windows:close',
    isMaximized: 'liinokit:windows:is-maximized',
    maximized: 'liinokit:windows:maximized',
    unmaximized: 'liinokit:windows:unmaximized'
  },
  deepLinks: {
    opened: 'liinokit:deep-links:opened',
    dispatch: 'liinokit:deep-links:dispatch'
  }
} as const;
