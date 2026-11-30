# 视频翻译助手

把本地音视频或在线链接转成可校对的字幕，也可以整理成带时间索引的 Markdown 文稿。桌面端基于 Longbridge Native Shell（NSH），命令行工具 `vt` 复用同一套 Rust 处理流程。

[产品官网](https://cl1107.github.io/video-translate/) · [下载 macOS Apple Silicon 版](https://github.com/cl1107/video-translate/releases/tag/v0.9.3) · [安装与使用](docs/installation.md)

## 安装与上手

1. 下载 v0.9.3 的 NSH ZIP，核对校验和，解压后将「视频翻译助手.app」拖到「应用程序」。
2. 单独安装 FFmpeg / FFprobe。在应用设置中运行「系统自检」，需要本地语音识别时点「下载 SenseVoice」。导入在线链接另需 yt-dlp，处理 YouTube 链接需 Node.js 22+。
3. 导入一个本地音视频，选择「仅提取原文」即可生成原文 SRT。需要翻译字幕、润色或整理 Markdown 时，在设置中填写 OpenAI 兼容 Endpoint、模型 ID，以及服务要求的 API Key。

当前 NSH 安装包面向 Apple Silicon Mac。其他平台的历史 Electron 安装包见 [v0.8.2 发布页](https://github.com/cl1107/video-translate/releases/tag/v0.8.2)。硬字幕所需的 FFmpeg 滤镜、系统拦截处理和完整配置步骤见[安装与使用](docs/installation.md)。

## 字幕与文稿

| 目标             | 工作流                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 提取原文字幕     | 在线链接有匹配的站内字幕时优先采用，否则用本地 ASR 转录。仅提取原文无需配置模型服务。                                                   |
| 翻译、校对与导出 | 支持术语库、单段重译、文字与时间轴编辑及问题检查。可导出原文、译文和双语 SRT / ASS，或把字幕烧录到视频。已有 SRT / VTT 可直接导入校对。 |
| 整理可读文稿     | 用配置的模型服务把转录整理成 Markdown，文末附来源时间索引。                                                                             |
| 恢复或复用任务   | 暂停或中断后，可以复用匹配的阶段检查点与成功识别块。完整转录可用于另一个工作流，也可换目标语言重译。                                    |

媒体处理和 ASR 在本机运行。使用远程模型服务时，会发送待处理文本和必要提示词。在线素材下载与识别模型下载也需要网络。

## 命令行 `vt`

在源码仓库运行 `pnpm vt`，或执行 `pnpm install:local` 同时构建桌面应用和 CLI。脚本默认将应用安装到 `~/Applications`，将 CLI 安装到 `~/.local/bin/vt`。

```sh
export PATH="$HOME/.local/bin:$PATH"
vt --help
vt --share-desktop doctor --json
vt --share-desktop extract ./video.mp4 --json
vt --share-desktop subtitle ./video.mp4 --target-lang zh --json
vt --share-desktop document ./video.mp4 --json
```

CLI 默认使用独立数据目录。上例的 `--share-desktop` 复用桌面应用的任务库、模型目录和设置。也可用 `--data-dir` 或 `VIDEO_TRANSLATE_DATA_DIR` 指定目录。字幕翻译和文稿命令需要事先配置模型服务。

## 数据与旧版任务

NSH 默认使用 `~/Library/Application Support/video-translate-nsh/` 保存任务库、设置、模型与检查点。本地素材的字幕和文稿默认写入素材旁的 `output/`，字幕也可在设置中改为写入源文件同目录。

从 Electron 升级时，可导入旧版导出的 SRT / VTT，也可用 `vt --share-desktop import-legacy` 将旧任务导入桌面任务库。旧库只读，设置和模型服务凭证需要重新配置。完整命令见[旧版数据导入](docs/installation.md#旧版数据)。

## 从源码开发

桌面源码位于 `apps/nsh`，Rust 负责领域逻辑、存储与处理流水线，TSX 负责界面。`apps/landing` 是官网，`apps/desktop` 保留历史 Electron 实现。

桌面开发需要 Xcode Command Line Tools、Rust / Cargo 和项目验证过的 NSH 0.6.0。仓库脚本与官网需要 Node.js 22.13+ 和 pnpm 11.17.0。工具链安装命令见[从源码运行与打包](docs/installation.md#从源码运行与打包)。

```sh
pnpm install --ignore-scripts
pnpm dev:desktop
pnpm dev:landing
pnpm build:landing
nsh check apps/nsh
nsh test apps/nsh
```

`pnpm build:desktop` 在 `apps/nsh/.nsh/out/` 生成应用。`pnpm make:release` 在 `apps/nsh/.nsh/release/` 生成本地分发包和校验和。GitHub Release 由版本标签触发的工作流发布，官网源码推送到 `main` 后由 GitHub Pages 工作流部署。

更多桌面开发细节见 [NSH 开发说明](apps/nsh/README.md)。
