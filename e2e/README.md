# 端到端测试

用真实前端 + mock 的 Tauri 后端，在无 GUI 环境下验证交互与视觉。

## 运行

```bash
npm run test:e2e           # 全部套件
npm run test:e2e reader    # 只跑一个套件
npm run test:e2e:shot      # 生成界面截图（输出到 /tmp/ui）
```

依赖：`playwright-core` 与已下载的 chromium（`npx playwright install chromium`）。
截图需要中日韩字体与 emoji 字体，否则 emoji 会显示为方框：

```bash
apt-get install -y fonts-noto-cjk fonts-noto-color-emoji
```

## 原理

前端通过 `window.__TAURI_INTERNALS__.invoke` 与 Rust 通信。
`harness.mjs` 在页面加载前注入内存实现的 mock，
因此无需 Tauri 运行时即可驱动真实组件。

## 文件

| 文件 | 作用 |
|---|---|
| `harness.mjs` | 启动 vite + 注入 mock，提供 `openApp` |
| `runner.mjs` | 极简断言与分组统计 |
| `audit.mjs` | UI 审计：WCAG 对比度、元素溢出检测 |
| `png.mjs` | 生成带内容的测试图片（非 1x1 像素） |
| `screenshot.mjs` | 各界面状态截图，便于人工核对 |
| `suites/startup.mjs` | 启动流程与文件树 |
| `suites/reader.mjs` | 阅读器核心交互 |
| `suites/modes.mjs` | 阅读模式与布局 |
| `suites/settings.mjs` | 设置、主题、各类面板 |
| `suites/layout.mjs` | 布局稳定性（面板/全屏不改变阅读位置） |
| `suites/ui.mjs` | 视觉质量（对比度、溢出、比例、遮挡） |

## 为什么需要

打包后的 exe 无法打开开发者工具，仅靠单元测试也无法发现
「组件 setup 抛错不挂载」「深色模式下按钮看不见」「工具栏溢出屏幕」
这类真实运行时与视觉问题。本测试能在无 GUI 环境捕获它们。
