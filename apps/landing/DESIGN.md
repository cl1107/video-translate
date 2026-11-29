---
name: 视频翻译助手 · Landing
description: Native Shell 原生本地字幕与文稿工作台 — 暗室酸绿母带控制台设计系统
colors:
  ink: 'oklch(0.155 0.004 160)'
  console-1: 'oklch(0.188 0.006 158)'
  console-2: 'oklch(0.222 0.007 156)'
  acid: 'oklch(0.935 0.195 119)'
  acid-hover: 'oklch(0.962 0.165 119)'
  paper: 'oklch(0.952 0.01 102)'
  orange: 'oklch(0.695 0.195 37)'
  text: 'oklch(0.968 0.006 105)'
  text-secondary: 'oklch(0.8 0.008 106)'
  text-muted: 'oklch(0.66 0.008 110)'
typography:
  display:
    fontFamily: "'Noto Sans SC Variable', system-ui, -apple-system, sans-serif"
    fontSize: 'clamp(2.15rem, 5.3vw, 4.8rem)'
    fontWeight: 820
    lineHeight: 1.04
    letterSpacing: '-0.036em'
  headline:
    fontFamily: "'Noto Sans SC Variable', system-ui, -apple-system, sans-serif"
    fontSize: 'clamp(1.85rem, 3.5vw, 3rem)'
    fontWeight: 800
    lineHeight: 1.12
    letterSpacing: '-0.032em'
  body:
    fontFamily: "'Noto Sans SC Variable', system-ui, -apple-system, sans-serif"
    fontSize: '16px'
    fontWeight: 400
    lineHeight: 1.76
  mono:
    fontFamily: "'SF Mono', ui-monospace, Menlo, monospace"
    fontSize: '13px'
rounded:
  sm: '6px'
  md: '10px'
  lg: '14px'
  pill: '999px'
spacing:
  container-max: '1220px'
  gutter: 'clamp(1rem, 3.2vw, 2.5rem)'
  header-h: '72px'
---

# Design System: 视频翻译助手 · Landing

## 1. North Star: Obsidian Acid Console（暗室酸绿母带控制台）

沿用品牌高辨识度的原始主题色（Void Ink `#0b0d0c` + Acid Lime `#d9ff65` + Paper `#f0efe7` + Signal Orange `#ff6b3d`），以专业非线性剪辑控制台与实时声纹示波器为视觉骨架，服务于已迁至 **Longbridge Native Shell (NSH 0.6.0) + Rust + 内置 sherpa-onnx + `vt` CLI** 的 v0.9 系列。

## 2. Color System (OKLCH)

- **Void Ink (`oklch(0.155 0.004 160)` / `#0b0d0c`)**: 暗室舞台主底色。
- **Console Layers (`oklch(0.188 0.006 158)` → `oklch(0.26 0.008 156)`)**: 三层控制台硬件明暗阶梯。
- **Acid Lime (`oklch(0.935 0.195 119)` / `#d9ff65`)**: 聚光灯主色、实心主 CTA、音频激活声纹与底部满幅高潮转化带；填充态配墨黑字。
- **Paper (`oklch(0.952 0.01 102)` / `#f0efe7`)**: 顶栏反衬下载按钮与高可读正文层次。
- **Signal Orange (`oklch(0.695 0.195 37)` / `#ff6b3d`)**: 播放扫描头、REC 实时指示灯、校对行长警告与签名提示框。

## 3. Signature Motion & Interaction

- **实时 Canvas 声纹示波器**：随当前字幕段动态渲染双层酸绿频谱与信号橙游标，带显式播放/暂停控件并尊重 `prefers-reduced-motion`。
- **指针追踪酸绿聚光灯**：基于 `@property` + CSS `mask-image` 的非阻断光效，随指针点亮架构矩阵与控制台切边。
- **滚动驱动进度条与景深**：顶栏 2px 酸绿 `scroll(root block)` 进度条 + 章节 `view(block)` 渐入景深。
- **互动式渲染管线**：支持在「字幕工作流 / 文稿工作流」间切换，并点击节点实时检视执行引擎、输出产物与断点检查点。
