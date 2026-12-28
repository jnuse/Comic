# 端到端测试

用真实前端 + mock 的 Tauri 后端，在无 GUI 环境下验证交互行为。

## 运行

```bash
npm run test:e2e
```

需要 `playwright-core` 与已下载的 chromium（`npx playwright install chromium`）。

## 原理

前端通过 `window.__TAURI_INTERNALS__.invoke` 与 Rust 通信。
`harness.mjs` 在页面加载前注入内存实现的 mock，
因此无需 Tauri 运行时即可驱动真实组件。

## 为什么需要

打包后的 exe 无法打开开发者工具，
仅靠单元测试也无法发现「组件 setup 阶段抛错导致不挂载」这类问题。
本测试能捕获真实的运行时错误（pageerror / Vue warn）。
