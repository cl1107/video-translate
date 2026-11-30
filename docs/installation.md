# 安装与使用

## 安装 macOS 版

从 [v0.9.3 发布页](https://github.com/cl1107/video-translate/releases/tag/v0.9.3) 下载 `video-translate-v0.9.3-mac-arm64-nsh.zip` 和 `SHA256SUMS.txt`。在下载目录核对校验和，解压后将「视频翻译助手.app」拖到「应用程序」。

```sh
shasum -a 256 -c SHA256SUMS.txt
```

安装包采用 ad hoc 签名，未经 Apple 公证。若 macOS 拦截打开，可在核对来源和校验和后前往「系统设置 → 隐私与安全性」允许打开。

公开发布页上的 v0.8.2 `bundled-ffmpeg` 和 `slim` 安装包属于[历史 Electron 版本](https://github.com/cl1107/video-translate/releases/tag/v0.8.2)。NSH 的 FFmpeg、yt-dlp、Node.js 和 ASR 模型分别准备。

## 准备运行依赖

以下命令使用 Homebrew。安装后，在「设置 → 系统」的「系统与下载」区域点击「系统自检」。

| 场景                         | 依赖                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 从音视频提取音轨、转码或烧录 | `brew install ffmpeg`。请确认 `ffmpeg` 和 `ffprobe` 都能运行。                                                       |
| 识别本地音频                 | 在应用内点击「下载 SenseVoice」。识别由内置 sherpa-onnx 执行，无需 Python 或单独安装识别 CLI。                       |
| 导入在线链接                 | `brew install yt-dlp`。YouTube 链接另外需要 Node.js 22+，可用 `brew install node` 安装。                             |
| 烧录硬字幕                   | 检查 `ffmpeg -filters` 是否列出 `subtitles` 滤镜。需要时可安装带 libass 的 FFmpeg，例如 `brew install ffmpeg-full`。 |
| 翻译、润色或整理文稿         | 在「设置 → 模型」填写 OpenAI 兼容 Base URL、模型 ID 和服务要求的 API Key。可使用本机或远程服务。                     |

默认 ASR 模型目录是 `~/Library/Application Support/video-translate-nsh/models/asr/`，可用 `VIDEO_TRANSLATE_ASR_MODELS` 指定根目录。选择 Fun-ASR-Nano 时需要单独准备该模型。

模型服务的 Base URL 通常包含 `/v1`。本机 Ollama 通常使用 `http://localhost:11434/v1`，需先在 Ollama 中准备对应模型。可在应用中获取模型列表，也可直接填写模型 ID，再分别测试翻译与润色模型。

## 第一条任务

1. 在「字幕」导入本地音视频，或粘贴 yt-dlp 支持的在线链接。有匹配的平台字幕时，应用会优先采用。
2. 选择「仅提取原文」生成原文 SRT，无需配置模型服务。已有 SRT / VTT 时可直接导入校对。
3. 打开校对工作台，对照媒体修改文字与时间轴，再保存并重新导出。翻译任务可以针对单段重译。
4. 用完整转录创建新的字幕或文稿任务时，可沿用识别结果。文稿使用配置的模型整理内容并生成 Markdown 来源时间索引。
5. 需要稍后继续时，可暂停任务并在暂停完成后恢复。对于重启后恢复的任务，应用会复用与当前输入和参数匹配的检查点。

本地素材的字幕和文稿默认保存在素材旁的 `output/`。字幕输出位置可改为源文件同目录。在线素材保存在应用数据目录中，可从任务产物定位输出。使用远程模型服务时，仅发送文本及必要提示词。媒体处理与 ASR 在本机运行。

## 常见问题

- **系统自检找不到 FFmpeg**。确认 `ffmpeg -version` 和 `ffprobe -version` 可用，安装后重新运行应用的系统自检。
- **找不到 ASR 模型**。检查模型根目录和文件完整性。下载 SenseVoice 需要网络，下载失败时可在设置中重试。
- **翻译或文稿生成失败**。检查 Endpoint、模型 ID、API Key 和服务连通性，再测试对应模型。
- **在线看得到、应用下载失败**。确认 yt-dlp 和 YouTube 所需的 Node.js 可用。如果站点要求登录，先在浏览器确认视频能播放，再在「系统与下载 → 在线下载登录来源」选择对应来源，按应用提示操作后重试。

## 从源码运行与打包

桌面开发需要 Xcode Command Line Tools、[Rust / Cargo](https://rustup.rs/) 和验证过的 NSH 0.6.0，并按当前工作流准备上文运行依赖。

```sh
xcode-select --install
curl -fsSL https://nsh.dev/install.sh -o /tmp/install-nsh.sh
NSH_VERSION=v0.6.0 sh /tmp/install-nsh.sh
export PATH="$HOME/.local/bin:$PATH"
nsh --version
nsh run apps/nsh
```

以下快捷脚本需要 Node.js 22.13+ 与 pnpm 11.17.0。在终端获取 v0.9.3 源码，再从仓库根目录运行所需命令。

```sh
git clone --branch v0.9.3 https://github.com/cl1107/video-translate.git
cd video-translate
pnpm install --ignore-scripts
pnpm build:desktop
pnpm install:local --open
pnpm make:release
```

`pnpm install:local` 默认将应用安装到 `~/Applications`，也可用 `--dest /Applications` 更改，并将构建好的 `vt` 安装到 `~/.local/bin/vt`。重装会保留旧应用作为备份，运行中的目标应用需先退出。`--skip-build` 会直接使用已有的构建产物。

`pnpm make:release` 将本地 ZIP 和 `SHA256SUMS.txt` 写入 `apps/nsh/.nsh/release/v<版本>/`。CLI 的日常用法见 [README](../README.md#命令行-vt)。

## 旧版数据

NSH 默认使用 `~/Library/Application Support/video-translate-nsh/`，可用 `VIDEO_TRANSLATE_DATA_DIR` 覆盖。旧 Electron 数据库、设置和凭证需要按下列方式分别处理。

- 已导出的 SRT / VTT 可直接在字幕工作台中导入。
- 如需保留历史任务，先退出 NSH 应用，再运行下方命令。`--share-desktop` 将导入目标设为桌面任务库。源库以只读方式打开，重复导入会跳过相同任务。
- 模型服务与其他设置在 NSH 中重新配置。旧检查点与凭证不随任务导入。

```sh
pnpm vt --share-desktop import-legacy "$HOME/Library/Application Support/video-translate/video-translate.db"
```
