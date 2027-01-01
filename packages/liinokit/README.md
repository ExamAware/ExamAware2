# LiinoKit

LiinoKit is a neutral desktop application foundation extracted inside this monorepo. It provides
contracts, an Electron main/preload adapter, a browser-safe renderer runtime, a Vue 3/TDesign
shell adapter, and a starter application. It contains no ExamAware business APIs or branding.

## Packages

| Package                                            | Direction and responsibilities                                                                                                                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@liinokit/contracts`](./contracts)               | Zero-runtime-dependency contracts: tokens, lifecycle, config, contributions, windows, platform capabilities, logging, deep-link parsing, bridge DTOs                                         |
| [`@liinokit/host`](./host)                         | Generic host runtime: DI, `HostBuilder`/`AppHost`, config service, window manager core, commands, events, contributions; no Electron or Vue runtime dependency                               |
| [`@liinokit/electron-adapter`](./electron-adapter) | Electron main/preload adapter: runtime, window provider, IPC bridge, platform services, logging service, deep-link service; Electron is a peer dependency                                    |
| [`@liinokit/renderer`](./renderer)                 | Browser-safe renderer runtime: `window.liinokit` bridge access, config store, logging client, deep-link dispatch                                                                             |
| [`@liinokit/vue-adapter`](./vue-adapter)           | Vue 3 + TDesign shell adapter: app factory, window frame/controls, settings shell/pages, logs/home/about views, deep-link route matching; Vue, Vue Router, and TDesign are peer dependencies |

Dependency direction:

```text
contracts
  ├── host ────────────── electron-adapter
  ├── renderer ────────── vue-adapter
  └── electron-adapter / vue-adapter (type/runtime contracts)
```

Framework packages must not import `@dsz-examaware/*`. Electron and Vue are only used by their
adapters as peer integrations. Platform adapters, renderer runtime, and the Vue shell expose
typed operations instead of raw Electron objects.

## Quick commands

Run from the repository root:

```sh
pnpm liinokit:build
pnpm liinokit:typecheck
pnpm liinokit:test
pnpm --filter @liinokit/vue-adapter test
pnpm liinokit:starter:dev
pnpm liinokit:starter:build
pnpm liinokit:starter:typecheck
```

## Documentation

- [`@liinokit/electron-adapter` README](./electron-adapter/README.md): runtime, deep-link, bridge,
  and security behavior
- [LiinoKit Starter README](../../examples/liinokit-starter/README.md): quickstart, app
  customization, adding pages/settings/config/deep links, bridge API, and copy-as-new-project guide

## Current scope

Implemented foundation: contracts, host runtime, Electron adapter, renderer client, Vue/TDesign
shell adapter, starter app, and focused unit tests. Deferred: plugin-host/plugin runtime
integration, additional platform adapters, packaging templates, and publishing/migration of
remaining framework phases.
