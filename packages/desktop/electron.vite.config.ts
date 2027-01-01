import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import vueDevTools from 'vite-plugin-vue-devtools'

import AutoImport from 'unplugin-auto-import/vite'
import Components from 'unplugin-vue-components/vite'
import { TDesignResolver } from 'unplugin-vue-components/resolvers'

const GIT_HASH_ENV_KEYS = [
  'VITE_GIT_HASH',
  'VITE_APP_GIT_HASH',
  'EXAMAWARE_GIT_HASH',
  'GITHUB_SHA',
  'GIT_COMMIT_SHA',
  'GIT_COMMIT',
  'COMMIT_SHA',
  'npm_package_gitHead'
] as const

export function resolveBuildGitHash(env: NodeJS.ProcessEnv = process.env): string {
  for (const key of GIT_HASH_ENV_KEYS) {
    const value = env[key]?.trim()
    if (value) return value
  }

  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: resolve(__dirname, '../..'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch {
    return ''
  }
}

const LOCAL_CONTROL_PROTOCOL_ENV = 'EXAMAWARE_CONTROL_PROTOCOL_SRC'

interface LocalControlProtocolSource {
  packageRoot: string
  index: string
  examConfig: string
}

function resolveLocalControlProtocol(
  env: NodeJS.ProcessEnv = process.env
): LocalControlProtocolSource | null {
  const configured = env[LOCAL_CONTROL_PROTOCOL_ENV]?.trim()
  if (!configured) return null

  const target = resolve(configured)
  const indexPath = target.endsWith('.ts') ? target : resolve(target, 'index.ts')
  if (!existsSync(indexPath)) {
    throw new Error(
      `${LOCAL_CONTROL_PROTOCOL_ENV} 指向的控制协议源码不存在: ${indexPath} ` +
        '(应指向 packages/control-protocol/src 或其 index.ts)'
    )
  }

  const sourceDir = resolve(indexPath, '..')
  return {
    packageRoot: resolve(sourceDir, '..'),
    index: indexPath,
    examConfig: resolve(sourceDir, 'exam-config.ts')
  }
}

export default defineConfig(({ mode }) => {
  const isProduction = mode === 'production'
  const localControlProtocol = resolveLocalControlProtocol()
  const localControlProtocolAliases = localControlProtocol
    ? [
        {
          find: '@dsz-examaware/control-protocol/exam-config',
          replacement: localControlProtocol.examConfig
        },
        {
          find: '@dsz-examaware/control-protocol',
          replacement: localControlProtocol.index
        }
      ]
    : []
  const bundledDependencies = [
    '@dsz-examaware/core',
    '@dsz-examaware/player',
    '@dsz-examaware/rpc',
    ...(localControlProtocol ? ['@dsz-examaware/control-protocol'] : [])
  ]
  const buildConstants = {
    __EXAMAWARE_GIT_HASH__: JSON.stringify(resolveBuildGitHash())
  }

  return {
    main: {
      define: buildConstants,
      plugins: [
        externalizeDepsPlugin({
          exclude: bundledDependencies
        })
      ],
      resolve: {
        alias: [
          { find: '@app/package.json', replacement: resolve(__dirname, 'package.json') },
          ...localControlProtocolAliases,
          ...(!isProduction
            ? [{ find: '@dsz-examaware/rpc', replacement: resolve(__dirname, '../rpc/src') }]
            : [])
        ]
      },
      build: {
        outDir: 'dist/main',
        lib: {
          entry: resolve(__dirname, 'src/main/index.ts')
        },
        minify: isProduction,
        sourcemap: !isProduction,
        rollupOptions: {
          external: ['electron', 'node:*']
        }
      }
    },
    preload: {
      define: buildConstants,
      plugins: [
        externalizeDepsPlugin({
          exclude: bundledDependencies
        })
      ],
      resolve: {
        alias: [
          { find: '@app/package.json', replacement: resolve(__dirname, 'package.json') },
          ...localControlProtocolAliases,
          ...(!isProduction
            ? [{ find: '@dsz-examaware/rpc', replacement: resolve(__dirname, '../rpc/src') }]
            : [])
        ]
      },
      build: {
        outDir: 'dist/preload',
        lib: {
          entry: resolve(__dirname, 'src/preload/index.ts')
        },
        minify: isProduction,
        sourcemap: !isProduction,
        rollupOptions: {
          external: ['electron', 'node:*']
        }
      }
    },
    renderer: {
      define: buildConstants,
      root: 'src/renderer',
      build: {
        outDir: 'dist/renderer',
        minify: isProduction,
        sourcemap: !isProduction,
        rollupOptions: {
          input: [
            resolve(__dirname, 'src/renderer/index.html'),
            resolve(__dirname, 'src/renderer/win7-about.html')
          ]
        }
      },
      resolve: {
        preserveSymlinks: true,
        alias: [
          ...(!isProduction
            ? [
                {
                  find: '@dsz-examaware/player/dist/player.css',
                  replacement: resolve('src/renderer/src/assets/player.css')
                },
                { find: '@dsz-examaware/player', replacement: resolve(__dirname, '../player/src') },
                { find: '@dsz-examaware/core', replacement: resolve(__dirname, '../core/src') },
                { find: '@dsz-examaware/rpc', replacement: resolve(__dirname, '../rpc/src') }
              ]
            : []),
          ...localControlProtocolAliases,
          { find: '@app/package.json', replacement: resolve(__dirname, 'package.json') },
          { find: '@renderer', replacement: resolve('src/renderer/src') },
          { find: '@', replacement: resolve('src/renderer/src') }
        ]
      },
      ...(localControlProtocol
        ? {
            server: {
              fs: {
                allow: [
                  resolve(__dirname, '../..'),
                  resolve(localControlProtocol.packageRoot, '../..')
                ]
              }
            }
          }
        : {}),
      assetsInclude: ['**/*.ttf', '**/*.woff', '**/*.woff2', '**/*.otf'],
      plugins: [
        vue({
          script: {
            // 在生产模式下禁用类型检查以加快构建速度
            defineModel: true,
            propsDestructure: true
          }
        }),
        vueJsx(),
        // 只在开发模式下启用 vueDevTools
        !isProduction && vueDevTools(),
        AutoImport({
          resolvers: [
            TDesignResolver({
              library: 'vue-next'
            })
          ],
          // 在生产模式下禁用类型生成
          dts: !isProduction
        }),
        Components({
          resolvers: [
            TDesignResolver({
              library: 'vue-next'
            })
          ],
          // 在生产模式下禁用类型生成
          dts: !isProduction
        })
      ].filter(Boolean)
    }
  }
})
