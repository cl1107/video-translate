import {
  BookOpen,
  Download,
  FileVideo,
  HardDrive,
  Languages,
  Link2,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { CopyCodeBlock } from '../components/CopyCodeBlock'
import { DownloadCta } from '../components/DownloadCta'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import {
  APP_VERSION,
  LEGACY_APP_VERSION,
  nshChecksumUrl,
  nshDownloadUrl,
  nshWindowsDownloadUrl,
  nshReleaseUrl,
  releaseUrl,
  repositoryUrl,
} from '../site'

const toc = [
  { id: 'overview', label: '依赖概览' },
  { id: 'install-app', label: '安装应用' },
  { id: 'ffmpeg', label: 'FFmpeg' },
  { id: 'ytdlp', label: '在线链接' },
  { id: 'asr', label: '语音识别' },
  { id: 'ollama', label: '模型服务' },
  { id: 'usage', label: '第一条任务' },
  { id: 'cli', label: '命令行与源码' },
  { id: 'packages', label: '旧版数据' },
  { id: 'faq', label: '常见问题' },
]

export function DocsPage() {
  const [activeId, setActiveId] = useState('overview')

  useEffect(() => {
    const previousTitle = document.title
    document.title = '安装与使用｜视频翻译助手'

    const observer = new IntersectionObserver(
      entries => {
        const visible = entries.find(entry => entry.isIntersecting)
        if (visible) setActiveId(visible.target.id)
      },
      { rootMargin: '-12% 0px -66% 0px' }
    )
    for (const { id } of toc) {
      const section = document.getElementById(id)
      if (section) observer.observe(section)
    }

    return () => {
      observer.disconnect()
      document.title = previousTitle
    }
  }, [])

  return (
    <div className="page-shell docs-shell">
      <SiteHeader variant="docs" />

      <main>
        <section className="docs-hero">
          <div className="container">
            <p className="docs-badge">
              <BookOpen size={14} aria-hidden />
              <span>NSH 安装与配置指南 · v{APP_VERSION}</span>
            </p>
            <h1>安装与配置，完成第一条任务。</h1>
            <p className="docs-lead">
              安装 Native Shell 桌面应用与 FFmpeg 即可导入本地素材；在设置里准备
              SenseVoice 识别模型，并按需接入本地或远程 OpenAI 兼容模型服务。
            </p>
            <DownloadCta
              appearance="primary"
              className="docs-download"
              secondary={
                <a className="btn btn--secondary" href="#usage">
                  直达上手步骤
                </a>
              }
            />
          </div>
        </section>

        <div className="container docs-layout">
          <aside className="docs-toc">
            <p className="docs-toc__title">本页目录</p>
            <nav aria-label="文档目录">
              {toc.map(({ id, label }) => (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={activeId === id ? 'location' : undefined}
                >
                  {label}
                </a>
              ))}
            </nav>
          </aside>

          <article className="docs-content">
            <section id="overview" className="docs-section">
              <h2>
                <Wrench size={20} aria-hidden />
                <span>按任务准备依赖</span>
              </h2>
              <div className="docs-table-wrap">
                <table className="docs-table">
                  <thead>
                    <tr>
                      <th>使用场景</th>
                      <th>所需依赖与说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>音轨提取、转码与烧录</td>
                      <td>
                        <a href="#ffmpeg">FFmpeg / FFprobe</a>
                        ，需单独安装并确保命令行可用。
                      </td>
                    </tr>
                    <tr>
                      <td>本地语音识别</td>
                      <td>
                        应用内置 sherpa-onnx Rust 绑定，无需 Python。在设置中
                        <a href="#asr">下载 SenseVoice</a>（Fun-ASR-Nano
                        可选）。
                      </td>
                    </tr>
                    <tr>
                      <td>导入在线视频链接</td>
                      <td>
                        <a href="#ytdlp">yt-dlp</a>；处理 YouTube 链接另需
                        Node.js 22+。
                      </td>
                    </tr>
                    <tr>
                      <td>翻译、润色与 Markdown 文稿</td>
                      <td>
                        <a href="#ollama">OpenAI 兼容模型服务</a>
                        （本地 Ollama / LM Studio 或在线
                        API）。仅提取原文可跳过。
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section id="install-app" className="docs-section">
              <h2>
                <Download size={20} aria-hidden />
                <span>安装 macOS 应用</span>
              </h2>
              <ol className="docs-ordered">
                <li>
                  下载 <a href={nshDownloadUrl}>macOS Apple Silicon 安装包</a>{' '}
                  或 <a href={nshWindowsDownloadUrl}>Windows x64 安装包</a>
                  ，以及 <a href={nshChecksumUrl}>SHA256SUMS.txt</a>。
                </li>
                <li>在下载目录核对 SHA256 校验和，通过后解压 ZIP。</li>
                <li>
                  将「视频翻译助手.app」拖入「应用程序」，准备好 FFmpeg 后启动。
                </li>
              </ol>
              <CopyCodeBlock
                label="校验安装包"
                code="shasum -a 256 -c SHA256SUMS.txt"
                tone="dark"
              />
              <p className="docs-inline-note">
                <a href={nshReleaseUrl}>查看 v{APP_VERSION} 完整发布说明</a>
              </p>
              <div className="docs-callout" id="unsigned">
                <h3>首次打开时的系统提示</h3>
                <p>
                  当前安装包采用 ad hoc 签名，未经 Apple 公证。如果 macOS
                  阻止打开，请在核对下载来源与校验和后，前往「系统设置 →
                  隐私与安全性」中点击允许打开。
                </p>
              </div>
            </section>

            <section id="ffmpeg" className="docs-section">
              <h2>
                <HardDrive size={20} aria-hidden />
                <span>安装 FFmpeg</span>
              </h2>
              <p>
                通过 Homebrew 安装 FFmpeg，随后打开应用「设置 →
                系统」点击「系统自检」确认就绪。
              </p>
              <CopyCodeBlock
                label="Homebrew 安装 FFmpeg"
                code={`brew install ffmpeg
ffmpeg -version
ffprobe -version`}
                tone="dark"
              />
              <p>
                硬字幕烧录需要包含 libass 的 <code>subtitles</code> 滤镜。若{' '}
                <code>ffmpeg -filters</code>{' '}
                中缺失该滤镜，可改用带完整滤镜的构建（例如{' '}
                <code>brew install ffmpeg-full</code>）。
              </p>
            </section>

            <section id="ytdlp" className="docs-section">
              <h2>
                <Link2 size={20} aria-hidden />
                <span>导入在线链接</span>
              </h2>
              <p>
                处理在线视频前安装 <code>yt-dlp</code>。导入 YouTube 链接还需
                Node.js 22 或更高版本作为 JavaScript
                运行时。应用会优先尝试获取匹配的站内平台字幕，命中时跳过本地语音识别。
              </p>
              <CopyCodeBlock
                label="安装 yt-dlp 与 Node.js"
                code={`brew install yt-dlp
# 处理 YouTube 链接时需 Node.js 22+
brew install node
node --version`}
                tone="dark"
              />
            </section>

            <section id="asr" className="docs-section">
              <h2>
                <FileVideo size={20} aria-hidden />
                <span>准备本地语音识别</span>
              </h2>
              <p>
                在应用内「设置 → 系统」点击「下载 SenseVoice」。推理直接由内置
                sherpa-onnx Rust 绑定完成，无需配置 Python 或单独安装 sherpa
                CLI。Fun-ASR-Nano 为可选引擎，需要手动准备对应模型文件。
              </p>
              <p>
                默认模型目录位于{' '}
                <code>
                  ~/Library/Application Support/video-translate-nsh/models/asr/
                </code>
                ，也可用环境变量 <code>VIDEO_TRANSLATE_ASR_MODELS</code>{' '}
                指定自定义根目录。
              </p>
            </section>

            <section id="ollama" className="docs-section">
              <h2>
                <Languages size={20} aria-hidden />
                <span>配置翻译与润色模型</span>
              </h2>
              <p>
                打开「设置 → 模型」新增 OpenAI 兼容服务，填写 Base URL
                及服务要求的 API
                Key。可一键获取模型列表，或直接填写翻译模型与润色模型
                ID，并分别测试连通性。
              </p>
              <p>
                支持本机 Ollama（常用地址 <code>http://127.0.0.1:11434/v1</code>
                ）、LM Studio
                或任意远程兼容服务。使用远程模型时，仅发送待处理文本与必要提示词。
              </p>
            </section>

            <section id="usage" className="docs-section">
              <h2>第一条任务</h2>
              <h3>字幕工作流</h3>
              <ol className="docs-ordered">
                <li>
                  在顶栏切换到「字幕」，拖入本地音视频或粘贴在线链接；已有字幕可从任务列表导入
                  SRT / VTT。
                </li>
                <li>
                  仅需原文字幕时选择「仅提取原文」（无需模型服务）。需要翻译时选择「翻译字幕」，可导出原文、译文、双语
                  SRT / ASS，按需勾选硬字幕烧录。
                </li>
                <li>
                  完成后进入「校对」，同步播放媒体修改文字与起止时间，按需单段重译后重新导出。
                </li>
              </ol>

              <h3>文稿工作流与复用</h3>
              <p>
                切换到「文稿」导入素材，或直接复用已完成字幕任务的完整转录。润色模型会将内容整理为结构化
                Markdown 并在文末附来源时间索引。
              </p>
              <p>
                本地素材产物默认保存在素材旁的 <code>output/</code>
                （字幕也可改为写到素材同目录）。任务暂停或中断后恢复，会自动复用与当前参数匹配的阶段检查点。
              </p>
            </section>

            <section id="cli" className="docs-section">
              <h2>
                <Terminal size={20} aria-hidden />
                <span>命令行 vt 与从源码构建</span>
              </h2>
              <p>
                无窗口命令行工具 <code>vt</code> 复用桌面端的 Rust
                领域层与流水线。默认使用独立数据目录；传入{' '}
                <code>--share-desktop</code>{' '}
                可与桌面端共享任务库、模型和设置，也可用 <code>--data-dir</code>{' '}
                或 <code>VIDEO_TRANSLATE_DATA_DIR</code> 覆盖目录。
              </p>
              <CopyCodeBlock
                label="常用 vt 命令"
                code={`export PATH="$HOME/.local/bin:$PATH"
vt --share-desktop doctor --json
vt --share-desktop extract ./interview.mp4 --json
vt --share-desktop subtitle ./interview.mp4 --target-lang zh --json
vt --share-desktop document ./interview.mp4 --json`}
              />
              <p>
                从源码构建桌面端与 CLI 需要 Xcode Command Line Tools、Rust /
                Cargo、已验证的 NSH 0.6.0，以及 Node.js 22.13+ 与 pnpm
                11.17.0。执行 <code>pnpm install:local</code>{' '}
                会同时将桌面应用安装至 <code>~/Applications</code> 并写入{' '}
                <code>~/.local/bin/vt</code>。
              </p>
              <CopyCodeBlock
                label="安装 NSH 0.6.0 并本地构建"
                code={`curl -fsSL https://nsh.dev/install.sh -o /tmp/install-nsh.sh
NSH_VERSION=v0.6.0 sh /tmp/install-nsh.sh
git clone --branch v${APP_VERSION} ${repositoryUrl}.git
cd video-translate
pnpm install --ignore-scripts
pnpm install:local --open`}
              />
              <p className="docs-inline-note">
                <a href={repositoryUrl}>
                  在 GitHub 仓库查看完整构建脚本与 CLI 参数文档
                </a>
              </p>
            </section>

            <section id="packages" className="docs-section">
              <h2>旧版数据与历史 Electron 安装包</h2>
              <p>
                当前 NSH 安装包面向 macOS Apple Silicon 与 Windows x64。如需
                Linux 或 Intel Mac 安装包，请前往{' '}
                <a href={releaseUrl}>历史 Electron v{LEGACY_APP_VERSION}</a>{' '}
                获取对应的 bundled-ffmpeg 或 slim 构建。
              </p>
              <p>
                NSH 默认使用{' '}
                <code>~/Library/Application Support/video-translate-nsh/</code>
                。升级时可直接导入旧版导出的 SRT / VTT，或在退出 NSH
                桌面应用后通过 CLI 只读导入历史任务库（设置与 API Key
                需在新版重新配置）：
              </p>
              <CopyCodeBlock
                label="只读导入旧版 Electron 任务库"
                code='vt --share-desktop import-legacy "$HOME/Library/Application Support/video-translate/video-translate.db"'
                tone="dark"
              />
            </section>

            <section
              id="faq"
              className="docs-section"
              aria-labelledby="faq-heading"
            >
              <h2 id="faq-heading">常见问题</h2>
              <div className="accordion">
                <details>
                  <summary>系统自检找不到 FFmpeg，怎么排查？</summary>
                  <div className="accordion__body">
                    <p>
                      先在终端确认 <code>ffmpeg -version</code> 与{' '}
                      <code>ffprobe -version</code>{' '}
                      均可正常运行，安装完成后回到「设置 →
                      系统」重新执行系统自检。若仅硬字幕烧录失败，请检查{' '}
                      <code>ffmpeg -filters</code> 是否包含{' '}
                      <code>subtitles</code> 滤镜。
                    </p>
                  </div>
                </details>

                <details>
                  <summary>只提取原文字幕，也需要配置模型服务吗？</summary>
                  <div className="accordion__body">
                    <p>
                      不需要。选择「仅提取原文」会直接跳过模型调用并输出原文
                      SRT。仅当素材没有匹配的平台字幕时，才需要已下载的本地语音识别模型。
                    </p>
                  </div>
                </details>

                <details>
                  <summary>YouTube 链接提示需要登录验证怎么办？</summary>
                  <div className="accordion__body">
                    <p>
                      请先确认已安装 <code>yt-dlp</code> 与 Node.js
                      22+，并在常用浏览器中登录确认视频可正常播放，然后在「设置
                      → 系统 → 在线下载登录来源」中选择对应浏览器后重试任务。
                    </p>
                  </div>
                </details>

                <details>
                  <summary>
                    任务暂停或应用意外退出后，恢复会从头开始吗？
                  </summary>
                  <div className="accordion__body">
                    <p>
                      不会。识别、润色与翻译按成功块写入阶段检查点。恢复任务时会自动复用与当前输入和参数匹配的检查点；若尚未完成全部识别，已成功的匹配识别块也会直接复用，避免重复推理。
                    </p>
                  </div>
                </details>
              </div>
            </section>

            <section className="docs-bottom-cta">
              <div>
                <h3>准备好开始了？</h3>
                <p>
                  下载 macOS Apple Silicon 原生应用，按上文步骤跑通第一条任务。
                </p>
              </div>
              <DownloadCta
                appearance="inverse"
                className="docs-bottom-cta__btn"
                showHint={false}
              />
            </section>
          </article>
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
