import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';

/**
 * 端到端测试脚手架。
 *
 * 前端与 Rust 的唯一通道是 window.__TAURI_INTERNALS__.invoke，
 * 在页面加载前注入一份内存实现的 mock，就能在没有 GUI / Tauri 运行时的
 * 环境里驱动真实组件，验证完整交互。
 */

export let lastPort = 0;
let viteProc = null;

/** 启动 vite，返回端口 */
export async function startVite(port = 5300 + Math.floor(Math.random() * 400)) {
    lastPort = port;
    viteProc = spawn('npx', ['vite', '--port', String(port), '--strictPort'], {
        cwd: process.cwd(),
        stdio: 'ignore',
    });

    for (let i = 0; i < 80; i++) {
        await sleep(400);
        try {
            const res = await fetch(`http://localhost:${port}/`);
            if (res.ok) return port;
        } catch {
            /* 还在启动 */
        }
    }
    viteProc.kill();
    throw new Error('vite 启动超时');
}

export function stopVite() {
    viteProc?.kill();
    viteProc = null;
}

/** 默认设置 */
export const defaultSettings = {
    theme: 'light',
    uiStyle: 'quiet',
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
};

/** 1x1 透明 PNG，让图片能真正解码成功 */
const TINY_PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
export const TINY_PNG_BYTES = Array.from(Buffer.from(TINY_PNG, 'base64'));

/**
 * 构造页面。
 * @param {object} options 初始 mock 状态
 */
export async function openApp(options = {}) {
    const state = {
        settings: { ...defaultSettings, ...(options.settings ?? {}) },
        bookmarks: options.bookmarks ?? [],
        openedDirs: options.openedDirs ?? [],
        trees: options.trees ?? {},
        images: options.images ?? {},
        zipImages: options.zipImages ?? {},
        progress: options.progress ?? {},
        failOpen: options.failOpen ?? null,
        failPrune: options.failPrune ?? false,
        failScan: options.failScan ?? null,
        imageBytes: options.imageBytes ?? TINY_PNG_BYTES,
    };

    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

    const logs = [];
    const pageErrors = [];
    page.on('console', (m) => logs.push({ type: m.type(), text: m.text() }));
    page.on('pageerror', (e) => pageErrors.push(String(e.message)));

    await page.addInitScript(
        ({ state, port }) => {
            window.__CALLS__ = [];
            window.__STATE__ = state;

            const reply = (cmd, args) => {
                const s = window.__STATE__;
                switch (cmd) {
                    case 'cmd_get_settings':
                        return s.settings;
                    case 'cmd_save_settings':
                        s.settings = args.settings;
                        return null;
                    case 'cmd_get_bookmarks':
                        return s.bookmarks;
                    case 'cmd_add_bookmark':
                        s.bookmarks = [...s.bookmarks, args.bookmark];
                        return null;
                    case 'cmd_remove_bookmark':
                        s.bookmarks = s.bookmarks.filter((b) => b.id !== args.bookmarkId);
                        return null;
                    case 'cmd_prune_orphan_data':
                        if (s.failPrune) throw 'prune failed (mock)';
                        return [0, 0];
                    case 'cmd_get_opened_directories':
                        return s.openedDirs;
                    case 'cmd_save_opened_directory':
                        return null;
                    case 'cmd_remove_opened_directory':
                        return null;
                    case 'cmd_scan_directory': {
                        if (s.failScan === args.path) throw 'scan failed (mock)';
                        const t = s.trees[args.path];
                        if (!t) throw 'path not found: ' + args.path;
                        return t;
                    }
                    case 'cmd_get_directory_images_with_dimensions':
                        if (s.failOpen === args.path) throw 'open failed (mock): ' + args.path;
                        return s.images[args.path] ?? [];
                    case 'cmd_get_zip_images':
                        if (s.failOpen === args.path) throw 'open failed (mock): ' + args.path;
                        return s.zipImages[args.path] ?? [];
                    case 'cmd_get_progress':
                        return s.progress[args.comicPath] ?? null;
                    case 'cmd_save_progress':
                        s.progress[args.progress.comicPath] = args.progress;
                        return null;
                    case 'cmd_load_app_data':
                        return { settings: s.settings, progress: s.progress, bookmarks: s.bookmarks, openedDirectories: s.openedDirs };
                    case 'cmd_read_image_bytes':
                    case 'cmd_read_zip_image_bytes':
                        return s.imageBytes;
                    default:
                        return null;
                }
            };

            window.__TAURI_INTERNALS__ = {
                transformCallback: () => Math.random(),
                invoke: async (cmd, args = {}) => {
                    window.__CALLS__.push(cmd);
                    return reply(cmd, args);
                },
                metadata: {
                    currentWindow: { label: 'main' },
                    currentWebview: { windowLabel: 'main', label: 'main' },
                },
                convertFileSrc: (p) => p,
            };
            void port;
        },
        { state, port: lastPort },
    );

    await page.goto(`http://localhost:${lastPort}/`);
    await page.waitForTimeout(1200);

    return { browser, page, state, logs, pageErrors };
}

/** 生成本地图片文件夹的模拟树 */
export function folderTree(path, imageCount = 3) {
    return {
        name: path.split('/').filter(Boolean).pop() ?? path,
        path,
        isDirectory: true,
        isComic: imageCount > 0,
        isZip: false,
        imageCount,
        children: null,
    };
}

/** 生成 ZIP 漫画的模拟树 */
export function zipTree(dirPath, fileName = 'vol01.cbz') {
    return {
        name: dirPath.split('/').filter(Boolean).pop() ?? dirPath,
        path: dirPath,
        isDirectory: true,
        isComic: false,
        isZip: false,
        imageCount: 0,
        children: [
            {
                name: fileName,
                path: `${dirPath}/${fileName}`,
                isDirectory: false,
                isComic: true,
                isZip: true,
                imageCount: 0,
                children: null,
            },
        ],
    };
}

/** 生成图片信息列表 */
export function makeImages(count = 3, w = 800, h = 1200, prefix = 'page') {
    return Array.from({ length: count }, (_, i) => ({
        path: `/comics/${prefix}${String(i + 1).padStart(3, '0')}.jpg`,
        width: w,
        height: h,
    }));
}

/** 生成 ZIP 内图片列表 */
export function makeZipImages(count = 3, w = 800, h = 1200) {
    return Array.from({ length: count }, (_, i) => ({
        index: i,
        name: `p${String(i + 1).padStart(3, '0')}.jpg`,
        path: `p${String(i + 1).padStart(3, '0')}.jpg`,
        size: 1024,
        width: w,
        height: h,
    }));
}
