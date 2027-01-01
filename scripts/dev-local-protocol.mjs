#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLocalEnv } from './load-local-env.mjs';
import { createCliUI } from './lib/cli-ui.mjs';

loadLocalEnv();

const ENV_KEY = 'EXAMAWARE_CONTROL_PROTOCOL_SRC';
const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
const defaultSourceDir = resolve(
  repoRoot,
  '../ExamAware2-Projects/examaware-control/packages/control-protocol/src'
);

const USAGE = `用法:
  node scripts/dev-local-protocol.mjs [electron-vite 参数...]

说明:
  校验本地控制协议源码后启动桌面端开发服务器（等价于 pnpm desktop:dev），
  但通过 ${ENV_KEY} 让 main / preload / renderer 直接使用本地源码。

环境变量:
  ${ENV_KEY}
    控制协议源码入口（index.ts 或包含 index.ts 的 src 目录）。
    默认: ../ExamAware2-Projects/examaware-control/packages/control-protocol/src

参数:
  -h, --help    显示本帮助
  --            其后的参数原样传给 electron-vite dev

示例:
  node scripts/dev-local-protocol.mjs
  node scripts/dev-local-protocol.mjs --inspect 5858 --remoteDebuggingPort 9222
`;

const rawArgs = process.argv.slice(2);
if (rawArgs[0] === '--help' || rawArgs[0] === '-h') {
  process.stdout.write(USAGE);
  process.exit(0);
}
const forwardedArgs = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs;

function resolveProtocolEntry() {
  const configured = process.env[ENV_KEY]?.trim();
  const target = configured ? resolve(configured) : defaultSourceDir;

  if (!existsSync(target)) {
    const hint = configured
      ? `环境变量 ${ENV_KEY} 指定的路径不存在`
      : '默认的控制协议源码目录不存在';
    throw new Error(`${hint}: ${target}`);
  }

  const targetStat = statSync(target);
  const entry = targetStat.isDirectory() ? join(target, 'index.ts') : target;
  if (!targetStat.isFile() && !targetStat.isDirectory()) {
    throw new Error(`控制协议源码路径不是文件或目录: ${target}`);
  }
  if (!existsSync(entry)) {
    throw new Error(`控制协议源码入口不存在: ${entry}（应指向 src 目录或其 index.ts）`);
  }
  if (!statSync(entry).isFile()) {
    throw new Error(`控制协议源码入口不是文件: ${entry}`);
  }

  return resolve(entry);
}

const ui = createCliUI({
  name: 'dev-local-protocol',
  title: 'ExamAware | 本地控制协议开发模式'
});

const configuredSource = process.env[ENV_KEY]?.trim();

ui.header([
  `仓库: ${repoRoot}`,
  `控制协议源码: ${
    configuredSource
      ? `${configuredSource}（来自 ${ENV_KEY}）`
      : `${defaultSourceDir}（默认）`
  }`
]);

const validationStep = ui.startStep('校验本地控制协议源码');
let protocolEntry;
try {
  protocolEntry = resolveProtocolEntry();
  validationStep.succeed(protocolEntry);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  validationStep.fail(message);
  const hints = configuredSource
    ? [
        `检查 ${ENV_KEY} 是否指向控制协议 src 目录或其 index.ts`,
        '可在仓库根目录 .env.local 中修正该变量',
        '运行 node scripts/dev-local-protocol.mjs --help 查看用法'
      ]
    : [
        `将 examaware-control 仓库克隆到 ${defaultSourceDir}，或在 .env.local 中设置 ${ENV_KEY}`,
        '运行 node scripts/dev-local-protocol.mjs --help 查看用法'
      ];
  ui.error(message, hints);
  process.exitCode = 1;
}

if (protocolEntry) {
  const env = { ...process.env, [ENV_KEY]: protocolEntry };
  const pnpmArgs = ['--filter', '@dsz-examaware/desktop', 'run', 'dev'];
  if (forwardedArgs.length > 0) {
    pnpmArgs.push('--', ...forwardedArgs);
  }

  ui.success(
    '启动桌面端开发服务器（使用本地控制协议源码）',
    [
      `控制协议源码: ${protocolEntry}`,
      `目标命令: pnpm ${pnpmArgs.join(' ')}`,
      `${ENV_KEY}=${protocolEntry}`
    ],
    ['按 Ctrl+C 停止开发服务器']
  );

  const child = spawn('pnpm', pnpmArgs, {
    cwd: repoRoot,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });

  let terminatingSignal = null;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      terminatingSignal = signal;
      if (!child.killed) child.kill(signal);
    });
  }

  child.once('error', (error) => {
    ui.error(`启动 pnpm 失败: ${error.message}`, ['确认已安装 pnpm 并在 PATH 中可用。']);
    process.exitCode = 1;
  });

  child.once('exit', (code, signal) => {
    const effectiveSignal = signal ?? terminatingSignal;
    if (typeof code === 'number') {
      process.exitCode = code;
      return;
    }
    if (effectiveSignal === 'SIGINT') process.exitCode = 130;
    else if (effectiveSignal === 'SIGTERM') process.exitCode = 143;
    else process.exitCode = 1;
  });
}
