import { Scroll, Text, View } from 'nsh'
import { NavPage, TextView } from 'nsh/base'
import { titleBar } from 'nsh/desktop'
import { NavButton } from '../components/ui'
import { nav } from '../nav'
import { taskById, workspace } from '../store'

export function DocumentPreview(props: { id: string; path: string }) {
  const markdown = workspace.readMarkdown(props.path)
  return (
    <NavPage
      title="文稿预览"
      header={
        <View
          class="h-14 flex-row items-center gap-3 border-b border-border bg-card px-6"
          desktop={{ windowDrag: true }}
          style={{
            paddingLeft: Math.max(titleBar().left, 24),
            paddingRight: Math.max(titleBar().right + 8, 24),
          }}
        >
          <NavButton name="back" label="返回" onPress={() => nav.pop()} />
          <View class="min-w-0 flex-1 gap-1">
            <Text class="text-base font-semibold text-foreground">文稿预览</Text>
            <Text
              class="text-xs text-muted-foreground"
              style={{ numberOfLines: 1, textOverflow: 'ellipsis-middle' }}
            >
              {taskById(props.id)?.video_file.name ?? ''}
            </Text>
          </View>
        </View>
      }
    >
      <Scroll class="flex-1">
        <View class="items-center px-6 py-8">
          <TextView markdown={markdown} selectable class="w-full max-w-3xl" />
        </View>
      </Scroll>
    </NavPage>
  )
}
