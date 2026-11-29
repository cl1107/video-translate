import {
  AlertCircle,
  Bookmark,
  Check,
  FileText,
  Pause,
  Play,
  RotateCcw,
  Subtitles,
  Terminal,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

import { CopyCodeBlock } from './CopyCodeBlock'

type TabKey = 'review' | 'document' | 'cli'
type CaptionMode = 'bilingual' | 'translated' | 'original'

type SubtitleRow = {
  id: number
  startSec: number
  endSec: number
  start: string
  end: string
  original: string
  translated: string
  term?: string
  issue?: string
}

const subtitleRows: SubtitleRow[] = [
  {
    id: 1,
    startSec: 78.24,
    endSec: 83.9,
    start: '00:01:18.240',
    end: '00:01:23.900',
    original:
      'Speech recognition runs directly inside the native Rust binary with sherpa-onnx.',
    translated: '语音识别通过内置 sherpa-onnx 直接在原生 Rust 进程中运行。',
    term: 'sherpa-onnx',
  },
  {
    id: 2,
    startSec: 84.18,
    endSec: 89.64,
    start: '00:01:24.180',
    end: '00:01:29.640',
    original:
      'If a task stops mid-way, every completed ASR chunk is kept in SQLite checkpoints.',
    translated:
      '任务中途暂停或中断后，已完成的语音识别块会按阶段检查点保存在本地 SQLite 中。',
    issue: '行长偏长 · 建议拆分或单段重译',
  },
  {
    id: 3,
    startSec: 89.96,
    endSec: 95.12,
    start: '00:01:29.960',
    end: '00:01:35.120',
    original:
      'You can reuse the full transcript for a Markdown document without transcribing twice.',
    translated: '完整转录结果可以直接复用于 Markdown 文稿整理，不必重复识别。',
    term: 'Markdown',
  },
]

const cliSnippet = `vt --share-desktop doctor --json
vt --share-desktop extract ./keynote.mp4 --json
vt --share-desktop subtitle ./keynote.mp4 --target-lang zh --json
vt --share-desktop document ./keynote.mp4 --json`

const cliJsonOutput = `{
  "task_id": "tsk_01J9NSH7A4",
  "runtime": "nsh-0.6.0-rust",
  "kind": "subtitle",
  "asr_engine": "sherpa-onnx/sensevoice",
  "checkpoints": { "asr_chunks_reused": 14, "translated": 42 },
  "outputs": [
    "./output/keynote.zh.srt",
    "./output/keynote.bilingual.ass"
  ]
}`

const tabs: Array<{ key: TabKey; label: string; icon: typeof Subtitles }> = [
  { key: 'review', label: '字幕校对台', icon: Subtitles },
  { key: 'document', label: 'Markdown 文稿', icon: FileText },
  { key: 'cli', label: 'vt 命令行', icon: Terminal },
]

function formatTimecode(sec: number): string {
  const mins = Math.floor(sec / 60)
  const rem = sec - mins * 60
  const whole = Math.floor(rem)
  const ms = Math.floor((rem - whole) * 1000)
  return `00:${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`
}

/** 实时 Canvas 声纹示波器：根据播放状态与当前分段绘制酸绿 + 信号橙双层频谱与扫描游标 */
function AudioSpectrumCanvas({
  activeIndex,
  segmentProgress,
  isPlaying,
}: {
  activeIndex: number
  segmentProgress: number
  isPlaying: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const phaseRef = useRef(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches
    let rafId = 0

    const draw = (phase: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w === 0 || h === 0) return

      const targetW = Math.floor(w * dpr)
      const targetH = Math.floor(h * dpr)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      const bars = 54
      const gap = 4
      const barW = Math.max(2, (w - gap * (bars - 1)) / bars)
      const midY = h * 0.52

      // 中心基准线
      ctx.fillStyle = 'rgba(240, 239, 231, 0.1)'
      ctx.fillRect(0, midY, w, 1)

      const chunkStart = activeIndex / subtitleRows.length
      const chunkEnd = (activeIndex + 1) / subtitleRows.length
      const playheadRatio =
        chunkStart + (chunkEnd - chunkStart) * segmentProgress

      for (let i = 0; i < bars; i++) {
        const ratio = i / (bars - 1)
        const baseWave =
          0.26 +
          0.32 * Math.abs(Math.sin(i * 0.42 + phase * 1.15)) +
          0.24 * Math.abs(Math.cos(i * 0.19 - phase * 0.72)) +
          0.14 * Math.abs(Math.sin(i * 0.87 + activeIndex * 1.9))

        // 两端轻度收束，像真实语音句包络
        const envelope = Math.sin(ratio * Math.PI) * 0.65 + 0.35
        const amp = Math.max(6, baseWave * envelope * (h * 0.82))
        const x = i * (barW + gap)
        const y = midY - amp * 0.56

        const inActiveChunk = ratio >= chunkStart && ratio <= chunkEnd
        const beforePlayhead = ratio <= playheadRatio

        if (inActiveChunk && beforePlayhead) {
          ctx.fillStyle = '#d9ff65'
        } else if (inActiveChunk) {
          ctx.fillStyle = 'rgba(217, 255, 101, 0.42)'
        } else {
          ctx.fillStyle = 'rgba(240, 239, 231, 0.14)'
        }

        ctx.beginPath()
        ctx.roundRect(x, y, barW, amp, 2)
        ctx.fill()
      }

      // 当前分段高亮范围底标
      ctx.fillStyle = 'rgba(217, 255, 101, 0.28)'
      ctx.fillRect(chunkStart * w, h - 3, (chunkEnd - chunkStart) * w, 3)

      // 信号橙播放扫描头
      const headX = Math.min(w - 2, Math.max(2, playheadRatio * w))
      ctx.fillStyle = '#ff6b3d'
      ctx.fillRect(headX - 1, 6, 2, h - 10)
      ctx.beginPath()
      ctx.arc(headX, 8, 3.5, 0, Math.PI * 2)
      ctx.fill()
    }

    if (!isPlaying || reducedMotion) {
      draw(phaseRef.current)
      return
    }

    const tick = () => {
      phaseRef.current += 0.045
      draw(phaseRef.current)
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [activeIndex, segmentProgress, isPlaying])

  return (
    <canvas
      ref={canvasRef}
      className="monitor-spectrum-canvas"
      aria-hidden="true"
    />
  )
}

export function WorkbenchShowcase() {
  const baseId = useId()
  const [activeTab, setActiveTab] = useState<TabKey>('review')
  const [selectedRowId, setSelectedRowId] = useState<number>(1)
  const [captionMode, setCaptionMode] = useState<CaptionMode>('bilingual')
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  })
  const [segmentProgress, setSegmentProgress] = useState<number>(0.36)

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const panelRefs = useRef<Record<TabKey, HTMLDivElement | null>>({
    review: null,
    document: null,
    cli: null,
  })

  const currentIndex = Math.max(
    0,
    subtitleRows.findIndex(row => row.id === selectedRowId)
  )
  const currentRow = subtitleRows[currentIndex] ?? subtitleRows[0]

  // 播放状态下推进游标并自动衔接下一条字幕
  useEffect(() => {
    if (!isPlaying || activeTab !== 'review') return
    const timer = window.setInterval(() => {
      setSegmentProgress(prev => {
        if (prev >= 0.98) {
          setSelectedRowId(currId => {
            const idx = subtitleRows.findIndex(r => r.id === currId)
            return subtitleRows[(idx + 1) % subtitleRows.length].id
          })
          return 0.02
        }
        return prev + 0.022
      })
    }, 90)
    return () => window.clearInterval(timer)
  }, [isPlaying, activeTab])

  useEffect(() => {
    const cleanups: Array<() => void> = []
    for (const tab of tabs) {
      const panel = panelRefs.current[tab.key]
      if (!panel) continue
      const onBeforeMatch = () => {
        setActiveTab(tab.key)
      }
      panel.addEventListener('beforematch', onBeforeMatch)
      cleanups.push(() =>
        panel.removeEventListener('beforematch', onBeforeMatch)
      )
    }
    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [])

  const liveTime = formatTimecode(
    currentRow.startSec +
      (currentRow.endSec - currentRow.startSec) * segmentProgress
  )

  const selectTabByIndex = (index: number) => {
    const bounded = (index + tabs.length) % tabs.length
    const next = tabs[bounded]
    setActiveTab(next.key)
    const button = tabRefs.current[bounded]
    button?.focus()
    button?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    })
  }

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      selectTabByIndex(index + 1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      selectTabByIndex(index - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      selectTabByIndex(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      selectTabByIndex(tabs.length - 1)
    }
  }

  return (
    <div className="workbench-frame">
      <div className="workbench-chrome">
        <div className="workbench-chrome__left">
          <span className="traffic-lights" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="workbench-chrome__file">
            keynote-interview.mp4 · NSH AppKit
          </span>
        </div>

        <div
          className="workbench-tablist"
          role="tablist"
          aria-label="工作台视图切换"
        >
          {tabs.map((tab, index) => {
            const Icon = tab.icon
            const selected = activeTab === tab.key
            return (
              <button
                key={tab.key}
                ref={node => {
                  tabRefs.current[index] = node
                }}
                id={`${baseId}-tab-${tab.key}`}
                type="button"
                role="tab"
                className="workbench-tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.key)}
                onKeyDown={event => handleTabKeyDown(event, index)}
              >
                <Icon size={14} aria-hidden />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="workbench-panels">
        {/* 面板 1：字幕校对台 */}
        <div
          ref={node => {
            panelRefs.current.review = node
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-review`}
          className="workbench-panel"
          hidden={
            activeTab === 'review'
              ? undefined
              : ('until-found' as unknown as boolean)
          }
        >
          <div className="workbench-panel__inner review-stage">
            <div className="review-stage__monitor">
              <div className="monitor-screen">
                <div className="monitor-hud">
                  <span className="monitor-rec">
                    <i
                      className={isPlaying ? 'is-live' : undefined}
                      aria-hidden="true"
                    />
                    <span>LOCAL · SHERPA-ONNX</span>
                  </span>
                  <span className="monitor-tc">{liveTime}</span>
                </div>

                <div className="monitor-frame-guides" aria-hidden="true">
                  <span className="guide-corner guide-tl" />
                  <span className="guide-corner guide-tr" />
                  <span className="guide-corner guide-bl" />
                  <span className="guide-corner guide-br" />
                </div>

                <div className="monitor-spectrum-wrap">
                  <AudioSpectrumCanvas
                    activeIndex={currentIndex}
                    segmentProgress={segmentProgress}
                    isPlaying={isPlaying && activeTab === 'review'}
                  />
                </div>

                <div className="monitor-caption" aria-live="polite">
                  {captionMode !== 'original' && (
                    <p className="monitor-caption__zh">
                      {currentRow.translated}
                    </p>
                  )}
                  {captionMode !== 'translated' && (
                    <p className="monitor-caption__en">{currentRow.original}</p>
                  )}
                </div>
              </div>

              <div className="monitor-bar">
                <div className="monitor-bar__transport">
                  <button
                    type="button"
                    className="transport-toggle"
                    onClick={() => setIsPlaying(prev => !prev)}
                  >
                    {isPlaying ? (
                      <>
                        <Pause size={12} fill="currentColor" aria-hidden />
                        <span>暂停演示</span>
                      </>
                    ) : (
                      <>
                        <Play size={12} fill="currentColor" aria-hidden />
                        <span>播放演示</span>
                      </>
                    )}
                  </button>
                  <span className="monitor-progress" aria-hidden="true">
                    <i
                      style={{
                        transform: `scaleX(${(currentIndex + segmentProgress) / subtitleRows.length})`,
                      }}
                    />
                  </span>
                  <span className="monitor-counter">
                    0{currentRow.id} / 0{subtitleRows.length}
                  </span>
                </div>

                <div
                  className="caption-mode-group"
                  role="group"
                  aria-label="字幕预览显示模式"
                >
                  {(
                    [
                      ['bilingual', '双语'],
                      ['translated', '仅译文'],
                      ['original', '仅原文'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      className={
                        captionMode === mode ? 'mode-pill is-on' : 'mode-pill'
                      }
                      aria-pressed={captionMode === mode}
                      onClick={() => setCaptionMode(mode)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="review-stage__sheet">
              <div className="sheet-header">
                <div>
                  <strong>字幕校对清单</strong>
                  <span>点击任意段落定位声纹与双语画框</span>
                </div>
                <span className="sheet-chip">
                  <RotateCcw size={12} aria-hidden />
                  <span>检查点已落盘</span>
                </span>
              </div>

              <ul className="segment-list">
                {subtitleRows.map(row => {
                  const active = row.id === currentRow.id
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        className={
                          active ? 'segment-row is-selected' : 'segment-row'
                        }
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedRowId(row.id)
                          setSegmentProgress(0.18)
                        }}
                      >
                        <div className="segment-row__meta">
                          <span className="segment-row__index">
                            #{String(row.id).padStart(2, '0')}
                          </span>
                          <span className="segment-row__time">
                            {row.start} → {row.end}
                          </span>
                          {row.term && (
                            <span className="segment-tag segment-tag--term">
                              <Bookmark size={11} aria-hidden />
                              术语：{row.term}
                            </span>
                          )}
                          {row.issue && (
                            <span className="segment-tag segment-tag--issue">
                              <AlertCircle size={11} aria-hidden />
                              {row.issue}
                            </span>
                          )}
                        </div>
                        <p className="segment-row__zh">{row.translated}</p>
                        <p className="segment-row__en">{row.original}</p>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          </div>
        </div>

        {/* 面板 2：Markdown 文稿 */}
        <div
          ref={node => {
            panelRefs.current.document = node
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-document`}
          className="workbench-panel"
          hidden={
            activeTab === 'document'
              ? undefined
              : ('until-found' as unknown as boolean)
          }
        >
          <div className="workbench-panel__inner doc-stage">
            <div className="doc-stage__paper">
              <div className="doc-stage__meta">
                <span>output/keynote-interview.md</span>
                <span className="doc-stage__reuse">
                  <Check size={12} aria-hidden />
                  复用完整转录 · 跳过重复 ASR
                </span>
              </div>
              <h3>本地优先语音识别与断点架构笔记</h3>
              <p>
                桌面端通过 Longbridge Native Shell 直接托管 Rust 领域层与内置
                sherpa-onnx 推理，避免携带整套浏览器运行时，同时保持所有媒体与
                SQLite 检查点留在用户本机。
              </p>
              <ul>
                <li>
                  <strong>原生识别链路：</strong>
                  优先采用匹配的平台字幕；缺失时调用本地 SenseVoice 或可选
                  Fun-ASR-Nano 按块识别。
                </li>
                <li>
                  <strong>阶段断点续跑：</strong>
                  识别、润色与翻译按成功块写入本地检查点，中断恢复后仅补齐未完成段落。
                </li>
                <li>
                  <strong>跨工作流复用：</strong>
                  完整转录可一键派发至字幕翻译或文稿整理，切换目标语言无需重跑识别。
                </li>
              </ul>

              <div className="doc-stage__sources">
                <p className="doc-stage__sources-title">来源时间索引</p>
                <div className="source-index-list">
                  <span>
                    <code>[01:18]</code> sherpa-onnx Rust 原生绑定推理
                  </span>
                  <span>
                    <code>[01:24]</code> SQLite 阶段检查点与成功块复用
                  </span>
                  <span>
                    <code>[01:29]</code> 完整转录跨工作流生成 Markdown
                  </span>
                </div>
              </div>
            </div>

            <aside className="doc-stage__aside">
              <h4>文稿工作流输出清单</h4>
              <dl className="doc-spec-list">
                <div>
                  <dt>输入源</dt>
                  <dd>本地音视频 / yt-dlp 链接 / 已有任务转录</dd>
                </div>
                <div>
                  <dt>润色模型</dt>
                  <dd>
                    任意 OpenAI 兼容 Endpoint（Ollama / LM Studio / 在线）
                  </dd>
                </div>
                <div>
                  <dt>默认位置</dt>
                  <dd>
                    <code>素材同级/output/*.md</code>
                  </dd>
                </div>
                <div>
                  <dt>阅读与导出</dt>
                  <dd>应用内预览、一键复制 Markdown、定位导出目录</dd>
                </div>
              </dl>
            </aside>
          </div>
        </div>

        {/* 面板 3：vt 命令行 */}
        <div
          ref={node => {
            panelRefs.current.cli = node
          }}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-cli`}
          className="workbench-panel"
          hidden={
            activeTab === 'cli'
              ? undefined
              : ('until-found' as unknown as boolean)
          }
        >
          <div className="workbench-panel__inner cli-stage">
            <div className="cli-stage__commands">
              <div className="cli-stage__intro">
                <h3>桌面端与无窗口 CLI，共用同一套 Rust 流水线</h3>
                <p>
                  适合批处理脚本、自动化流水线或 Agent
                  调用。默认独立数据目录，传入 <code>--share-desktop</code>{' '}
                  即可共享桌面应用的任务库、模型与设置。
                </p>
              </div>
              <CopyCodeBlock
                label="常用 vt 命令"
                code={cliSnippet}
                tone="dark"
              />
            </div>
            <div className="cli-stage__output">
              <div className="cli-output-head">
                <span>stdout · --json</span>
                <span className="cli-output-ok">EXIT 0</span>
              </div>
              <pre>
                <code>{cliJsonOutput}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
