import { Text, View, signal } from 'nsh'
import { AlertDialog } from 'nsh/base'
import { Workspace } from 'video-translate/native'
import type { AppUpdate, TemporaryCache } from 'video-translate/native'
import { OutlineButton, SectionCard } from '../components/ui'
import { state, workspace } from '../store'

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

export function Maintenance() {
  const checking = signal(false)
  const latest = signal<AppUpdate | null>(null)
  const updateMessage = signal('')
  const cache = signal<TemporaryCache | null>(null)
  const cachePending = signal<'refresh' | 'clear' | null>(null)
  const cacheMessage = signal('')
  const resetMessage = signal('')

  const checkUpdate = async () => {
    checking.set(true)
    latest.set(null)
    updateMessage.set('')
    try {
      const update = await Workspace.checkUpdate()
      latest.set(update)
      updateMessage.set(
        update ? `发现新版本 v${update.version}` : '当前已是最新版本'
      )
    } catch (error) {
      updateMessage.set(`检查更新失败：${errorMessage(error)}`)
    } finally {
      checking.set(false)
    }
  }

  const refreshCache = async (clear = false) => {
    cachePending.set(clear ? 'clear' : 'refresh')
    cacheMessage.set('')
    try {
      if (clear) {
        const removed = await workspace.temporaryCache(true)
        cacheMessage.set(
          `已清理 ${removed.files} 个文件，释放 ${formatBytes(removed.bytes)}`
        )
      }
      cache.set(await workspace.temporaryCache(false))
    } catch (error) {
      cache.set(null)
      cacheMessage.set(`临时缓存操作失败：${errorMessage(error)}`)
    } finally {
      cachePending.set(null)
    }
  }

  const clearCache = async () => {
    const { action } = await AlertDialog.show({
      title: '清理临时缓存？',
      description:
        '将删除可清理的音频和识别分段缓存，保留任务记录、源文件和导出文件。',
      actions: [
        { id: 'cancel', label: '取消', role: 'cancel' },
        { id: 'clear', label: '清理缓存', role: 'destructive' },
      ],
    })
    if (action === 'clear') await refreshCache(true)
  }

  const resetSettings = async () => {
    const { action } = await AlertDialog.show({
      title: '重置应用设置？',
      description:
        '将恢复默认设置，清除模型服务 API Key，并重新打开环境引导。任务记录和导出文件会保留。',
      actions: [
        { id: 'cancel', label: '取消', role: 'cancel' },
        { id: 'reset', label: '重置设置', role: 'destructive' },
      ],
    })
    if (action !== 'reset') return
    try {
      workspace.resetSettings()
    } catch (error) {
      resetMessage.set(errorMessage(error))
    }
  }

  void refreshCache()

  return (
    <>
      <SectionCard>
        <Text class="text-sm font-semibold text-foreground">软件更新</Text>
        <View class="flex-row items-center justify-between gap-3">
          <Text class="text-sm text-foreground">视频翻译助手</Text>
          <Text class="text-sm text-muted-foreground">{`v${state().app_version}`}</Text>
        </View>
        <View class="flex-row flex-wrap gap-2">
          <OutlineButton
            label={checking() ? '检查中…' : '检查更新'}
            disabled={checking()}
            onPress={() => void checkUpdate()}
          />
          <If when={latest()}>
            <OutlineButton
              label="打开发布页"
              onPress={() => {
                const update = latest()
                if (update) workspace.openUrl(update.url)
              }}
            />
          </If>
        </View>
        <If when={updateMessage()}>
          <Text class="text-sm text-muted-foreground">{updateMessage()}</Text>
        </If>
      </SectionCard>
      <SectionCard>
        <Text class="text-sm font-semibold text-foreground">临时缓存</Text>
        <Text class="text-sm text-muted-foreground">
          清理已结束任务和残留的中间文件，保留未完成任务的恢复进度。
        </Text>
        <View class="flex-row items-center justify-between gap-3">
          <Text class="text-sm text-muted-foreground">可清理空间</Text>
          <Text class="text-sm text-foreground">
            {cachePending() === 'refresh'
              ? '计算中…'
              : cache()
                ? formatBytes(cache()?.bytes ?? 0)
                : '—'}
          </Text>
        </View>
        <View class="flex-row items-center justify-between gap-3">
          <Text class="text-sm text-muted-foreground">可清理文件数</Text>
          <Text class="text-sm text-foreground">{cache()?.files ?? '—'}</Text>
        </View>
        <If when={cache()}>
          <View class="gap-1">
            <Text class="text-sm text-muted-foreground">缓存目录</Text>
            <Text class="rounded-md bg-muted px-2 py-1.5 font-mono text-xs text-foreground">
              {cache()?.path ?? ''}
            </Text>
          </View>
        </If>
        <View class="flex-row flex-wrap gap-2">
          <OutlineButton
            label="刷新"
            disabled={cachePending() !== null}
            onPress={() => void refreshCache()}
          />
          <OutlineButton
            label="打开目录"
            disabled={!cache()?.exists}
            onPress={() => {
              const current = cache()
              if (current?.exists) workspace.openPath(current.path)
            }}
          />
          <OutlineButton
            label={cachePending() === 'clear' ? '清理中…' : '清理缓存'}
            disabled={cachePending() !== null || !cache()?.files}
            onPress={() => void clearCache()}
          />
        </View>
        <If when={cacheMessage()}>
          <Text class="text-sm text-muted-foreground">{cacheMessage()}</Text>
        </If>
      </SectionCard>
      <SectionCard>
        <Text class="text-sm font-semibold text-destructive">重置应用设置</Text>
        <Text class="text-sm text-muted-foreground">
          恢复默认设置并重新打开环境引导。
        </Text>
        <View class="flex-row">
          <OutlineButton
            label="重置设置"
            onPress={() => void resetSettings()}
          />
        </View>
        <If when={resetMessage()}>
          <Text class="text-sm text-destructive">{resetMessage()}</Text>
        </If>
      </SectionCard>
    </>
  )
}
