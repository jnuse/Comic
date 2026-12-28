import { startVite, stopVite, folderTree, openApp } from './harness.mjs';
import { comicPagePng } from './png.mjs';
import fs from 'fs';

/**
 * 截图脚本：把各界面状态渲染出来，便于观察视觉效果。
 * 用法：node e2e/screenshot.mjs [输出目录]
 */

const OUT = process.argv[2] || '/tmp/ui';
fs.mkdirSync(OUT, { recursive: true });

// 生成几张真实内容的漫画页
const pages = [
    comicPagePng(800, 1200, 1, 210),
    comicPagePng(800, 1100, 2, 260),
    comicPagePng(800, 1300, 3, 300),
    comicPagePng(800, 1000, 4, 160),
    comicPagePng(800, 1200, 5, 30),
    comicPagePng(800, 1150, 6, 90),
];

/** 按索引循环取图片字节 */
function bytesFor(i) {
    return Array.from(pages[i % pages.length]);
}

function images(count) {
    return Array.from({ length: count }, (_, i) => ({
        path: `/comics/page${String(i + 1).padStart(3, '0')}.png`,
        width: [800, 800, 800, 800, 800, 800][i % 6],
        height: [1200, 1100, 1300, 1000, 1200, 1150][i % 6],
    }));
}

async function shot(page, name) {
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log(`  📷 ${name}.png`);
}

async function main() {
    await startVite();
    console.log('vite 就绪，开始截图\n');

    // 让 mock 的读图命令按路径返回不同内容
    const app = await openApp({
        settings: {
            theme: 'light',
            zoomMode: 'fit-width',
            readingMode: 'original',
            pageTurnMode: 'scroll',
        },
        openedDirs: [{ path: '/comics', openedAt: 1 }],
        trees: { '/comics': folderTree('/comics', 6) },
        images: { '/comics': images(6) },
    });
    const { page } = app;

    await page.addInitScript(() => {});
    // 覆写读图：按 data 参数返回不同页
    await page.evaluate((pngs) => {
        const orig = window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke = async (cmd, args = {}) => {
            if (cmd === 'cmd_read_image_bytes' || cmd === 'cmd_read_zip_image_bytes') {
                const p = String(args.path ?? args.imagePath ?? '');
                const m = p.match(/(\d+)/);
                const idx = m ? (parseInt(m[1], 10) - 1) % pngs.length : 0;
                return pngs[idx];
            }
            return orig(cmd, args);
        };
    }, pages.map((b) => Array.from(b)));

    await page.waitForTimeout(600);

    // 1. 空状态
    await shot(page, '01-empty');

    // 2. 文件树 + 阅读器
    await page.locator('.node-content.is-comic').first().click();
    await page.waitForTimeout(2000);
    await shot(page, '02-reader');

    // 3. 设置面板
    await page.locator('.icon-btn[title="设置"]').click();
    await page.waitForTimeout(700);
    await shot(page, '03-settings');
    await page.locator('.settings-panel .close-btn').click();
    await page.waitForTimeout(400);

    // 4. 工具栏细节
    await page.locator('.comic-viewer').hover();
    await page.waitForTimeout(600);
    await shot(page, '04-toolbar');

    // 5. 深色主题
    await page.locator('.theme-toggle').click();
    await page.waitForTimeout(600);
    await shot(page, '05-dark');

    await page.locator('.theme-toggle').click();
    await page.waitForTimeout(600);

    // 6. 书签面板
    await page.locator('.toolbar-btn[title="添加/移除书签"]').click();
    await page.waitForTimeout(500);
    await page.locator('.icon-btn[title="书签"]').click();
    await page.waitForTimeout(700);
    await shot(page, '06-bookmarks');
    await page.locator('.bookmarks-panel .close-btn').click();
    await page.waitForTimeout(400);

    // 7. 日漫网格（翻页）
    await page.locator('.icon-btn[title="设置"]').click();
    await page.waitForTimeout(500);
    const modeGroup = page.locator('.setting-group', { hasText: '漫画类型' });
    await modeGroup.locator('.option-btn').filter({ hasText: '日漫' }).click();
    await page.waitForTimeout(500);
    const turnGroup = page.locator('.setting-group', { hasText: '翻页方式' });
    if ((await turnGroup.count()) > 0) {
        await turnGroup.locator('.option-btn').filter({ hasText: '翻页' }).first().click();
        await page.waitForTimeout(800);
    }
    await page.locator('.settings-panel .close-btn').click();
    await page.waitForTimeout(1200);
    await shot(page, '07-manga-grid');

    // 8. 国漫网格
    await page.locator('.icon-btn[title="设置"]').click();
    await page.waitForTimeout(500);
    await page.locator('.setting-group', { hasText: '漫画类型' })
        .locator('.option-btn').filter({ hasText: '国漫' }).click();
    await page.waitForTimeout(500);
    await page.locator('.settings-panel .close-btn').click();
    await page.waitForTimeout(1200);
    await shot(page, '08-manhua-grid');

    // 9. 全屏
    await page.locator('.toolbar-btn[title="全屏模式"]').click();
    await page.waitForTimeout(1400);
    await shot(page, '09-fullscreen');
    await page.locator('.toolbar-btn[title="嵌入模式"]').click();
    await page.waitForTimeout(900);

    // 10. 窄窗口
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(1200);
    await shot(page, '10-narrow');

    await app.browser.close();
    stopVite();
    console.log(`\n输出目录：${OUT}`);
    process.exit(0);
}

main();
