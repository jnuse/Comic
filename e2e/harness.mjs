import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';

/**
 * 用真实前端 + mock 的 Tauri 后端跑端到端交互测试。
 *
 * 前端通过 window.__TAURI_INTERNALS__.invoke 与 Rust 通信，
 * 这里注入一个内存实现的 mock，就能在没有 Tauri 运行时的环境下
 * 验证真实组件的交互行为（点击、渲染、状态流转）。
 */

const MOCK_SCRIPT = (state) => `
window.__MOCK_STATE__ = ${JSON.stringify(state)};
window.__CALLS__ = [];
window.__TAURI_INTERNALS__ = {
  transformCallback: (cb) => { const id = Math.random(); window['__cb_' + id] = cb; return id; },
  invoke: async (cmd, args = {}) => {
    const s = window.__MOCK_STATE__;
    s.calls.push({ cmd, args }); window.__CALLS__.push(cmd);
    switch (cmd) {
      case 'cmd_get_settings':
        return s.settings;
      case 'cmd_save_settings':
        s.settings = args.settings; return null;
      case 'cmd_get_bookmarks':
        return s.bookmarks;
      case 'cmd_add_bookmark':
        s.bookmarks.push(args.bookmark); return null;
      case 'cmd_remove_bookmark':
        s.bookmarks = s.bookmarks.filter(b => b.id !== args.bookmarkId); return null;
      case 'cmd_prune_orphan_data':
        if (s.failPrune) throw 'prune failed';
        return [0, 0];
      case 'cmd_get_opened_directories':
        return s.openedDirs;
      case 'cmd_save_opened_directory': return null;
      case 'cmd_remove_opened_directory': return null;
      case 'cmd_scan_directory':
        return s.tree;
      case 'cmd_get_directory_images_with_dimensions':
        if (s.failOpen === args.path) throw 'mock open failure: ' + args.path;
        return s.images;
      case 'cmd_get_zip_images':
        if (s.failOpen === args.path) throw 'mock open failure: ' + args.path;
        return s.zipImages;
      case 'cmd_get_progress':
        return s.progress[args.comicPath] ?? null;
      case 'cmd_save_progress':
        s.progress[args.progress.comicPath] = args.progress; return null;
      case 'cmd_read_image_bytes':
      case 'cmd_read_zip_image_bytes':
        return [];
      default:
        return null;
    }
  },
  metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
  convertFileSrc: (p) => p,
};
`;

export let lastPort = 0;
export async function startVite(port = 5100 + Math.floor(Math.random() * 400)) {
    lastPort = port;
    const proc = spawn('npx', ['vite', '--port', String(port), '--strictPort'], {
        cwd: process.cwd(),
        stdio: 'pipe',
    });
    // 等待端口就绪
    for (let i = 0; i < 60; i++) {
        await sleep(500);
        try {
            const res = await fetch(`http://localhost:${port}/`);
            if (res.ok) return proc;
        } catch {
            /* 继续等待 */
        }
    }
    proc.kill();
    throw new Error('vite 启动超时');
}

export async function launchWithMock(options = {}) {
    const state = {
        settings: {
            theme: 'light',
            zoomMode: 'fit-width',
            customZoom: 100,
            preloadPages: 1,
            readerMode: 'embedded',
            aspectRatio: 'auto',
            customAspectWidth: 3,
            customAspectHeight: 4,
            readingMode: 'original',
            pageTurnMode: 'scroll',
            imagesPerPage: 2,
            gridRatio: 'auto',
            ...(options.settings ?? {}),
        },
        bookmarks: options.bookmarks ?? [],
        openedDirs: options.openedDirs ?? [],
        tree: options.tree ?? null,
        images: options.images ?? [],
        zipImages: options.zipImages ?? [],
        progress: options.progress ?? {},
        failOpen: options.failOpen ?? null,
        failPrune: options.failPrune ?? false,
        calls: [],
    };

    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.addInitScript(MOCK_SCRIPT(state));
    return { browser, page, state };
}

/** 生成一个图片文件夹的模拟节点树 */
export function makeTree(rootPath, opts = {}) {
    const imageCount = opts.imageCount ?? 3;
    return {
        name: rootPath.split('/').pop(),
        path: rootPath,
        isDirectory: true,
        isComic: true,
        isZip: false,
        imageCount,
        children: null,
    };
}

/** 生成模拟图片信息 */
export function makeImages(count = 3, w = 800, h = 1200) {
    return Array.from({ length: count }, (_, i) => ({
        path: `/comics/page${String(i + 1).padStart(3, '0')}.jpg`,
        width: w,
        height: h,
    }));
}
