import {
  Clipboard,
  List,
  Scroll,
  Text,
  View,
  effect,
  signal,
  windowSize,
} from 'nsh'
import {
  AlertDialog,
  Button,
  NavPage,
  ResizablePanel,
  ResizablePanelGroup,
  Sheet,
  Tooltip,
} from 'nsh/base'
import { titleBar } from 'nsh/desktop'
import {
  BarProgress,
  BurnCheckbox,
  Field,
  GhostButton,
  Icon,
  Logo,
  NavButton,
  OptionField,
  OutlineButton,
  PrimaryButton,
  SectionCard,
  SegmentedButton,
  ServiceSelect,
  ThemeButton,
  WorkflowButton,
} from '../components/ui'
import type { TaskLog } from '../types'
import { nav, pushReview } from '../nav'
import { OnboardingPage } from './Onboarding'
import { SettingsPage } from './Settings'
import {
  canReuseTask,
  formatStamp,
  isRunning,
  isTerminal,
  openSettings,
  pathsFromUris,
  pickAndAdd,
  selectedTask,
  state,
  statusLabel,
  visibleTasks,
  workspace,
} from '../store'

const compactTasks = () => windowSize().width < 1000
const minImportWidth = 480
const minTaskWidth = 350
const maxTaskWidth = 760
const taskWidthRatio = signal(0.38)
const burnModes = [
  { value: 'bilingual', title: '双语堆叠（原文上 / 译文下）' },
  { value: 'translated', title: '仅译文' },
  { value: 'original', title: '仅原文' },
]

function Header(props: { tasksOpen: boolean; openTasks: () => void }) {
  const compactWorkflow = () => windowSize().width < 900
  const count = () => visibleTasks().length
  const failed = () => visibleTasks().some(task => task.status === 'failed')
  return (
    <View
      class="h-14 items-center border-b border-border bg-card"
      desktop={{ windowDrag: true }}
    >
      <View
        class="h-full w-full flex-row items-center justify-between gap-3"
        style={{
          paddingLeft: Math.max(16, titleBar().left + 12),
          paddingRight: Math.max(16, titleBar().right + 12),
        }}
      >
        <View class="min-w-0 flex-row items-center gap-3">
          <View class="flex-row items-center gap-2.5">
            <Logo />
            <Text class="text-base font-semibold text-foreground">
              视频翻译助手
            </Text>
          </View>
          <View class="flex-row items-center gap-0.5">
            <View class="mx-0.5 h-5 w-px bg-border" />
            <WorkflowButton
              name="captions"
              label="字幕"
              compact={compactWorkflow()}
              selected={state().kind === 'subtitle'}
              onPress={() => workspace.setKind('subtitle')}
            />
            <WorkflowButton
              name="document"
              label="文稿"
              compact={compactWorkflow()}
              selected={state().kind === 'document'}
              onPress={() => workspace.setKind('document')}
            />
          </View>
        </View>
        <View class="flex-row items-center gap-3">
          <If when={compactTasks()}>
            <SegmentedButton
              name="tasks"
              label="任务"
              selected={props.tasksOpen}
              badge={count() > 0 ? String(count()) : undefined}
              danger={failed()}
              onPress={props.openTasks}
            />
          </If>
          <ThemeButton />
          <NavButton
            name="settings"
            label="设置"
            onPress={() => openSettings(0)}
          />
        </View>
      </View>
    </View>
  )
}

function Banner() {
  return (
    <If when={state().message}>
      <View class="items-center px-6 pt-3">
        <View class="w-full max-w-[976px] rounded-md bg-muted px-4 py-2">
          <Text class="text-sm text-foreground">{state().message}</Text>
        </View>
      </View>
    </If>
  )
}

function ProcessingRow() {
  return (
    <SectionCard class="gap-2 p-3">
      <View class="flex-row items-center justify-between gap-3">
        <View class="flex-row gap-1 rounded-lg bg-muted p-1">
          <GhostButton
            label="翻译字幕"
            selected={state().processing === 'translate'}
            onPress={() => workspace.setProcessing('translate')}
          />
          <GhostButton
            label="仅提取原文"
            selected={state().processing === 'extract'}
            onPress={() => workspace.setProcessing('extract')}
          />
        </View>
        <BurnCheckbox />
      </View>
      <Text class="text-xs text-muted-foreground">
        {state().processing === 'extract'
          ? '只生成原文字幕，无需模型服务'
          : '生成原文 / 译文 / 双语 · 需配置模型服务'}
      </Text>
      <If when={state().burn && state().processing === 'translate'}>
        <OptionField
          label="烧录内容"
          value={state().burn_mode}
          items={burnModes}
          onChange={value => workspace.setBurnMode(value)}
        />
      </If>
      <If when={state().burn && state().processing === 'extract'}>
        <Text class="text-xs text-muted-foreground">将烧录原文字幕</Text>
      </If>
    </SectionCard>
  )
}

function AddPanel() {
  const dragging = signal(false)
  const documentKind = () => state().kind === 'document'
  return (
    <Scroll class="flex-1">
      <View class="items-center px-6 py-6">
        <View class="w-full max-w-2xl gap-4">
          <View class="gap-1">
            <Text class="text-lg font-semibold text-foreground">
              {documentKind() ? '添加要整理的音视频' : '添加要生成字幕的视频'}
            </Text>
            <Text class="text-sm text-muted-foreground">
              {documentKind()
                ? '本地文件或在线链接，识别语音并整理为 Markdown 文稿'
                : '本地文件或在线链接，识别后生成字幕；可翻译或仅提取原文'}
            </Text>
          </View>
          <View class="flex-row items-center gap-3">
            <Text class="shrink-0 text-sm font-medium text-foreground">
              模型服务
            </Text>
            <View class="min-w-0 max-w-72 flex-1">
              <ServiceSelect />
            </View>
            <OutlineButton
              label="管理服务"
              onPress={() => workspace.setPanel('settings')}
            />
          </View>
          <If when={state().kind === 'subtitle'}>
            <ProcessingRow />
          </If>
          <View
            class={`items-center gap-2 rounded-xl border border-dashed px-5 py-4 ${dragging() ? 'border-ring bg-muted' : 'border-input bg-card'}`}
            onFileDragEnter={() => dragging.set(true)}
            onFileDragLeave={() => dragging.set(false)}
            onFileDrop={event => {
              dragging.set(false)
              void workspace.addPaths(pathsFromUris(event.uris))
            }}
          >
            <View class="size-10 items-center justify-center rounded-lg bg-muted">
              <Icon name="upload" size={20} />
            </View>
            <Text class="text-base font-semibold text-foreground">
              {dragging()
                ? '释放以添加文件'
                : documentKind()
                  ? '拖拽音视频到此处'
                  : '拖拽视频到此处'}
            </Text>
            <Text class="text-sm text-muted-foreground">
              MP4 / AVI / MOV / MKV / WebM · MP3 / WAV / M4A
            </Text>
            <PrimaryButton
              label="选择文件"
              onPress={() => void pickAndAdd('video')}
            />
          </View>
          <If when={!documentKind()}>
            <SectionCard class="flex-row items-center gap-3">
              <View class="min-w-0 flex-1 gap-1">
                <Text class="text-sm font-semibold text-foreground">
                  已有字幕文件
                </Text>
                <Text class="text-xs text-muted-foreground">
                  批量导入 SRT / VTT，按上方模式处理，可在校对工作台关联视频
                </Text>
              </View>
              <OutlineButton
                label="导入字幕"
                onPress={() => void pickAndAdd('subtitles')}
              />
            </SectionCard>
          </If>
          <SectionCard class="gap-3 p-4">
            <View class="flex-row items-start gap-2">
              <Icon name="link" size={16} />
              <View class="min-w-0 flex-1 gap-1">
                <Text class="text-sm font-semibold text-foreground">
                  在线视频链接
                </Text>
                <Text class="text-xs text-muted-foreground">
                  支持 YouTube、B 站等 yt-dlp 站点，也可粘贴本地文件路径
                </Text>
              </View>
            </View>
            <View class="flex-row items-end gap-3">
              <View class="min-w-0 flex-1">
                <Field
                  multiline
                  accessibilityLabel="本地文件、字幕或视频链接"
                  value={state().path_draft}
                  placeholder="本地文件、字幕或视频链接"
                  onChange={value => workspace.setPathDraft(value)}
                />
              </View>
              <PrimaryButton
                label="开始"
                disabled={!state().path_draft.trim()}
                onPress={() => void workspace.submitInput()}
              />
            </View>
          </SectionCard>
        </View>
      </View>
    </Scroll>
  )
}

async function copyTaskText(text: string) {
  try {
    await Clipboard.writeText(text)
    workspace.setMessage('已复制到剪贴板')
  } catch (error) {
    workspace.setMessage(
      `复制失败：${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function formatLogTimestamp(timestamp: string) {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return timestamp

  const pad = (value: number) => String(value).padStart(2, '0')
  const day = [
    String(date.getFullYear()).padStart(4, '0'),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ]
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad)
  return `${day.join('-')} ${time.join(':')}`
}

function formatTaskLogs(logs: TaskLog[]) {
  return logs
    .map(log => {
      const line = `${formatLogTimestamp(log.timestamp)} [${log.level}] ${log.message}`
      return log.details ? `${line}\n${log.details}` : line
    })
    .join('\n\n')
}

function SelectedBody(props: {
  showProgress: boolean
  toggleProgress: () => void
  close?: () => void
}) {
  const task = () => selectedTask()
  const running = () => !!task() && isRunning(task()!.status)
  const paused = () => {
    const status = task()?.status
    return status === 'paused' || status === 'cancelled'
  }
  const retryable = () => {
    const status = task()?.status
    return status === 'failed' || status === 'completed'
  }
  const burnedVideo = () => task()?.output_artifacts?.burned_video ?? ''
  const outputDir = () => task()?.output_artifacts?.output_directory ?? ''
  const taskLogs = () => task()?.logs ?? []
  const recentLogText = () => formatTaskLogs(taskLogs().slice(-40))
  return (
    <View class="gap-3">
      <If when={task()?.error_message}>
        <View class="gap-2">
          <View class="flex-row items-start justify-between gap-2">
            <Text class="flex-1 text-sm text-destructive">
              {task()?.error_message ?? ''}
            </Text>
            <OutlineButton
              label="复制错误"
              onPress={() => {
                const msg = task()?.error_message
                if (msg) void copyTaskText(msg)
              }}
            />
          </View>
          <If
            when={(task()?.error_message ?? '').includes(
              '系统拒绝读取浏览器配置目录'
            )}
          >
            <View class="gap-2 rounded-md border border-border bg-muted p-3">
              <Text class="text-xs text-muted-foreground">
                点击「准备拖拽授权」将同时打开系统设置与
                Finder，把「视频翻译助手.app」拖入完全磁盘访问权限列表并重启应用；或在「设置
                → 系统」改用「Ego Lite（免授权）」。
              </Text>
              <View class="flex-row flex-wrap gap-2">
                <OutlineButton
                  label="准备拖拽授权"
                  onPress={() => workspace.prepareFullDiskAccess()}
                />
                <OutlineButton
                  label="前往设置"
                  onPress={() => workspace.setPanel('settings')}
                />
              </View>
            </View>
          </If>
        </View>
      </If>
      <View class="flex-row flex-wrap items-center gap-2">
        <If when={running()}>
          <View class="flex-row gap-2">
            <OutlineButton
              label="暂停"
              onPress={() => {
                const id = task()?.id
                if (id) workspace.pauseTask(id)
              }}
            />
            <OutlineButton
              label="取消"
              onPress={() => {
                const id = task()?.id
                if (id) workspace.cancelTask(id)
              }}
            />
          </View>
        </If>
        <If when={paused()}>
          <OutlineButton
            label="恢复"
            onPress={() => {
              const id = task()?.id
              if (id) void workspace.resumeTask(id)
            }}
          />
        </If>
        <If when={retryable()}>
          <OutlineButton
            label="重试"
            onPress={() => {
              const id = task()?.id
              if (id) void workspace.retryTask(id)
            }}
          />
        </If>
        <If when={task()?.kind === 'subtitle'}>
          <PrimaryButton
            label="校对工作台"
            onPress={() => {
              const current = task()
              if (current?.kind !== 'subtitle') return
              props.close?.()
              pushReview(current.id)
            }}
          />
        </If>
        <OutlineButton
          label={props.showProgress ? '收起进度' : '查看进度'}
          onPress={props.toggleProgress}
        />
        <If when={burnedVideo()}>
          <OutlineButton
            label="打开视频"
            onPress={() => {
              const path = burnedVideo()
              if (path) workspace.openPath(path)
            }}
          />
        </If>
        <If when={canReuseTask(task())}>
          <OutlineButton
            label={task()?.kind === 'document' ? '复用到字幕' : '复用到文稿'}
            onPress={() =>
              void workspace.reuseSelected(
                task()?.kind === 'document' ? 'subtitle' : 'document'
              )
            }
          />
        </If>
      </View>
      <If when={outputDir()}>
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <Text class="min-w-0 flex-1 text-xs text-muted-foreground">
            产物目录 {outputDir()}
          </Text>
        </View>
      </If>
      <If when={props.showProgress}>
        <View class="gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-xs font-medium text-muted-foreground">
              任务进度（显示 {Math.min(taskLogs().length, 40)} /{' '}
              {taskLogs().length} 条）
            </Text>
            <OutlineButton
              label="复制进度"
              disabled={!taskLogs().length}
              onPress={() => {
                const text = formatTaskLogs(taskLogs())
                if (text) void copyTaskText(text)
              }}
            />
          </View>
          <View class="rounded-md border border-border bg-muted p-3">
            <Text class="text-xs text-muted-foreground">
              {recentLogText() || '暂无进度记录'}
            </Text>
          </View>
        </View>
      </If>
    </View>
  )
}

function TaskAction(props: {
  icon: string
  label: string
  taskName: string
  destructive?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Button
      class={`size-8 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 ${props.destructive ? 'hover:bg-destructive/10' : 'hover:bg-accent'}`}
      accessibilityLabel={`${props.label} ${props.taskName}`}
      tooltip={
        <Tooltip
          delay={350}
          class="rounded-md border border-border bg-popover px-2 py-1"
        >
          <Text class="text-xs text-popover-foreground">{props.label}</Text>
        </Tooltip>
      }
      disabled={props.disabled}
      onPress={props.onPress}
    >
      <Icon
        name={props.icon}
        class={props.destructive ? 'tint-destructive' : 'tint-muted-foreground'}
      />
    </Button>
  )
}

async function confirmTaskDeletion(title: string) {
  const { action } = await AlertDialog.show({
    title,
    description: '是否同时删除任务生成的字幕、文稿或烧录视频？',
    closeOnEscape: true,
    actions: [
      { id: 'cancel', label: '取消', role: 'cancel' },
      { id: 'task', label: '仅删除任务' },
      { id: 'artifacts', label: '删除任务和产物', role: 'destructive' },
    ],
  })
  return action
}

function TasksPanel(props: { close?: () => void }) {
  const progressTaskId = signal<string | null>(null)
  const empty = () => visibleTasks().length === 0
  return (
    <View class="flex-1 px-4 py-6">
      <View class="min-w-0 flex-1 gap-4">
        <View class="flex-row items-center justify-between">
          <Text class="text-lg font-semibold text-foreground">
            {state().kind === 'document' ? '文稿任务' : '字幕任务'}
          </Text>
          <View class="flex-row gap-2">
            <If when={!empty()}>
              <OutlineButton
                label="清理已结束"
                disabled={!visibleTasks().some(task => isTerminal(task.status))}
                onPress={async () => {
                  const kind = state().kind
                  const action = await confirmTaskDeletion('清理已结束的任务？')
                  if (action === 'task' || action === 'artifacts')
                    await workspace.deleteFinished(kind, action === 'artifacts')
                }}
              />
            </If>
            <If when={props.close}>
              <OutlineButton label="关闭" onPress={() => props.close?.()} />
            </If>
          </View>
        </View>
        <If when={empty()}>
          <SectionCard class="items-center gap-3 py-10">
            <Icon name="video" size={36} />
            <Text class="text-base font-semibold text-foreground">
              {state().kind === 'document' ? '暂无文稿任务' : '暂无字幕任务'}
            </Text>
            <Text class="text-sm text-muted-foreground">
              从左侧添加素材，开始第一个任务
            </Text>
          </SectionCard>
        </If>
        <List
          each={visibleTasks()}
          keyExtractor={task => task.id}
          estimatedItemSize={76}
          contentStyle={{ gap: 8, paddingBottom: 4 }}
          class="flex-1"
        >
          {task => {
            const selected = () => state().selected_id === task().id
            const showProgress = () =>
              selected() && progressTaskId() === task().id
            const running = () => isRunning(task().status)
            const outputDir = () => task().output_artifacts?.output_directory
            const isDocument = () => task().kind === 'document'
            const documentPath = () => {
              const current = task()
              if (current.status === 'completed')
                return current.output_artifacts?.polished_markdown
            }
            const videoPath = () => task().output_artifacts?.burned_video
            const toggleProgress = () => {
              const id = task().id
              progressTaskId.set(showProgress() ? null : id)
            }
            const statusColor = () =>
              task().status === 'failed'
                ? 'text-destructive'
                : running() || task().status === 'completed'
                  ? 'text-chart-2'
                  : 'text-muted-foreground'
            return (
              <View class="gap-2">
                <View
                  class={`flex-row items-center gap-1 rounded-lg border bg-card pr-2 hover:bg-muted ${selected() ? 'border-ring' : 'border-border'}`}
                >
                  <Button
                    selected={selected()}
                    onPress={() => {
                      progressTaskId.set(null)
                      workspace.selectTask(task().id)
                    }}
                    class="min-w-0 flex-1 gap-2 rounded-md px-3 py-3 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <View class="flex-row items-center gap-3">
                      <Icon
                        name={
                          state().kind === 'document' ? 'document' : 'video'
                        }
                        class="tint-muted-foreground"
                      />
                      <View class="min-w-0 flex-1 gap-1">
                        <View class="flex-row items-center gap-2">
                          <Text
                            class="min-w-0 shrink text-sm font-medium text-foreground"
                            style={{
                              numberOfLines: 1,
                              textOverflow: 'ellipsis-middle',
                            }}
                          >
                            {task().video_file.name}
                          </Text>
                          <Text
                            class={`shrink-0 text-xs font-medium ${statusColor()}`}
                          >
                            {statusLabel[task().status] ?? task().status}
                          </Text>
                        </View>
                        <Text
                          class="text-xs text-muted-foreground"
                          style={{ fontVariant: 'tabular-nums' }}
                        >
                          {formatStamp(task().created_at)} ·{' '}
                          {task().segments.length} 段 · {task().source_language}{' '}
                          → {task().target_language}
                        </Text>
                      </View>
                    </View>
                    <If when={running()}>
                      <BarProgress value={task().progress} />
                    </If>
                  </Button>
                  <View class="shrink-0 flex-row items-center gap-1">
                    <TaskAction
                      icon="folder"
                      label="打开产物目录"
                      taskName={task().video_file.name}
                      disabled={!outputDir()}
                      onPress={() => {
                        const path = outputDir()
                        if (path) workspace.openPath(path)
                      }}
                    />
                    <If when={isDocument()}>
                      <TaskAction
                        icon="document"
                        label="查看文稿"
                        taskName={task().video_file.name}
                        disabled={!documentPath()}
                        onPress={() => {
                          const path = documentPath()
                          if (!path) return
                          props.close?.()
                          nav.push({ name: 'document', id: task().id, path })
                        }}
                      />
                    </If>
                    <If when={!isDocument()}>
                      <TaskAction
                        icon="video"
                        label="打开视频"
                        taskName={task().video_file.name}
                        disabled={!videoPath()}
                        onPress={() => {
                          const path = videoPath()
                          if (path) workspace.openPath(path)
                        }}
                      />
                    </If>
                    <TaskAction
                      icon="trash"
                      label="删除任务"
                      taskName={task().video_file.name}
                      destructive
                      onPress={async () => {
                        const { id, video_file } = task()
                        const action = await confirmTaskDeletion(
                          `删除任务「${video_file.name}」？`
                        )
                        if (action === 'task' || action === 'artifacts')
                          await workspace.deleteTask(id, action === 'artifacts')
                      }}
                    />
                  </View>
                </View>
                <If when={selected()}>
                  <SectionCard class="gap-3 p-4">
                    <SelectedBody
                      showProgress={showProgress()}
                      toggleProgress={toggleProgress}
                      close={props.close}
                    />
                  </SectionCard>
                </If>
              </View>
            )
          }}
        </List>
      </View>
    </View>
  )
}

export function Workbench() {
  const tasksOpen = signal(false)
  effect(() => {
    if (!compactTasks() || state().panel === 'settings') tasksOpen.set(false)
  })
  return (
    <NavPage
      title="视频翻译助手"
      header={
        <If when={!state().onboarding_open && state().panel !== 'settings'}>
          <Header
            tasksOpen={tasksOpen()}
            openTasks={() => tasksOpen.set(true)}
          />
        </If>
      }
    >
      <View class="flex-1 bg-background">
        <Banner />
        <If when={state().onboarding_open}>
          <OnboardingPage />
        </If>
        <If when={!state().onboarding_open && state().panel === 'add'}>
          <ResizablePanelGroup
            class="min-h-0 flex-1"
            handleClass="bg-border group-hover:bg-ring group-active:bg-ring"
            handleThumbClass="h-5 w-[3px] rounded-full bg-muted-foreground opacity-0 group-hover:opacity-60 group-active:opacity-80"
            handleAccessibilityLabel="调整任务栏宽度"
          >
            <ResizablePanel minSize={minImportWidth} class="min-w-0">
              <AddPanel />
            </ResizablePanel>
            <ResizablePanel
              visible={!compactTasks()}
              minSize={minTaskWidth}
              maxSize={maxTaskWidth}
              size={windowSize().width * taskWidthRatio()}
              onResize={event =>
                taskWidthRatio.set(event.size / windowSize().width)
              }
              class="min-w-0 bg-background"
            >
              <TasksPanel />
            </ResizablePanel>
          </ResizablePanelGroup>
          <Sheet
            side="right"
            open={compactTasks() && tasksOpen()}
            onOpenChange={event => tasksOpen.set(event.open)}
            accessibilityLabel="任务"
            popupClass="border-l border-border bg-background"
            popupStyle={{ width: Math.min(windowSize().width, 460) }}
            backdropClass="bg-foreground/20"
          >
            <TasksPanel close={() => tasksOpen.set(false)} />
          </Sheet>
        </If>
        <If when={!state().onboarding_open && state().panel === 'settings'}>
          <SettingsPage />
        </If>
      </View>
    </NavPage>
  )
}
