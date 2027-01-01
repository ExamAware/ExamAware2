# HarmonyOS PC (OHOS)

本文档由AI生成，勉强能看，有问题鞭打ai解决即可。可以装一下deveco的那几个skills辅助。

ExamAware's HarmonyOS PC target is assembled from an upstream Electron OHOS runtime drop and
a small in-repo ExamAware overlay. Vendor framework sources and native binaries are not committed
to this repository; they are read from a local vendor cache and copied into a git-ignored generated
DevEco workspace.

## Repository layout

```text
platform/ohos/
├── README.md
├── vendor.json                 # pinned vendor release, archive names, layout, SHA-256
├── app/ohos_hap/**             # ExamAware overlay (only app-specific overrides)
├── .vendor-cache/              # git-ignored local vendor archive and extracted cache
└── .workspace/ohos_hap/        # git-ignored generated DevEco workspace (vendor + overlay)
```

Only `README.md`, `vendor.json`, and `app/ohos_hap/**` are tracked. Do not commit vendor framework
files, `.so` libraries, extracted runtime payloads, caches, or build output. A top-level `harmony/`
directory, if present locally, is legacy build output and user data; it is git-ignored and is not
the source of truth.

## Vendor runtime and local supply

`vendor.json` pins the Electron OHOS runtime release used for the port:

| Field          | Value                                                     |
| -------------- | --------------------------------------------------------- |
| `version`      | `37.3.0-20261113.1` (Electron 37.3.0 OHOS, Node ABI v138) |
| `archiveName`  | `v37.3.0-20261113.1-release.zip`                          |
| `innerArchive` | `libelectron_138.tar.gz`                                  |
| `vendorPath`   | `libelectron/ohos_hap`                                    |
| `sha256`       | SHA-256 of the release zip (checked before extraction)    |
| `downloadUrl`  | Primary GitHub Release URL for automatic download         |
| `downloadUrls` | Mirror URLs tried in order (primary URL included)         |

### Automatic download (recommended)

`pnpm ohos:prepare` downloads the vendor release archive automatically when no local archive,
extracted vendor, or cache exists. No per-terminal environment exports are needed: the Node scripts
load the repo-root `.env.local` automatically (copy `.env.example`; git-ignored).

- **Release asset:** `downloadUrl` in `vendor.json` points at the GitHub Release asset
  `v37.3.0-20261113.1-release.zip` under tag `ohos-vendor-37.3.0-20261113.1`.
- **Mirrors:** append URLs to `downloadUrls` in `vendor.json`; `pnpm ohos:prepare` tries them in order.
- **Cache location:** the verified archive is stored at
  `platform/ohos/.vendor-cache/v37.3.0-20261113.1-release.zip` (git-ignored), or in
  `EXAMAWARE_OHOS_VENDOR_CACHE` when set. The archive is about 354 MB and downloaded once; the
  extracted cache is reused afterwards.
- **Integrity:** HTTP redirects are followed, progress is shown, SHA-256 is verified before the
  temporary download is atomically renamed into place, and failures leave no partial archive behind.
  A current generated workspace is reused; vendor or overlay changes and `--force` refresh it. Stop
  DevEco Run/compilation before refreshing, then reload the project in DevEco Studio.
- **Maintainer action:** the GitHub Release asset must be uploaded once by a maintainer (see
  "Publishing the vendor release asset" below). Until it is published, automatic download fails with
  an actionable error and the local sources below still work.

Local sources are always checked before any download. Supported portable sources:

1. **Explicit extracted vendor:** set `OHOS_VENDOR_DIR=/path/to/extracted/libelectron/ohos_hap`
   (or its `libelectron/` parent) in `.env.local` or the environment.
2. **Explicit local archive:** set `OHOS_VENDOR_ARCHIVE=/path/to/v37.3.0-20261113.1-release.zip` in
   `.env.local` or the environment.
3. **Repo-local cache (recommended offline):** place `v37.3.0-20261113.1-release.zip` in
   `platform/ohos/.vendor-cache/v37.3.0-20261113.1-release.zip` (git-ignored); the extracted cache at
   `platform/ohos/.vendor-cache/37.3.0-20261113.1/ohos_hap` is reused automatically.
4. **Custom cache directory:** set `EXAMAWARE_OHOS_VENDOR_CACHE=/path/to/cache-dir` in `.env.local`
   and place the archive at `<cache-dir>/v37.3.0-20261113.1-release.zip` or extracted files at
   `<cache-dir>/37.3.0-20261113.1/ohos_hap`.
5. **OS user cache:** place the archive or extracted files under the user's
   `.cache/examaware/ohos/` cache directory (`<home>/.cache/examaware/ohos/`).

Download overrides:

- `OHOS_VENDOR_URL=<url>` replaces the manifest download URL for one run or in `.env.local`.
- `OHOS_VENDOR_URLS=<url1>,<url2>` replaces the URL list with mirrors tried in order.
- `OHOS_VENDOR_OFFLINE=1` disables network access and requires a local archive/vendor source.

`pnpm ohos:prepare` extracts `libelectron_138.tar.gz` from the zip using Node libraries (`adm-zip`
plus `tar`, no shell tools), verifies the SHA-256, stores the extracted `ohos_hap` under
`<cache>/37.3.0-20261113.1/ohos_hap`, then copies vendor + overlay into the generated workspace at
`platform/ohos/.workspace/ohos_hap`. If no local source exists and offline mode is not enabled, it
first downloads the archive into the cache. An archive in the repo-local cache is extracted once to
`platform/ohos/.vendor-cache/37.3.0-20261113.1/ohos_hap` and reused on later runs, so
`pnpm ohos:prepare`, `pnpm ohos:sync`, `pnpm ohos:build`, and `pnpm ohos:build:hap` work with no
environment variables. Vendor `docs/` and `lib.unstripped/` debug symbols are excluded from the cache
and workspace. The vendor runtime payload under `web_engine/src/main/resources/resfile/` is kept only
inside the generated workspace (git-ignored); `resfile/resources/app/` is reset to an empty
placeholder and later filled by the desktop resource sync.

Temporary overrides: `node packages/desktop/scripts/prepare-ohos-project.mjs --archive <path>`,
`--vendor-dir <path>`, or `--force`.

### Updating the vendor drop

1. Obtain the new Electron OHOS release archive and note its archive name, inner tar name, vendor
   path, and SHA-256.
2. Update `vendor.json` accordingly.
3. Replace the archive in the local vendor cache, or point `OHOS_VENDOR_ARCHIVE` / `OHOS_VENDOR_DIR`
   at the new drop in `.env.local` or with `--archive` / `--vendor-dir`.
4. Re-run `pnpm ohos:prepare` and compare generated vendor files with `app/ohos_hap/**`; update the
   overlay only for app-specific overrides (bundle identity, icons/strings, URL scheme, shortcuts,
   permissions).
5. Commit only `vendor.json`, `app/ohos_hap/**`, docs, and scripts; never commit vendor files or
   binaries.

### Publishing the vendor release asset (maintainers)

The automatic download expects the asset to be published once at the URL in `vendor.json`. Upload the
existing archive without committing it:

```sh
gh release create ohos-vendor-37.3.0-20261113.1 "<path-to-v37.3.0-20261113.1-release.zip>" \
  --repo ExamAware/ExamAware2 \
  --title "OHOS vendor 37.3.0-20261113.1" \
  --notes "Electron 37.3.0 OHOS runtime vendor archive."
# If the tag already exists:
gh release upload ohos-vendor-37.3.0-20261113.1 "<path-to-v37.3.0-20261113.1-release.zip>" \
  --repo ExamAware/ExamAware2
```

The archive is a release asset, not a tracked file; do not commit it.

## ExamAware overlay

`platform/ohos/app/ohos_hap/**` mirrors vendor paths and contains only files that must override the
vendor project:

- `AppScope/app.json5` — bundle name `org.examaware.desktop2`, vendor/app metadata.
- `AppScope/resources/base/element/string.json` — app name.
- `AppScope/resources/base/media/{app_icon,product_logo_32,startIcon}.png` — app icons.
- `electron/src/main/module.json5` — `examaware` URL scheme, EntryAbility window metadata, and
  removal of the vendor sample executable path metadata.
- `electron/src/main/resources/{base,en_US,zh_CN}/element/string.json` — EntryAbility label.
- `electron/src/main/resources/base/profile/shortcuts_config.json` — app bundle name for shortcuts.
- `web_engine/src/main/module.json5` — permission `usedScene` abilities point at `EntryAbility`.
- `.gitignore` and `electron/.gitignore` — keep LFS/build ignore rules compatible with the generated
  project layout.

No custom ETS source overrides are required at present; vendor ETS sources are used unchanged. Add
an override under `app/ohos_hap/**` only when the app truly needs a vendor file replacement.

## Requirements

- Node.js >= 22.22.1 and pnpm 10.18.2
- Local Electron OHOS 37.3.0 vendor archive (auto-downloaded by `pnpm ohos:prepare`; see above)
- DevEco Studio with a HarmonyOS / OpenHarmony SDK matching the vendor profile (`compatibleSdkVersion`
  `6.0.0(20)`)
- `hvigorw` (or `hvigorw.bat` on Windows) and `ohpm` (or `ohpm.bat`) from DevEco Studio
- No Git LFS is required; no vendor binaries are tracked by git.

Optional environment variables (set them once in repo-root `.env.local`, or override temporarily):

| Variable                      | Purpose                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `OHOS_VENDOR_ARCHIVE`         | Path to the vendor release zip (or direct vendor tarball)                                                               |
| `OHOS_VENDOR_DIR`             | Path to an already extracted `libelectron/ohos_hap` (or its `libelectron/` parent)                                      |
| `OHOS_VENDOR_URL`             | Replace the manifest download URL for automatic vendor download                                                         |
| `OHOS_VENDOR_URLS`            | Replace the download URL list with comma- or whitespace-separated mirrors                                               |
| `OHOS_VENDOR_OFFLINE`         | Set to `1` to disable automatic download and require a local archive/vendor source                                      |
| `EXAMAWARE_OHOS_VENDOR_CACHE` | Override the cache base directory used for archive lookup/extraction                                                    |
| `OHOS_HAP_PATH`               | Use an existing custom workspace (for `prepare`/`sync`/`build`); if missing, `prepare` creates it there                 |
| `EXAMAWARE_HMOS_OUTPUT`       | Override the unpacked desktop output (`packages/desktop/out/hmos`)                                                      |
| `DEVECO_STUDIO_HOME`          | DevEco Studio installation directory; `build-hmos-hap` also checks common OS install locations and `PATH` for `hvigorw` |
| `DEVECO_SDK_HOME`             | HarmonyOS SDK directory (defaults to `$DEVECO_STUDIO_HOME/sdk`)                                                         |

## Commands

Standard desktop development and packaging are unaffected:

```sh
pnpm install
pnpm dev
pnpm build
```

OHOS commands (run from the repository root):

```sh
# First-time setup: auto-download (if needed), extract the vendor archive, and assemble the workspace
pnpm ohos:prepare

# Assemble the generated workspace from vendor + overlay, then sync built desktop resources
pnpm ohos:sync

# Build the shared desktop app, assemble the workspace, and sync resources into it
pnpm ohos:build

# Build resources and call hvigor to assemble an unsigned HAP
pnpm ohos:build:hap

# Build resources and print DevEco Studio run instructions
pnpm ohos:dev
```

Behavior:

- `pnpm ohos:prepare` reuses a current generated workspace without resolving or downloading vendor
  files. A marker records the vendor version and a deterministic digest of overlay paths and contents;
  missing/stale markers, vendor changes, overlay changes, or `--force` trigger a refresh. Stop DevEco
  Run/compilation before a refresh, then reload the project in DevEco Studio. The workspace root
  directory is preserved during refresh, but concurrent file changes can still race.
  `--archive <path>` and `--vendor-dir <path>` override the vendor source for a single run.
- `pnpm ohos:sync` runs `prepare:ohos` first, then copies the unpacked desktop app from
  `packages/desktop/out/hmos` into
  `<workspace>/web_engine/src/main/resources/resfile/resources/app`.
- `pnpm ohos:build` runs the desktop production build, `prepare:package`, `prepare:ohos`,
  `electron-builder --dir --config.asar=false --config.directories.output=out/hmos`, then sync.
- `pnpm ohos:build:hap` chains `build:hmos` and invokes DevEco Studio's `ohpm install --all` and
  `hvigorw` in the generated workspace. The unsigned HAP is written to:
  `<workspace>/electron/build/default/outputs/default/examaware-harmonyos-pc-unsigned.hap`.
- `pnpm ohos:dev` rebuilds and syncs resources, then prints instructions to open the generated
  workspace in DevEco Studio. The OHOS runtime is a local Electron fork, so `electron-vite dev` hot
  reload is not applicable; rerun `pnpm ohos:dev` after desktop changes.
- `build-hmos-hap` locates DevEco Studio via `DEVECO_STUDIO_HOME`, common OS install locations, and
  `PATH` for `hvigorw`/`hvigorw.bat` and `ohpm`/`ohpm.bat`; it runs `ohpm install --all` before
  `hvigorw` so module dependencies (`oh_modules`) exist in the generated workspace. If the SDK,
  hvigor, or ohpm is missing it exits with an actionable error.

## Native addons (ABI v138)

Native addons such as `better-sqlite3` must be rebuilt for the OHOS Electron 37.3.0 runtime (Node
ABI v138). The vendor drop includes an `addon` guide and header archive; these are not committed.
Build the addon with the OHOS SDK LLVM toolchain (`--target=aarch64-linux-ohos`, `-D__MUSL__=1`,
`-DV8_ENABLE_CHECKS`) and the supplied headers/shim, then place the resulting
`better_sqlite3.node` into the generated workspace at:
`<workspace>/electron/libs/arm64-v8a/` and its runtime `node_modules/better-sqlite3/` under
`<workspace>/web_engine/src/main/resources/resfile/resources/app/node_modules/`. Workspace refreshes replace generated files. Keep custom addon artifacts in the local vendor cache or
re-apply them after a vendor/overlay refresh or `pnpm ohos:prepare --force`.

## Known local verification limits

`pnpm ohos:build:hap` assembles an unsigned HAP with DevEco Studio and the matching HarmonyOS SDK.
Signing, installation, and runtime behavior still require a signing configuration and a 2in1 device.
CI uses a self-hosted runner with the vendor archive supplied via `OHOS_VENDOR_ARCHIVE` (or
auto-download/pre-populated cache) and DevEco Studio installed; see `.github/workflows/ohos.yml` and
`docs/ohos-development.md`.
