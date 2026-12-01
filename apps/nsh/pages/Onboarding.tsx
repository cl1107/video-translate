import { Clipboard, Scroll, Text, View, signal } from 'nsh'
import {
  GhostButton,
  Logo,
  OutlineButton,
  PrimaryButton,
  SectionCard,
} from '../components/ui'
import { openSettings, state, workspace } from '../store'

type GuidePlatform = 'macos' | 'windows'

const FFMPEG_MAC_CMD = 'brew install ffmpeg-full'
const FFMPEG_WIN_WINGET_CMD = 'winget install Gyan.FFmpeg'
const FFMPEG_WIN_SCOOP_CMD = 'scoop install ffmpeg'
const ONLINE_MAC_CMD = 'brew install yt-dlp node'
const ONLINE_WIN_CMD = 'winget install yt-dlp.yt-dlp OpenJS.NodeJS.LTS'

async function copyCommand(command: string) {
  try {
    await Clipboard.writeText(command)
    workspace.setMessage('已复制安装命令')
  } catch (error) {
    workspace.setMessage(
      `复制失败：${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function CommandRow(props: {
  title: string
  command: string
  note?: string
  testID?: string
}) {
  return (
    <View class="gap-1.5 rounded-lg border border-border bg-muted px-3 py-2.5">
      <View class="flex-row items-center justify-between gap-3">
        <View class="min-w-0 flex-1 gap-0.5">
          <Text class="text-xs font-medium text-foreground">{props.title}</Text>
          <Text class="text-xs text-muted-foreground">{props.command}</Text>
        </View>
        <OutlineButton
          label="复制命令"
          accessibilityLabel={`复制命令 ${props.command}`}
          onPress={() => void copyCommand(props.command)}
        />
      </View>
      <If when={props.note}>
        <Text class="text-xs text-muted-foreground">{props.note ?? ''}</Text>
      </If>
    </View>
  )
}

function StatusText(props: {
  checked: boolean
  available: boolean
  optional?: boolean
}) {
  return (
    <Text
      class={`shrink-0 text-xs font-medium ${
        !props.checked
          ? 'text-muted-foreground'
          : props.available
            ? 'text-chart-2'
            : props.optional
              ? 'text-muted-foreground'
              : 'text-destructive'
      }`}
    >
      {!props.checked
        ? '检测中…'
        : props.available
          ? '已就绪'
          : props.optional
            ? '未安装（可选）'
            : '未安装'}
    </Text>
  )
}

export function OnboardingPage() {
  const initialPlatform: GuidePlatform =
    state().platform === 'windows' ? 'windows' : 'macos'
  const guidePlatform = signal<GuidePlatform>(initialPlatform)
  const showFfmpegGuide = signal(false)

  if (state().checks.length === 0 && !state().checking_system) {
    void workspace.runSystemCheck()
  }

  const checked = () => state().checks.length > 0
  const findCheck = (name: string) =>
    state().checks.find(item => item.name === name)
  const ffmpeg = () => findCheck('ffmpeg')
  const ffprobe = () => findCheck('ffprobe')
  const sensevoice = () => findCheck('SenseVoice')
  const ytdlp = () => findCheck('yt-dlp')
  const node = () => findCheck('node')

  const ffmpegReady = () =>
    Boolean(ffmpeg()?.available && ffprobe()?.available)
  const sensevoiceReady = () => Boolean(sensevoice()?.available)
  const onlineReady = () => Boolean(ytdlp()?.available && node()?.available)

  const ffmpegDetail = () => {
    if (!checked()) return '正在检测本机 FFmpeg / FFprobe…'
    if (ffmpegReady()) {
      return ffmpeg()?.version ?? 'FFmpeg 与 FFprobe 均已可用'
    }
    const missing = [
      !ffmpeg()?.available ? 'ffmpeg' : '',
      !ffprobe()?.available ? 'ffprobe' : '',
    ].filter(Boolean)
    return `未检测到 ${missing.join(' / ')}。音视频提取与硬字幕烧录需要 FFmpeg。`
  }

  const onlineDetail = () => {
    if (!checked()) return '正在检测 yt-dlp 与 Node.js 22+…'
    if (onlineReady()) {
      return [ytdlp()?.version, node()?.version].filter(Boolean).join(' · ')
    }
    const missing = [
      !ytdlp()?.available ? 'yt-dlp' : '',
      !node()?.available ? 'Node.js 22+' : '',
    ].filter(Boolean)
    return `未就绪：${missing.join('、')}。仅处理本地视频时可忽略。`
  }

  return (
    <View class="flex-1 bg-background">
      <View class="h-9 w-full shrink-0" desktop={{ windowDrag: true }} />
      <Scroll class="flex-1">
        <View class="items-center px-6 pb-8 pt-2">
          <View class="w-full max-w-2xl gap-5">
            <View class="flex-row items-start justify-between gap-4">
              <View class="min-w-0 flex-1 flex-row items-center gap-3">
                <Logo />
                <View class="min-w-0 flex-1 gap-1">
                  <Text class="text-lg font-semibold text-foreground">
                    欢迎使用视频翻译助手
                  </Text>
                  <Text class="text-sm text-muted-foreground">
                    首次启动前检查本地依赖，准备好 FFmpeg 与语音识别模型即可开始处理视频。
                  </Text>
                </View>
              </View>
              <View class="shrink-0 flex-row gap-1 rounded-lg border border-border bg-muted p-1">
                <GhostButton
                  label="macOS"
                  selected={guidePlatform() === 'macos'}
                  onPress={() => {
                    guidePlatform.set('macos')
                    showFfmpegGuide.set(true)
                  }}
                />
                <GhostButton
                  label="Windows"
                  selected={guidePlatform() === 'windows'}
                  onPress={() => {
                    guidePlatform.set('windows')
                    showFfmpegGuide.set(true)
                  }}
                />
              </View>
            </View>

            <SectionCard class="gap-4 p-5">
              <View class="flex-row items-center justify-between gap-3">
                <View class="min-w-0 flex-1 gap-0.5">
                  <Text class="text-base font-semibold text-foreground">
                    1. 音视频处理 · FFmpeg（必选）
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {ffmpegDetail()}
                  </Text>
                </View>
                <View class="shrink-0 flex-row items-center gap-2">
                  <StatusText checked={checked()} available={ffmpegReady()} />
                  <If when={ffmpegReady()}>
                    <OutlineButton
                      label={showFfmpegGuide() ? '收起指引' : '安装指引'}
                      onPress={() => showFfmpegGuide.update(open => !open)}
                    />
                  </If>
                  <OutlineButton
                    label={state().checking_system ? '检测中…' : '重新检测'}
                    disabled={state().checking_system}
                    onPress={() => void workspace.runSystemCheck()}
                  />
                </View>
              </View>

              <If when={!ffmpegReady() || showFfmpegGuide()}>
                <If when={guidePlatform() === 'macos'}>
                  <View class="gap-2.5">
                    <CommandRow
                      title="推荐 · Homebrew 安装（含 libass，支持硬字幕烧录）"
                      command={FFMPEG_MAC_CMD}
                      note="如不需要烧录硬字幕，也可运行 brew install ffmpeg。安装完成后点击右上角「重新检测」。"
                    />
                    <View class="flex-row flex-wrap gap-2">
                      <OutlineButton
                        label="查看 Homebrew 官网"
                        onPress={() => workspace.openUrl('https://brew.sh')}
                      />
                      <OutlineButton
                        label="查看 FFmpeg 官网"
                        onPress={() =>
                          workspace.openUrl('https://ffmpeg.org/download.html')
                        }
                      />
                    </View>
                  </View>
                </If>
                <If when={guidePlatform() === 'windows'}>
                  <View class="gap-2.5">
                    <CommandRow
                      title="方式一（推荐 · Winget，Windows 10/11 自带）"
                      command={FFMPEG_WIN_WINGET_CMD}
                      note="在「终端」或 PowerShell 中运行，包含完整 ffmpeg 与 ffprobe。安装后点击「重新检测」或重启应用。"
                    />
                    <CommandRow
                      title="方式二 · Scoop"
                      command={FFMPEG_WIN_SCOOP_CMD}
                    />
                    <View class="gap-2 rounded-lg border border-border bg-muted px-3 py-2.5">
                      <Text class="text-xs font-medium text-foreground">
                        方式三 · 手动下载压缩包
                      </Text>
                      <Text class="text-xs text-muted-foreground">
                        1. 打开 Gyan.dev 下载 ffmpeg-release-essentials.zip（或
                        full 构建）；{'\n'}
                        2. 解压到 C:\ffmpeg，确认 C:\ffmpeg\bin 中包含
                        ffmpeg.exe 与 ffprobe.exe；{'\n'}
                        3. 将 C:\ffmpeg\bin 添加到系统环境变量 Path，或直接放在
                        C:\ffmpeg\bin 后点击「重新检测」。
                      </Text>
                      <View class="flex-row flex-wrap gap-2">
                        <OutlineButton
                          label="打开 Windows 下载页"
                          onPress={() =>
                            workspace.openUrl(
                              'https://www.gyan.dev/ffmpeg/builds/'
                            )
                          }
                        />
                        <OutlineButton
                          label="查看 FFmpeg 官网"
                          onPress={() =>
                            workspace.openUrl(
                              'https://ffmpeg.org/download.html'
                            )
                          }
                        />
                      </View>
                    </View>
                  </View>
                </If>
              </If>
            </SectionCard>

            <SectionCard class="gap-3 p-5">
              <View class="flex-row items-center justify-between gap-3">
                <View class="min-w-0 flex-1 gap-0.5">
                  <Text class="text-base font-semibold text-foreground">
                    2. 本地语音识别 · SenseVoice（推荐）
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {sensevoiceReady()
                      ? `模型已安装：${sensevoice()?.version ?? ''}`
                      : '已内置 sherpa-onnx 推理引擎，一键下载 SenseVoice 模型（约 228 MB）即可离线识别语音；仅翻译已有 SRT 可跳过。'}
                  </Text>
                </View>
                <View class="shrink-0 flex-row items-center gap-3">
                  <StatusText
                    checked={checked()}
                    available={sensevoiceReady()}
                    optional
                  />
                  <If when={!sensevoiceReady()}>
                    <OutlineButton
                      label={
                        state().downloading_sensevoice
                          ? '下载中…'
                          : '下载 SenseVoice'
                      }
                      disabled={state().downloading_sensevoice}
                      onPress={() => void workspace.downloadSensevoice()}
                    />
                  </If>
                </View>
              </View>
            </SectionCard>

            <SectionCard class="gap-3 p-5">
              <View class="flex-row items-center justify-between gap-3">
                <View class="min-w-0 flex-1 gap-0.5">
                  <Text class="text-base font-semibold text-foreground">
                    3. 在线视频下载 · yt-dlp & Node.js 22+（可选）
                  </Text>
                  <Text class="text-xs text-muted-foreground">
                    {onlineDetail()}
                  </Text>
                </View>
                <StatusText
                  checked={checked()}
                  available={onlineReady()}
                  optional
                />
              </View>
              <If when={checked() && !onlineReady()}>
                <If when={guidePlatform() === 'macos'}>
                  <CommandRow
                    title="macOS · Homebrew 一键安装"
                    command={ONLINE_MAC_CMD}
                  />
                </If>
                <If when={guidePlatform() === 'windows'}>
                  <CommandRow
                    title="Windows · Winget 一键安装"
                    command={ONLINE_WIN_CMD}
                  />
                </If>
              </If>
            </SectionCard>

            <View class="flex-row items-center justify-between gap-4 pt-1">
              <Text class="min-w-0 flex-1 text-xs text-muted-foreground">
                {ffmpegReady()
                  ? '核心环境已就绪；翻译字幕或整理文稿可在设置中配置模型服务。'
                  : '尚未检测到 FFmpeg，建议安装后再处理音视频；也可先进入工作区导入 SRT 字幕。'}
              </Text>
              <View class="shrink-0 flex-row items-center gap-2">
                <OutlineButton
                  label="配置模型服务"
                  onPress={() => {
                    workspace.completeOnboarding()
                    openSettings(1)
                  }}
                />
                <PrimaryButton
                  label={ffmpegReady() ? '开始使用' : '跳过，先进入工作区'}
                  onPress={() => workspace.completeOnboarding()}
                />
              </View>
            </View>
          </View>
        </View>
      </Scroll>
    </View>
  )
}
