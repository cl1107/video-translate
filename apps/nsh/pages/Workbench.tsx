import { Clipboard, List, Scroll, Text, View, signal, windowSize } from 'nsh'
import { Button, NavPage } from 'nsh/base'
import { titleBar } from 'nsh/desktop'
import {
  BarProgress,
  BurnCheckbox,
  Field,
  GhostButton,
  Icon,
  Logo,
  NavButton,
  OutlineButton,
  PrimaryButton,
  SectionCard,
  ServiceSelect,
  ThemeButton,
} from '../components/ui'
import { pushReview } from '../nav'
import { OnboardingPage } from './Onboarding'
import { SettingsPage } from './Settings'
import {
  canReuseTask,
  formatStamp,
  isRunning,
  openSettings,
  pathsFromUris,
  pickAndAdd,
  selectedTask,
  state,
  statusLabel,
  visibleTasks,
  workspace,
} from '../store'

function Header() {
  const paddingLeft = () =>
    windowSize().width < 1150 ? Math.max(titleBar().left, 24) : 24
  const paddingRight = () => {
    // The centered max-w-5xl row already clears part of the native controls.
    const gutter = Math.max(0, (windowSize().width - 1024) / 2)
    return Math.max(24, titleBar().right + 8 - gutter)
  }
  const count = () => visibleTasks().length
  return (
    <View
      class="h-14 items-center border-b border-border bg-card"
      desktop={{ windowDrag: true }}
    >
      <View
        class="h-full w-full max-w-5xl flex-row items-center justify-between gap-3 px-6"
        style={{ paddingLeft: paddingLeft(), paddingRight: paddingRight() }}
      >
        <View class="flex-row items-center gap-2">
          <Logo />
          <Text class="text-base font-semibold text-foreground">
            视频翻译助手
          </Text>
          <View class="h-5 w-px bg-border" />
          <NavButton
            name="captions"
            label="字幕"
            selected={state().kind === 'subtitle'}
            onPress={() => workspace.setKind('subtitle')}
          />
          <NavButton
            name="document"
            label="文稿"
            selected={state().kind === 'document'}
            onPress={() => workspace.setKind('document')}
          />
        </View>
        <View class="flex-row items-center gap-2">
          <View class="flex-row gap-1 rounded-lg border border-border bg-background p-1">
            <NavButton
              name="upload"
              label="添加"
              selected={state().panel === 'add'}
              onPress={() => workspace.setPanel('add')}
            />
            <NavButton
              name="tasks"
              label={count() > 0 ? `任务 ${count()}` : '任务'}
              selected={state().panel === 'tasks'}
              onPress={() => workspace.setPanel('tasks')}
            />
          </View>
          <View class="h-5 w-px bg-border" />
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
          ? '只生成原文 SRT，无需模型服务'
          : '生成原文 / 译文 / 双语 · 需配置模型服务'}
      </Text>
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
            class={`items-center gap-3 rounded-xl border border-dashed px-5 py-6 ${dragging() ? 'border-ring bg-muted' : 'border-input bg-card'}`}
            onFileDragEnter={() => dragging.set(true)}
            onFileDragLeave={() => dragging.set(false)}
            onFileDrop={event => {
              dragging.set(false)
              void workspace.addPaths(pathsFromUris(event.uris))
            }}
          >
            <View class="size-12 items-center justify-center rounded-lg bg-muted">
              <Icon name="upload" size={24} />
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
          <View class="flex-row items-center gap-3">
            <View class="h-px flex-1 bg-border" />
            <Text class="text-xs text-muted-foreground">或使用在线链接</Text>
            <View class="h-px flex-1 bg-border" />
          </View>
          <SectionCard class="gap-3">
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
            <Field
              multiline
              accessibilityLabel="本地文件、字幕或视频链接"
              value={state().path_draft}
              placeholder="本地文件、字幕或视频链接"
              onChange={value => workspace.setPathDraft(value)}
            />
            <View class="flex-row items-center justify-between">
              <OutlineButton
                label="导入字幕"
                onPress={() => void pickAndAdd('subtitles')}
              />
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

function formatTaskLogs(
  logs: Array<{ level: string; message: string; details?: string | null }>
) {
  return logs
    .slice()
    .reverse()
    .slice(0, 40)
    .map(log =>
      log.details
        ? `[${log.level}] ${log.message}\n${log.details}`
        : `[${log.level}] ${log.message}`
    )
    .join('\n')
}

function SelectedBody() {
  const logs = signal(false)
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
  const logText = () => formatTaskLogs(task()?.logs ?? [])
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
        <PrimaryButton
          label="校对工作台"
          onPress={() => {
            const id = task()?.id
            if (id) pushReview(id)
          }}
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
        <OutlineButton
          label={logs() ? '收起日志' : '查看日志'}
          onPress={() => logs.update(open => !open)}
        />
        <OutlineButton
          label="删除"
          onPress={() => {
            const id = task()?.id
            if (id) workspace.deleteTask(id)
          }}
        />
      </View>
      <If when={outputDir()}>
        <View class="flex-row flex-wrap items-center justify-between gap-2">
          <Text class="min-w-0 flex-1 text-xs text-muted-foreground">
            产物目录 {outputDir()}
          </Text>
          <OutlineButton
            label="打开目录"
            onPress={() => {
              const dir = outputDir()
              if (dir) workspace.openPath(dir)
            }}
          />
        </View>
      </If>
      <If when={logs()}>
        <View class="gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-xs font-medium text-muted-foreground">
              任务日志（最近 {Math.min(task()?.logs.length ?? 0, 40)} 条）
            </Text>
            <OutlineButton
              label="复制日志"
              disabled={!logText()}
              onPress={() => {
                const text = logText()
                if (text) void copyTaskText(text)
              }}
            />
          </View>
          <View class="rounded-md border border-border bg-muted p-3">
            <Text class="text-xs text-muted-foreground">
              {logText() || '暂无日志'}
            </Text>
          </View>
        </View>
      </If>
    </View>
  )
}

function TasksPanel() {
  const empty = () => visibleTasks().length === 0
  return (
    <View class="flex-1 items-center px-6 py-6">
      <View class="w-full max-w-[976px] flex-1 gap-4">
        <View class="flex-row items-center justify-between">
          <Text class="text-lg font-semibold text-foreground">
            {state().kind === 'document' ? '文稿任务' : '字幕任务'}
          </Text>
          <View class="flex-row gap-2">
            <OutlineButton
              label="导入字幕"
              onPress={() => void pickAndAdd('subtitles')}
            />
            <OutlineButton
              label="清理已结束"
              onPress={() => workspace.deleteFinished()}
            />
          </View>
        </View>
        <If when={empty()}>
          <SectionCard class="items-center gap-3 py-10">
            <Icon name="video" size={36} />
            <Text class="text-base font-semibold text-foreground">
              {state().kind === 'document' ? '暂无文稿任务' : '暂无字幕任务'}
            </Text>
            <Text class="text-sm text-muted-foreground">
              添加本地视频或在线链接，开始第一个任务
            </Text>
            <PrimaryButton
              label="添加文件或链接"
              onPress={() => workspace.setPanel('add')}
            />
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
            const running = () => isRunning(task().status)
            const statusColor = () =>
              task().status === 'failed'
                ? 'text-destructive'
                : running() || task().status === 'completed'
                  ? 'text-chart-2'
                  : 'text-muted-foreground'
            return (
              <View class="gap-2">
                <Button
                  selected={selected()}
                  onPress={() => workspace.selectTask(task().id)}
                  class="w-full gap-2 rounded-lg border border-border bg-card px-4 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring selected:border-ring"
                >
                  <View class="flex-row items-center gap-3">
                    <Icon
                      name={state().kind === 'document' ? 'document' : 'video'}
                      class="tint-muted-foreground"
                    />
                    <View class="min-w-0 flex-1 gap-1">
                      <Text
                        class="text-sm font-medium text-foreground"
                        style={{
                          numberOfLines: 1,
                          textOverflow: 'ellipsis-middle',
                        }}
                      >
                        {task().video_file.name}
                      </Text>
                      <Text
                        class="text-xs text-muted-foreground"
                        style={{ fontVariant: 'tabular-nums' }}
                      >
                        {formatStamp(task().created_at)} ·{' '}
                        {task().segments.length} 段 · {task().source_language} →{' '}
                        {task().target_language}
                      </Text>
                    </View>
                    <Text
                      class={`shrink-0 text-xs font-medium ${statusColor()}`}
                    >
                      {statusLabel[task().status] ?? task().status}
                    </Text>
                  </View>
                  <If when={running()}>
                    <BarProgress value={task().progress} />
                  </If>
                </Button>
                <If when={selected()}>
                  <SectionCard class="gap-3 p-4">
                    <SelectedBody />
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
  return (
    <NavPage
      title="视频翻译助手"
      header={
        <If when={!state().onboarding_open && state().panel !== 'settings'}>
          <Header />
        </If>
      }
    >
      <View class="flex-1 bg-background">
        <Banner />
        <If when={state().onboarding_open}>
          <OnboardingPage />
        </If>
        <If when={!state().onboarding_open && state().panel === 'add'}>
          <AddPanel />
        </If>
        <If when={!state().onboarding_open && state().panel === 'tasks'}>
          <TasksPanel />
        </If>
        <If when={!state().onboarding_open && state().panel === 'settings'}>
          <SettingsPage />
        </If>
      </View>
    </NavPage>
  )
}
