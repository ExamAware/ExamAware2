export interface HomeAction {
  label: string;
  description?: string;
  to: string;
}

export interface LiinoKitBuiltinRoute {
  path: string;
  title: string;
  label?: string;
  description?: string;
  deepLink?: string | string[];
}

export interface LiinoKitSettingsPageDescriptor {
  id: string;
  title: string;
}

export interface LiinoKitShellOptions {
  home: LiinoKitBuiltinRoute;
  settings: LiinoKitBuiltinRoute & { defaultPage: string };
  logs: LiinoKitBuiltinRoute;
  settingsPages: {
    appearance: LiinoKitSettingsPageDescriptor;
    logging: LiinoKitSettingsPageDescriptor;
    about: LiinoKitSettingsPageDescriptor;
  };
  notFoundTitle: string;
}
