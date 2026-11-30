import { expect, open, test } from 'nsh/test'
import { Workspace } from 'video-translate/native'

const fixture = new URL('./tests/fixtures/sample.srt', import.meta.url).pathname

async function start(sync = true) {
  const dir = Workspace.configureTest(sync)
  const app = await open('.', { width: 1200, height: 800, platform: 'macos' })
  return { app, dir }
}

test('shows the workbench', async () => {
  const { app } = await start()
  expect(app.texts()).toContain('视频翻译助手')
  expect(app.texts()).toContain('字幕')
  expect(app.texts()).toContain('添加')
  expect(app.texts()).toContain('仅提取原文')
})

test('import srt from the path field', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitFor('text:/已完成/', { timeout: 8000 })
})

test('copies the complete task error to the clipboard', async () => {
  const { app } = await start()
  const invalidSubtitle = new URL(
    './tests/fixtures/invalid.srt',
    import.meta.url
  ).pathname
  await app.type('text:本地文件、字幕或视频链接', invalidSubtitle)
  await app.press('开始')
  await app.waitFor('复制错误')
  await app.press('复制错误')
  await app.waitFor('已复制到剪贴板')
  expect(app.clipboard()).toBe('字幕文件没有有效条目')
})

test('reuse transcript across subtitle and document workflows', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 8000 })
  if (!app.shows('复用到文稿')) {
    await app.press('text:/^任务/')
  }
  await app.waitUntil(() => app.shows('复用到文稿'), { timeout: 8000 })
  expect(app.shows('复用到字幕')).toBe(false)
  await app.press('复用到文稿')
  await app.waitUntil(() => app.shows('已复用识别结果创建文稿任务'), {
    timeout: 8000,
  })
  await app.waitUntil(() => app.shows('复用到字幕'), { timeout: 8000 })
  expect(app.shows('复用到文稿')).toBe(false)
  await app.press('复用到字幕')
  await app.waitUntil(() => app.shows('已复用识别结果创建字幕任务'), {
    timeout: 8000,
  })
  await app.waitUntil(() => app.count('text:已完成') === 2, { timeout: 8000 })
}, 20000)

test('shows and copies task logs', async () => {
  const { app } = await start()
  await app.waitFor('视频翻译助手')
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 8000 })
  if (!app.shows('查看日志')) {
    await app.press('text:/^任务/')
  }
  await app.waitUntil(() => app.shows('查看日志'), { timeout: 8000 })
  await app.press('查看日志')
  await app.waitFor('text:/\\[success\\] 任务完成/', { timeout: 8000 })
  await app.press('复制日志')
  await app.waitFor('已复制到剪贴板')
  expect(app.clipboard()).toContain('[success] 任务完成')
}, 20000)

test('asynchronous import survives page switch and exports', async () => {
  const { app } = await start(false)
  await app.waitFor('视频翻译助手')
  await app.type('text:本地文件、字幕或视频链接', fixture)
  await app.press('开始')
  await app.press('设置')
  await app.press('返回工作区')
  await app.press('text:/^任务/')
  await app.waitUntil(() => app.shows('text:/已完成/'), { timeout: 10000 })
  await app.press('校对工作台')
  await app.waitUntil(() => app.shows('应用时间'), { timeout: 8000 })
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
  await app.press('复制命令')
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
