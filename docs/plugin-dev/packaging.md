# 打包与分发

ExamAware 插件可打包为 `.ea2x`，便于在目标设备快速安装。

## 打包步骤

```bash
# 在插件根目录执行：确保产物已构建，然后打包
pnpm build
pnpm pack
# 或直接调用 SDK 提供的打包脚本
pnpm dlx @dsz-examaware/plugin-sdk pack-examaware-plugin
```

- 打包脚本必须在包含 `package.json`（带有 `examaware` 字段）的插件根目录运行，且 `dist/` 已存在。
- 无需传参：输出文件固定为 `dist/<插件名>-<版本>.ea2x`。

## 包内结构

```
dist/<插件名>-<版本>.ea2x
├── package.json
├── README.md          # 存在时打入
├── schema.json        # settings.schema 指向时打入
├── LICENSE            # 插件根目录存在许可证文件时打入（大小写不敏感）
└── dist/
    ├─ main/...
    └─ renderer/...
```

## 分发与安装

- 在设置页选择“插件包 (.ea2x)”安装。
- 软件会校验依赖并解压到用户插件目录，随后按依赖顺序加载。

## 版本与兼容性

- 遵循语义化版本，记录破坏性变更。
- 如果依赖宿主提供的服务，请在 README 中标注最低宿主版本。
