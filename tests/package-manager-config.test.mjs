import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'vitest'

const rootPackage = JSON.parse(await readFile('package.json', 'utf8'))
const releaseWorkflow = await readFile('.github/workflows/release.yml', 'utf8')
const pagesWorkflow = await readFile('.github/workflows/pages.yml', 'utf8')
const windowsWorkflow = await readFile(
  '.github/workflows/build-nsh-windows.yml',
  'utf8'
)

test('根工作区固定可用的 pnpm 11.17.0 供 Turbo 和本地 pnpm 解析', () => {
  assert.equal(rootPackage.packageManager, 'pnpm@11.17.0')
})

test('发布工作流显式固定与根配置一致的 pnpm 版本', () => {
  assert.match(
    releaseWorkflow,
    /- name: Set up pnpm\n\s+if: vars\.NSH_MACOS_SELF_HOSTED != 'true'\n\s+run: npm install --global pnpm@11\.17\.0/
  )
  assert.doesNotMatch(releaseWorkflow, /pnpm\/action-setup/)
  assert.match(releaseWorkflow, /^\s+package-manager-cache: false$/m)
})

test('本机 macOS runner 把 Node 22 和 pnpm 11.17.0 缓存在 TOOL_CACHE', () => {
  assert.match(releaseWorkflow, /Use persistent Node and pnpm/)
  assert.match(releaseWorkflow, /NODE_VERSION=22\.22\.0/)
  assert.match(releaseWorkflow, /PNPM_VERSION=11\.17\.0/)
  assert.match(releaseWorkflow, /RUNNER_TOOL_CACHE\}\/node/)
  assert.match(releaseWorkflow, /RUNNER_TOOL_CACHE\}\/pnpm/)
  assert.match(releaseWorkflow, /npm_config_store_dir/)
})

test('本机 Windows runner 把 Node 22 和 pnpm 11.17.0 缓存在 TOOL_CACHE', () => {
  assert.match(windowsWorkflow, /Use persistent Node and pnpm/)
  assert.match(windowsWorkflow, /nodeVersion = '22\.22\.0'/)
  assert.match(windowsWorkflow, /pnpmVersion = '11\.17\.0'/)
  assert.match(windowsWorkflow, /Join-Path \$env:RUNNER_TOOL_CACHE "node/)
  assert.match(windowsWorkflow, /Join-Path \$env:RUNNER_TOOL_CACHE "pnpm/)
  assert.match(windowsWorkflow, /npm_config_store_dir/)
})

test('Pages 工作流在安装 pnpm 后缓存 store，且不启用 setup-node 自动缓存', () => {
  assert.match(pagesWorkflow, /^\s+package-manager-cache: false$/m)
  assert.match(
    pagesWorkflow,
    /- name: Set up pnpm\n\s+run: npm install --global pnpm@11\.17\.0/
  )
  assert.match(pagesWorkflow, /uses: actions\/cache@v6/)
  assert.match(pagesWorkflow, /pnpm store path --silent/)
  assert.match(pagesWorkflow, /hashFiles\('pnpm-lock\.yaml'\)/)
  // 顺序：先装 pnpm，再取 store 路径，再 cache，再 install
  const pnpmPos = pagesWorkflow.indexOf('name: Set up pnpm')
  const storePos = pagesWorkflow.indexOf('name: Get pnpm store directory')
  const cachePos = pagesWorkflow.indexOf('name: Cache pnpm store')
  const installPos = pagesWorkflow.indexOf('name: Install dependencies')
  assert.ok(pnpmPos > 0 && storePos > pnpmPos)
  assert.ok(cachePos > storePos && installPos > cachePos)
})
