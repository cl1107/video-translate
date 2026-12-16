import { expect, open, test } from 'nsh/test'
import { Workspace } from 'video-translate/native'
import type { Snapshot } from './types'

const fixture = new URL('./tests/fixtures/sample.srt', import.meta.url).pathname

async function start(sync = true) {
  const dir = Workspace.configureTest(sync)
  const app = await open('.', { width: 1200, height: 800, platform: 'macos' })
  return { app, dir }
}

async function uncheckBurn(app: Awaited<ReturnType<typeof open>>) {
  await app.press('烧录硬字幕')
}

test('saves the default subtitle format and subtitle color', async () => {
  const { app } = await start()
  await app.press('设置')
  await app.press('label:字幕格式')
  await app.press('TXT 纯文本')
  await app.press('label:选择原文颜色，当前 #FFFFFF')
  await app.clear('label:原文颜色十六进制值')
  await app.type('label:原文颜色十六进制值', '#123456')
  await app.submit('label:原文颜色十六进制值')
  await app.waitFor('label:选择原文颜色，当前 #123456')
  await app.keyboard.press('escape')
  const workspace = new Workspace()
  expect(workspace.snapshot()).toMatchObject({
    settings: { output_format: 'txt', original_subtitle_color: '#123456' },
  })
  workspace.dispose()
})

test('marks the current appearance in settings', async () => {
  const { app } = await start()
  await app.press('设置')
  await app.waitFor('常规设置')
  expect(app.accessibility('id:theme-system')?.selected).toBe(true)
  expect(app.accessibility('id:theme-light')?.selected).toBe(false)
  expect(app.accessibility('id:theme-dark')?.selected).toBe(false)
  await app.press('id:theme-dark')
  expect(app.accessibility('id:theme-dark')?.selected).toBe(true)
  expect(app.accessibility('id:theme-system')?.selected).toBe(false)
  await app.press('id:theme-light')
  expect(app.accessibility('id:theme-light')?.selected).toBe(true)
  expect(app.accessibility('id:theme-dark')?.selected).toBe(false)
})

test('shows the workbench', async () => {
  const { app } = await start()
  expect(app.texts()).toContain('视频翻译助手')
  expect(app.texts()).toContain('字幕')
  expect(app.shows('添加')).toBe(false)
  expect(app.shows('字幕任务')).toBe(true)
  expect(app.texts()).toContain('翻译字幕')
  expect(app.texts()).toContain('仅提取原文')
  expect(app.texts()).toContain('烧录硬字幕')
  const workspace = new Workspace()
  expect(workspace.snapshot()).toMatchObject({
    processing: 'translate',
    burn: true,
  })
  workspace.dispose()
})

test('switching workflow updates both columns', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await uncheckBurn(app)
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 8000 })
  await app.waitFor('字幕任务')
  await app.press('文稿')
  await app.waitFor('暂无文稿任务')
  expect(app.shows('添加要整理的音视频')).toBe(true)
  await app.press('字幕')
  await app.waitFor('字幕任务')
  expect(app.shows('已完成')).toBe(true)
})

test('new translation tasks capture the selected hard subtitle mode', async () => {
  const { app } = await start()
  const burnMode = 'label:烧录内容'
  await app.press(burnMode)
  await app.press('仅译文')
  await app.press('仅提取原文')
  await app.waitFor('将烧录原文字幕')
  expect(app.shows(burnMode)).toBe(false)
  await app.press('翻译字幕')
  await app.waitFor('仅译文')
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitFor('text:/已完成/', { timeout: 8000 })

  const reopened = new Workspace()
  expect(reopened.snapshot()).toMatchObject({
    tasks: [{ options: { burn_subtitle_mode: 'translated' } }],
  })
  reopened.dispose()
})

test('import srt from the path field with burning enabled', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitFor('text:/已完成/', { timeout: 8000 })
})

test('opens tasks in a sheet only when the window is narrow', async () => {
  const { app } = await start()
  await app.setViewport(820, 800)
  expect(app.shows('字幕任务')).toBe(false)
  await app.press('任务')
  await app.waitFor('字幕任务')
  await app.press('关闭')
  await app.waitUntil(() => !app.shows('字幕任务'))
  await app.setViewport(1200, 800)
  await app.waitFor('字幕任务')
  expect(app.shows('任务')).toBe(false)
})

test('task panel grows with the window and the divider can be dragged', async () => {
  const { app } = await start()
  const divider = 'label:调整任务栏宽度'
  const x = () => app.layout(divider)?.x ?? 0
  await app.waitFor(divider)
  const originalRightWidth = 1200 - x()
  await app.setViewport(1440, 800)
  expect(1440 - x()).toBeGreaterThan(originalRightWidth)
  const beforeDrag = x()
  await app.drag(divider, { x: -100, y: 0 })
  expect(x()).toBeLessThan(beforeDrag - 50)
  const afterDrag = x()
  await app.setViewport(820, 800)
  expect(app.shows(divider)).toBe(false)
  await app.setViewport(1440, 800)
  expect(Math.abs(x() - afterDrag)).toBeLessThan(3)
})

test('confirms single and bulk task deletion', async () => {
  Workspace.configureTest(true)
  const other = new URL('./tests/fixtures/another.vtt', import.meta.url)
    .pathname
  const workspace = new Workspace()
  workspace.setPathDraft('https://example.com/video')
  await workspace.importSubtitles([fixture, other])
  expect(workspace.snapshot()).toMatchObject({
    path_draft: 'https://example.com/video',
    burn: true,
    tasks: [
      {
        status: 'completed',
        options: {
          burn_subtitles: false,
          subtitle_processing_mode: 'translate',
        },
      },
      {
        status: 'completed',
        options: {
          burn_subtitles: false,
          subtitle_processing_mode: 'translate',
        },
      },
    ],
  })
  const tasks = (workspace.snapshot() as Snapshot).tasks
  for (const task of tasks) {
    expect(task.output_artifacts?.translated_subtitle?.endsWith('.srt')).toBe(
      true
    )
  }
  workspace.dispose()
  const app = await open('.', { width: 1200, height: 800, platform: 'macos' })
  await app.waitFor('another.vtt')
  expect(app.enabled('label:打开产物目录 another.vtt')).toBe(true)
  expect(app.shows('label:打开视频 another.vtt')).toBe(true)
  expect(app.enabled('label:打开视频 another.vtt')).toBe(false)
  expect(app.shows('label:查看进度 another.vtt')).toBe(false)
  expect(app.shows('校对工作台')).toBe(false)
  expect(app.count('text:已完成')).toBe(2)
  await app.hover('label:删除任务 another.vtt')
  await app.waitFor('text:删除任务')
  app.onDialog(() => '取消')
  await app.press('label:删除任务 another.vtt')
  expect(app.count('text:已完成')).toBe(2)
  app.onDialog(() => '仅删除任务')
  await app.press('label:删除任务 another.vtt')
  await app.waitUntil(() => app.count('text:已完成') === 1)
  app.onDialog(() => '删除任务和产物')
  await app.press('清理已结束')
  await app.waitFor('暂无字幕任务')
})

test('subtitle import respects extract-only mode', async () => {
  Workspace.configureTest(true)
  const workspace = new Workspace()
  workspace.setProcessing('extract')
  await workspace.importSubtitles([fixture])
  expect(workspace.snapshot()).toMatchObject({
    tasks: [
      {
        status: 'completed',
        options: { burn_subtitles: false, subtitle_processing_mode: 'extract' },
        output_artifacts: { translated_subtitle: null },
      },
    ],
  })
  workspace.dispose()
})

test('copies the complete task error to the clipboard', async () => {
  const { app } = await start()
  await uncheckBurn(app)
  const invalidSubtitle = new URL(
    './tests/fixtures/invalid.srt',
    import.meta.url
  ).pathname
  await app.type('text:本地文件、字幕或视频链接', invalidSubtitle)
  await app.press('开始')
  await app.waitFor('复制错误')
  expect(app.enabled('label:打开产物目录 invalid.srt')).toBe(false)
  await app.press('复制错误')
  await app.waitFor('已复制到剪贴板')
  expect(app.clipboard()).toBe('字幕文件没有有效条目')
})

test('reuse transcript across subtitle and document workflows', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await uncheckBurn(app)
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 8000 })
  await app.waitUntil(() => app.shows('复用到文稿'), { timeout: 8000 })
  expect(app.shows('复用到字幕')).toBe(false)
  await app.press('复用到文稿')
  await app.waitUntil(() => app.shows('已复用识别结果创建文稿任务'), {
    timeout: 8000,
  })
  await app.waitUntil(() => app.shows('复用到字幕'), { timeout: 8000 })
  expect(app.shows('复用到文稿')).toBe(false)
  expect(app.shows('校对工作台')).toBe(false)
  const preview = 'label:查看文稿 sample.srt'
  await app.waitUntil(() => app.enabled(preview), { timeout: 8000 })
  expect(app.enabled('label:打开产物目录 sample.srt')).toBe(true)
  expect(app.shows('label:打开视频 sample.srt')).toBe(false)
  await app.press('sample.srt')
  expect(app.shows('查看进度')).toBe(false)
  await app.press(preview)
  await app.waitFor('文稿预览')
  await app.waitFor('text:/Hello from Native Shell/')
  expect(app.shows('字幕段落')).toBe(false)
  await app.press('返回')
  await app.waitFor('文稿任务')
  await app.press('sample.srt')
  await app.press('查看进度')
  await app.waitFor('复制进度')
  await app.press('复用到字幕')
  await app.waitUntil(() => app.shows('已复用识别结果创建字幕任务'), {
    timeout: 8000,
  })
  await app.waitUntil(() => app.count('text:已完成') === 2, { timeout: 8000 })
}, 20000)

test('shows and copies task logs', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await uncheckBurn(app)
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 8000 })
  await app.press('查看进度')
  await app.waitFor('text:/\\[success\\] 任务完成/', { timeout: 8000 })
  await app.press('复制进度')
  await app.waitFor('已复制到剪贴板')
  expect(app.clipboard()).toMatch(
    /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \[success\] 任务完成/
  )
  expect(app.clipboard()).toContain('任务 ID：')
  expect(app.clipboard()).toContain('输出目录：')
}, 20000)

test('asynchronous import survives page switch and exports', async () => {
  const { app } = await start(false)
  await app.waitFor('视频翻译助手')
  await uncheckBurn(app)
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.press('设置')
  await app.press('返回工作区')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 10000 })
  await app.press('校对工作台')
  await app.waitUntil(() => app.shows('应用时间'), { timeout: 8000 })
  await app.waitFor('text:Hello from Native Shell')
  await app.press('id:preview-translated')
  await app.waitFor('text:译：Hello from Native Shell')
  await app.press('id:preview-bilingual')
  await app.waitUntil(() =>
    app.texts().includes('Hello from Native Shell\n译：Hello from Native Shell')
  )
  await app.press('id:preview-original')
  await app.waitFor('text:Hello from Native Shell')
  await app.press('保存并重新导出')
  await app.waitUntil(() => app.shows('已重新导出字幕'), { timeout: 8000 })
}, 20000)

test('model services keep separate credentials', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await app.press('设置')
  await app.press('模型')
  await app.waitFor('添加模型服务')
  await app.type('text:可选；本地推理可留空', 'test-key-one')
  await app.press('添加模型服务')
  await app.type('text:可选；本地推理可留空', 'test-key-two')
  await app.press('id:manage-service-legacy')
  expect(app.value('label:API Key（仅存本机，文件权限 600）')).toBe(
    'test-key-one'
  )
  await app.press('服务 2')
  expect(app.value('label:API Key（仅存本机，文件权限 600）')).toBe(
    'test-key-two'
  )
  const reopened = new Workspace()
  expect(reopened.snapshot()).toMatchObject({ api_key: 'test-key-two' })
  reopened.selectService('legacy')
  expect(reopened.snapshot()).toMatchObject({ api_key: 'test-key-one' })
  reopened.dispose()
})

test('can delete an extra model service', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await app.press('设置')
  await app.press('模型')
  await app.waitFor('添加模型服务')
  expect(app.enabled('删除当前服务')).toBe(false)
  await app.press('添加模型服务')
  await app.waitFor('服务 2')
  await app.type('text:可选；本地推理可留空', 'delete-this-key')
  app.onDialog(() => '取消')
  await app.press('删除当前服务')
  expect(app.shows('服务 2')).toBe(true)
  expect(app.value('label:API Key（仅存本机，文件权限 600）')).toBe(
    'delete-this-key'
  )
  app.onDialog(() => '删除')
  await app.press('删除当前服务')
  await app.waitFor('服务 2', { state: 'gone' })
  expect(app.enabled('删除当前服务')).toBe(false)
  expect(app.value('label:API Key（仅存本机，文件权限 600）')).toBe('')
  const reopened = new Workspace()
  expect(reopened.snapshot()).toMatchObject({
    settings: {
      selected_llm_service_id: 'legacy',
      llm_services: [{ id: 'legacy' }],
    },
    api_key: '',
  })
  reopened.dispose()
})

test('translation and polishing keep separate providers and custom model IDs', async () => {
  const { app } = await start()
  await app.press('设置')
  await app.press('模型')
  await app.press('添加模型服务')
  await app.type('id:翻译模型', 'custom/translation')
  await app.keyboard.press('escape')
  await app.press('label:翻译模型思考模式')
  await app.press('关闭')
  await app.press('label:翻译模型思考协议')
  await app.press('Ollama')
  expect(app.shows('沿用翻译配置')).toBe(true)
  await app.press('label:润色服务商')
  await app.press('服务 2')
  await app.type('id:润色模型', 'custom/polish')
  await app.keyboard.press('escape')
  await app.press('label:润色模型思考模式')
  await app.press('低')

  expect(app.enabled('删除当前服务')).toBe(false)
  const reopened = new Workspace()
  expect(reopened.snapshot()).toMatchObject({
    settings: {
      translate_route: {
        service_id: 'legacy',
        model: 'custom/translation',
        thinking: { level: 'off', protocol: 'ollama' },
      },
      polish_route: {
        model: 'custom/polish',
        thinking: { level: 'low', protocol: 'auto' },
      },
    },
  })
  reopened.dispose()

  await app.press('label:润色服务商')
  await app.press('沿用翻译配置')
  expect(app.shows('id:润色模型')).toBe(false)
  expect(app.enabled('删除当前服务')).toBe(true)
})

test('first-run onboarding checks environment and shows macOS and Windows guides', async () => {
  Workspace.configureTestFirstRun()
  const app = await open('.', { width: 1200, height: 800, platform: 'macos' })
  await app.waitFor('欢迎使用视频翻译助手')
  await app.waitUntil(() => app.shows('重新检测'), { timeout: 8000 })

  await app.press('Windows')
  await app.waitFor('text:/winget install Gyan\\.FFmpeg/')
  expect(app.shows('text:/scoop install ffmpeg/')).toBe(true)
  expect(app.shows('text:/方式三 · 手动下载压缩包/')).toBe(true)

  await app.press('macOS')
  await app.waitFor('text:/brew install ffmpeg-full/')
  await app.press('label:复制命令 brew install ffmpeg-full')
  await app.waitFor('已复制安装命令')
  expect(app.clipboard()).toBe('brew install ffmpeg-full')

  await app.press('text:/^(开始使用|跳过，先进入工作区)$/')
  await app.waitFor('添加要生成字幕的视频')

  const reopened = new Workspace()
  expect(reopened.snapshot()).toMatchObject({
    onboarding_open: false,
    settings: { onboarding_completed: true },
  })
  reopened.dispose()

  await app.press('设置')
  await app.press('系统')
  await app.press('环境引导')
  await app.waitFor('欢迎使用视频翻译助手')
}, 20000)
