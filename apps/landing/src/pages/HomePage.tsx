import {
  ArrowRight,
  Bookmark,
  Check,
  Cpu,
  FileText,
  HardDrive,
  Languages,
  Layers,
  Link2,
  ListChecks,
  NotebookPen,
  Radio,
  RotateCcw,
  ShieldCheck,
  Subtitles,
  Terminal,
  Waves,
} from 'lucide-react'
import { useState } from 'react'

import { DownloadCta } from '../components/DownloadCta'
import { GithubIcon } from '../components/GithubIcon'
import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { SpotlightSurface } from '../components/SpotlightSurface'
import { WorkbenchShowcase } from '../components/WorkbenchShowcase'
import { AppLink } from '../router'
import {
  APP_VERSION,
  LEGACY_APP_VERSION,
  releaseUrl,
  repositoryUrl,
} from '../site'

const architectureSpecs = [
  {
    icon: Layers,
    code: 'APPKIT',
    label: '桌面运行时',
    title: 'Longbridge Native Shell 0.6.0',
    detail:
      '本机 AppKit 窗口与原生控件，彻底脱离 Electron / Chromium 封装，体积更轻、冷启动更利落。',
  },
  {
    icon: Cpu,
    code: 'SQLITE',
    label: '核心引擎',
    title: 'Rust 领域层 + 阶段检查点',
    detail:
      '任务状态、分段转录、术语表与阶段检查点由 Rust 直接管理，长视频中断后按成功块精确续跑。',
  },
  {
    icon: Waves,
    code: 'SENSEVOICE',
    label: '语音识别',
    title: '内置 sherpa-onnx Rust 绑定',
    detail:
      '应用内一键下载 SenseVoice（可选 Fun-ASR-Nano），无需安装 Python 环境或外部识别 CLI。',
  },
  {
    icon: Terminal,
    code: 'VT CLI',
    label: '命令行同源',
    title: '无窗口 vt 命令行',
    detail:
      '复用同一套处理流水线，支持 --json 结构化输出与 --share-desktop 共享桌面任务库与模型。',
  },
]

type WorkflowStage = {
  step: string
  title: string
  detail: string
  engine: string
  artifact: string
  checkpoint: string
}

const workflowTracks: Record<
  'subtitle' | 'document',
  {
    name: string
    summary: string
    outputs: string
    stages: WorkflowStage[]
  }
> = {
  subtitle: {
    name: '字幕工作流',
    summary:
      '从本地文件、在线链接或已有 SRT/VTT 出发，支持零模型「仅提取原文」，也支持术语翻译、校对台精修与双语硬烧录。',
    outputs: 'SRT · ASS · 硬字幕视频',
    stages: [
      {
        step: '01',
        title: '导入素材或已有字幕',
        detail:
          '拖入本地音视频、粘贴 yt-dlp 支持的在线链接，或直接导入已有 SRT / VTT 字幕文件进入校对。',
        engine: '本地文件 / yt-dlp + Node 22+',
        artifact: '任务元数据写入 SQLite',
        checkpoint: '源路径与参数指纹锁定',
      },
      {
        step: '02',
        title: '平台字幕优先，缺失再识别',
        detail:
          '在线链接有匹配站内字幕时直接采用并跳过 ASR；否则由 FFmpeg 抽音分段并调用内置 sherpa-onnx 识别。',
        engine: 'FFmpeg + 内置 sherpa-onnx',
        artifact: '带毫秒时间轴的原文分段',
        checkpoint: 'ASR 按成功块实时落盘',
      },
      {
        step: '03',
        title: '仅提取原文，或按术语翻译',
        detail:
          '选「仅提取原文」无需任何模型服务直接出稿；翻译模式结合术语库与相邻原文上下文，保持专有名词一致。',
        engine: '可选 OpenAI 兼容 Endpoint',
        artifact: '原文 / 译文双语分段表',
        checkpoint: '润色与翻译分段可断点续跑',
      },
      {
        step: '04',
        title: '校对、单段重译与多格式导出',
        detail:
          '同步播放视频校对时间轴，检查空译/重叠/过长行，单段重译后导出原文、译文、双语 SRT/ASS 或烧录硬字幕。',
        engine: 'NSH 校对台 + FFmpeg libass',
        artifact: 'output/*.srt / *.ass / *.mp4',
        checkpoint: '完整转录随时可跨工作流复用',
      },
    ],
  },
  document: {
    name: '文稿工作流',
    summary:
      '把课程、播客或访谈整理成结构清晰、带文末来源时间索引的 Markdown 阅读文稿，亦可直接复用字幕任务的完整转录。',
    outputs: 'Markdown · 来源时间索引',
    stages: [
      {
        step: '01',
        title: '导入音视频或复用任务',
        detail:
          '导入本地音视频与在线链接，或从已完成字幕任务一键复用完整转录结果，免去重复等待。',
        engine: '本地媒体 / yt-dlp / 已有任务',
        artifact: '文稿任务记录',
        checkpoint: '复用模式下直接跳过抽音与 ASR',
      },
      {
        step: '02',
        title: '获取准确原文转录',
        detail:
          '与字幕工作流共享同一套平台字幕探测与本机 SenseVoice / Fun-ASR-Nano 离线识别基建。',
        engine: '内置 sherpa-onnx Rust 绑定',
        artifact: '完整带时间戳转录文本',
        checkpoint: '已成功识别块永久复用',
      },
      {
        step: '03',
        title: '整篇润色为结构化文稿',
        detail:
          '调用配置的润色模型对全文进行去口语化、拆分章节标题、梳理要点列表并保留关键信息。',
        engine: '本机 Ollama / 远程兼容模型',
        artifact: '结构化 Markdown 正文',
        checkpoint: '润色阶段检查点独立落盘',
      },
      {
        step: '04',
        title: '导出带时间索引的 Markdown',
        detail:
          '文末自动附上来源时间索引方便回溯原视频；应用内支持直接预览、一键复制与打开产物目录。',
        engine: 'NSH 文稿预览器',
        artifact: 'output/*.md',
        checkpoint: '支持随时回看或二次派生字幕',
      },
    ],
  },
}

const capabilityRows = [
  {
    icon: Link2,
    category: '在线导入',
    title: '在线链接 + 平台字幕优先',
    description:
      '粘贴 YouTube、B 站等 yt-dlp 支持的链接（YouTube 需本机 Node.js 22+）。命中站内字幕直接采用并跳过本地 ASR；遇到需登录视频，可在设置中指定浏览器登录来源。',
    note: '本地音视频 · yt-dlp 链接 · 已有 SRT / VTT',
  },
  {
    icon: FileText,
    category: '零配置起步',
    title: '只要原文，无需模型服务',
    description:
      '在字幕工作流中选择「仅提取原文」，直接输出原文 SRT 文件，完全不调用任何 LLM Endpoint，也不需要填写 API Key。',
    note: '需要翻译或文稿时，再接入 Ollama / LM Studio / 在线 API',
  },
  {
    icon: Bookmark,
    category: '质量控制',
    title: '术语库、相邻上下文与字幕校对台',
    description:
      '在设置中维护专有名词固定译法；翻译时带上前后相邻原文上下文，但只输出当前段。完成后进入校对台同步播放媒体、预览单段、排查空译/重叠/过长行，并针对单段重新翻译。',
    note: '原文 / 译文 / 双语 SRT & ASS · 可选 FFmpeg 硬字幕',
  },
  {
    icon: RotateCcw,
    category: '稳定与复用',
    title: '阶段断点恢复与跨工作流复用',
    description:
      '识别、润色与翻译按成功块落盘。任务暂停或异常中断后，恢复时复用与当前参数匹配的检查点，已成功的 ASR 块不重复推理。同一份完整转录可以一键转成文稿或换目标语言重译。',
    note: '~/Library/Application Support/video-translate-nsh/',
  },
]

const localBoundaryItems = [
  'FFmpeg / FFprobe 音轨抽取、分段与硬字幕烧录在本机执行',
  '内置 sherpa-onnx（SenseVoice / 可选 Fun-ASR-Nano）离线语音识别',
  'SQLite 任务库、阶段检查点与 API Key 保存在本机目录',
  '字幕与 Markdown 默认写入素材同级 output/（字幕可改为同目录）',
]

const networkBoundaryItems = [
  '导入在线链接时，由 yt-dlp 访问对应视频站点下载媒体或平台字幕',
  '在设置中点击「下载 SenseVoice」时拉取本地识别模型',
  '配置远程 OpenAI 兼容服务时，仅发送待处理文本与必要提示词',
  '接入本机 Ollama / LM Studio 时，文本翻译与文稿润色也可全程离线',
]

export function HomePage() {
  const [activeTrack, setActiveTrack] = useState<'subtitle' | 'document'>(
    'subtitle'
  )
  const [activeStepIdx, setActiveStepIdx] = useState<number>(1)

  const track = workflowTracks[activeTrack]
  const currentStage = track.stages[activeStepIdx] ?? track.stages[0]

  return (
    <div className="page-shell">
      <SiteHeader variant="home" />

      <main>
        {/* 1. 首屏：暗室酸绿聚光灯舞台 + 实时声纹工作台 */}
        <section className="hero-section" id="top">
          <div className="hero-stage-glow" aria-hidden="true" />
          <div className="container">
            <div className="hero-header">
              <div className="hero-copy">
                <p className="hero-badge">
                  <Radio size={13} aria-hidden />
                  <span>Native Shell 原生重构</span>
                  <i aria-hidden="true" />
                  <span>v{APP_VERSION} · macOS Apple Silicon</span>
                </p>
                <h1>
                  把音视频变成
                  <br />
                  可校对的<em>字幕与文稿</em>。
                </h1>
                <p className="hero-lead">
                  基于 Longbridge Native Shell 与 Rust 重写，彻底脱离
                  Electron。本地文件与在线链接共用同一套本机识别基建，完成双语字幕校对、带时间索引的
                  Markdown 文稿整理，并附带同源命令行 <code>vt</code>。
                </p>

                <DownloadCta
                  appearance="primary"
                  secondary={
                    <>
                      <a className="btn btn--secondary" href="#workflow">
                        <span>探索双工作流</span>
                        <ArrowRight size={16} aria-hidden />
                      </a>
                      <AppLink className="btn btn--quiet" to="/docs">
                        安装与配置文档
                      </AppLink>
                    </>
                  }
                />
              </div>

              <dl className="hero-facts" aria-label="核心运行规格">
                <div>
                  <dt>桌面运行时</dt>
                  <dd>NSH 0.6.0 · Rust + AppKit</dd>
                </div>
                <div>
                  <dt>语音识别</dt>
                  <dd>内置 sherpa-onnx（无 Python）</dd>
                </div>
                <div>
                  <dt>命令行</dt>
                  <dd>
                    <code>vt</code> 同源流水线 · JSON 输出
                  </dd>
                </div>
                <div>
                  <dt>开源协议</dt>
                  <dd>MIT · 无需账号 · 离线优先</dd>
                </div>
              </dl>
            </div>

            <div className="hero-stage">
              <SpotlightSurface className="workbench-spotlight">
                <WorkbenchShowcase />
              </SpotlightSurface>
            </div>
          </div>
        </section>

        {/* 2. 指针聚光灯架构矩阵：Native Shell + Rust 底层跃迁 */}
        <section
          className="band band--console scroll-stage"
          id="architecture"
          aria-labelledby="arch-heading"
        >
          <div className="container">
            <div className="band-header band-header--split">
              <h2 id="arch-heading">
                为原生效率彻底重写，
                <br />
                一份 <em>Rust 核心</em>驱动界面与终端。
              </h2>
              <p>
                v0.9 系列将应用全面迁移至 Longbridge Native Shell mixed
                架构：界面渲染交给本机 AppKit，SQLite 任务库、sherpa-onnx
                识别与分段流水线全部收敛到 Rust。其他平台的历史 Electron
                安装包保留在{' '}
                <a href={releaseUrl}>v{LEGACY_APP_VERSION} 发布页</a>。
              </p>
            </div>

            <SpotlightSurface className="spec-spotlight">
              <div className="spec-grid">
                {architectureSpecs.map(
                  ({ icon: Icon, code, label, title, detail }) => (
                    <article className="spec-cell" key={title}>
                      <div className="spec-cell__top">
                        <span className="spec-cell__icon">
                          <Icon size={17} strokeWidth={1.85} aria-hidden />
                        </span>
                        <span className="spec-cell__label">{label}</span>
                        <span className="spec-cell__code">{code}</span>
                      </div>
                      <h3>{title}</h3>
                      <p>{detail}</p>
                    </article>
                  )
                )}
              </div>
            </SpotlightSurface>
          </div>
        </section>

        {/* 3. 互动式双工作流渲染管线 */}
        <section
          className="band band--pipeline scroll-stage"
          id="workflow"
          aria-labelledby="workflow-heading"
        >
          <div className="container">
            <div className="pipeline-head">
              <div className="band-header">
                <h2 id="workflow-heading">两条独立工作流，各自四步交付。</h2>
                <p>
                  切换轨道并点击任意阶段节点，查看 NSH
                  流水线的底层引擎、产物与断点检查点策略。
                </p>
              </div>

              <div
                className="track-switcher"
                role="group"
                aria-label="切换工作流演示轨道"
              >
                <button
                  type="button"
                  className={
                    activeTrack === 'subtitle'
                      ? 'track-btn is-active'
                      : 'track-btn'
                  }
                  aria-pressed={activeTrack === 'subtitle'}
                  onClick={() => {
                    setActiveTrack('subtitle')
                    setActiveStepIdx(1)
                  }}
                >
                  <Subtitles size={16} aria-hidden />
                  <span>字幕工作流</span>
                </button>
                <button
                  type="button"
                  className={
                    activeTrack === 'document'
                      ? 'track-btn is-active'
                      : 'track-btn'
                  }
                  aria-pressed={activeTrack === 'document'}
                  onClick={() => {
                    setActiveTrack('document')
                    setActiveStepIdx(2)
                  }}
                >
                  <NotebookPen size={16} aria-hidden />
                  <span>文稿工作流</span>
                </button>
              </div>
            </div>

            <SpotlightSurface className="pipeline-console">
              <div className="pipeline-console__bar">
                <div className="pipeline-console__title">
                  <strong>{track.name}</strong>
                  <span>{track.summary}</span>
                </div>
                <span className="pipeline-console__outputs">
                  {track.outputs}
                </span>
              </div>

              <div className="pipeline-nodes">
                {track.stages.map((stage, idx) => {
                  const selected = idx === activeStepIdx
                  return (
                    <button
                      key={`${activeTrack}-${stage.step}`}
                      type="button"
                      className={
                        selected ? 'pipeline-node is-selected' : 'pipeline-node'
                      }
                      aria-pressed={selected}
                      onClick={() => setActiveStepIdx(idx)}
                    >
                      <div className="pipeline-node__head">
                        <span className="pipeline-node__num">{stage.step}</span>
                        <span
                          className="pipeline-node__dot"
                          aria-hidden="true"
                        />
                      </div>
                      <h3>{stage.title}</h3>
                      <p>{stage.detail}</p>
                    </button>
                  )
                })}
              </div>

              <div className="pipeline-inspector" aria-live="polite">
                <div>
                  <span className="inspector-label">阶段执行引擎</span>
                  <strong>{currentStage.engine}</strong>
                </div>
                <div>
                  <span className="inspector-label">输出产物</span>
                  <strong>{currentStage.artifact}</strong>
                </div>
                <div>
                  <span className="inspector-label">检查点与复用策略</span>
                  <strong className="inspector-accent">
                    {currentStage.checkpoint}
                  </strong>
                </div>
              </div>
            </SpotlightSurface>

            <div className="workflow-bridge">
              <div className="workflow-bridge__item">
                <RotateCcw size={18} aria-hidden />
                <div>
                  <strong>阶段断点续跑</strong>
                  <p>
                    识别、润色与翻译按成功块落盘；暂停或重启后复用匹配检查点，已识别块不重复推理。
                  </p>
                </div>
              </div>
              <div className="workflow-bridge__item">
                <Languages size={18} aria-hidden />
                <div>
                  <strong>跨工作流复用转录</strong>
                  <p>
                    完整识别结果可一键新建文稿或换目标语言重译，同一条视频只需跑一次
                    ASR。
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. 能力明细（规则行矩阵）+ 隐私边界控制台 */}
        <section
          className="band band--ledger scroll-stage"
          id="capabilities"
          aria-labelledby="cap-heading"
        >
          <div className="container">
            <div className="band-header band-header--split">
              <h2 id="cap-heading">不止更快，更把每一处交付细节做扎实。</h2>
              <p>
                从仅提取原文的零模型路径，到对照视频逐段校对、单段重译与 CLI
                自动化，每项能力都瞄准真实长视频处理场景。
              </p>
            </div>

            <div className="capability-ledger">
              {capabilityRows.map(
                ({ icon: Icon, category, title, description, note }) => (
                  <article className="ledger-row" key={title}>
                    <div className="ledger-row__left">
                      <span className="ledger-row__cat">
                        <Icon size={15} aria-hidden />
                        {category}
                      </span>
                      <h3>{title}</h3>
                    </div>
                    <div className="ledger-row__right">
                      <p>{description}</p>
                      <span className="ledger-row__note">{note}</span>
                    </div>
                  </article>
                )
              )}
            </div>

            <SpotlightSurface className="boundary-panel">
              <div id="privacy">
                <div className="boundary-panel__intro">
                  <span className="boundary-tag">
                    <ShieldCheck size={15} aria-hidden />
                    数据与隐私边界
                  </span>
                  <h3>媒体留在你的电脑里，联网范围透明可控。</h3>
                  <p>
                    不设账号系统，无内置付费额度。所有音视频文件、任务数据库和导出产物都落在你自己的磁盘路径中，开源代码随时可审查。
                  </p>
                </div>

                <div className="boundary-columns">
                  <div className="boundary-box boundary-box--local">
                    <h4>
                      <HardDrive size={16} aria-hidden />
                      <span>本机完成</span>
                    </h4>
                    <ul>
                      {localBoundaryItems.map(item => (
                        <li key={item}>
                          <Check size={15} aria-hidden />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="boundary-box boundary-box--net">
                    <h4>
                      <ListChecks size={16} aria-hidden />
                      <span>仅在需要时联网</span>
                    </h4>
                    <ul>
                      {networkBoundaryItems.map(item => (
                        <li key={item}>
                          <Check size={15} aria-hidden />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </SpotlightSurface>
          </div>
        </section>

        {/* 5. 酸绿满幅聚光灯终章 CTA */}
        <section className="cta-band" aria-labelledby="cta-heading">
          <div className="container cta-band__inner">
            <div className="cta-band__copy">
              <h2 id="cta-heading">下一条字幕或文稿，从本机开始。</h2>
              <p>
                下载 macOS Apple Silicon 原生包，装好 FFmpeg
                即可提取原文，或接入模型完成完整双语字幕与 Markdown 整理。
              </p>
            </div>

            <div className="cta-band__actions">
              <DownloadCta
                appearance="inverse"
                secondary={
                  <>
                    <AppLink className="btn btn--acid-outline" to="/docs">
                      阅读安装文档
                    </AppLink>
                    <a className="btn btn--acid-outline" href={repositoryUrl}>
                      <GithubIcon size={17} />
                      <span>查看源码</span>
                    </a>
                  </>
                }
              />
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  )
}
