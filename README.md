# 数字人

在 Apple 芯片 Mac 上用人物照片或参考视频、口播稿和音色生成 MP4。工作台通过 LTX‑2.5 渲染视频，支持本地 Qwen 配音和可选的 Fish Audio 云端配音。

## 安装

准备 Node.js 24、pnpm 和 DeepSeek Harness Web `0.2.2-rc.1`。在仓库根目录打包，用绝对路径将产物安装到 Web 配置。若使用 Harness 源码版，在 Harness 根目录用 `pnpm dsh` 代替下方的 `dsh`。

```sh
npm pack --ignore-scripts
dsh plugin --profile web add --ignore-scripts "$PWD/deepseek-ai-dsh-digital-human-0.2.2-rc.1.tgz"
dsh web
```

如果当前 Web 进程未加载新插件，重启 Web 后再打开工作台。

## 首次使用

1. 准备 Git、FFmpeg（含 ffprobe）和 Python 3.11、3.12。打开侧栏的「数字人」，复制页面展示的本机初始化命令。在命令末尾加 `--plan` 可先查看下载清单。模型和运行环境需要数十 GB 空间。
2. 初始化完成后重新启用插件。上传有使用权限的人像素材，填写口播稿，选择音色后生成。可先试听配音，再用确认过的音频生成视频。
3. 成片可在工作台播放或下载。Fish Audio 需在「设置 → 数字人」填入自己的 Key。云端配音会将所选音色参数及文案发送给 Fish Audio。

模型、音色和生成任务默认保存在 `$DSH_HOME/digital-human/`。视频使用 `hey-gen/outputs/` 子目录。

## 源码与构建

[src](src/) 保存 TypeScript 和前端源码，[lib](lib/) 保存打包产物。要重新构建，在单独的 Harness `0.2.2-rc.1` 源码检出中，将本仓的 `src/`、`locale/`、`cordis.patch.yml` 和 [development](development/) 中的工作区清单与构建配置放入 `packages/experimental/digital-human/`。如果仓库带有 `runtime/` 或 `skills/`，也将这些目录放到同一位置。在 Harness 根目录安装依赖并运行 `pnpm run build:artifacts`。独立仓使用精确版本的发布清单，工作区配置由 Harness 仓库解析。

[MIT 许可证](LICENSE)。

## 署名

黄啊码负责此 Harness 插件的打包与维护，微信号为 `ama-huangama`。
