import { group, test, assert, assertEqual, assertGreaterThan } from '../runner.mjs';
import { openApp, folderTree } from '../harness.mjs';
import { audit, lowContrast } from '../audit.mjs';
import { comicPagePng } from '../png.mjs';

/**
 * UI 审计：把"看不清 / 溢出"这类主观感受量化成可回归的断言。
 *
 * 对比度按 WCAG 2.0 相对亮度计算：
 *   正文小字 ≥ 4.5，图形与大字 ≥ 3.0
 */

const PNG = Array.from(comicPagePng(800, 1200, 1));

function images(count) {
    return Array.from({ length: count }, (_, i) => ({
        path: `/comics/p${i}.png`,
        width: 800,
        height: 1200,
    }));
}

async function boot(settings, viewport = { width: 1280, height: 900 }) {
    const app = await openApp({
        settings: { readingMode: 'original', pageTurnMode: 'scroll', zoomMode: 'fit-width', ...settings },
        openedDirs: [{ path: '/comics', openedAt: 1 }],
        trees: { '/comics': folderTree('/comics', 6) },
        images: { '/comics': images(6) },
        imageBytes: PNG,
    });
    await app.page.setViewportSize(viewport);
    await app.page.waitForTimeout(600);
    await app.page.locator('.node-content.is-comic').first().click();
    await app.page.waitForTimeout(1800);
    return app;
}

/** 打开设置面板 */
async function openSettings(app) {
    await app.page.locator('.icon-btn[title="设置"]').click();
    await app.page.waitForTimeout(600);
}

export async function run(ctx) {
    group('6. UI 审计');

    await test('浅色主题：无低对比度文本/图标', async () => {
        const app = await boot({ theme: 'light' });
        const low = lowContrast(await audit(app.page), 3.0);
        assertEqual(
            low.length,
            0,
            `低对比度元素：${low.map((l) => `${l.sel}「${l.text || l.title}」${l.ratio}`).join('、')}`,
        );
        await app.browser.close();
    });

    await test('深色主题：无低对比度文本/图标', async () => {
        const app = await boot({ theme: 'dark' });
        const low = lowContrast(await audit(app.page), 3.0);
        assertEqual(
            low.length,
            0,
            `低对比度元素：${low.map((l) => `${l.sel}「${l.text || l.title}」${l.ratio}`).join('、')}`,
        );
        await app.browser.close();
    });

    await test('深色主题：设置面板文字清晰', async () => {
        const app = await boot({ theme: 'dark' });
        await openSettings(app);
        const low = lowContrast(await audit(app.page), 4.5);
        assertEqual(
            low.length,
            0,
            `低对比度元素：${low.map((l) => `${l.sel}「${l.text || l.title}」${l.ratio}`).join('、')}`,
        );
        await app.browser.close();
    });

    await test('工具栏按钮继承主题文字色（不回落为黑色）', async () => {
        const app = await boot({ theme: 'dark' });
        const colors = await app.page.evaluate(() =>
            [...document.querySelectorAll('.floating-toolbar .toolbar-btn')].map(
                (el) => getComputedStyle(el).color,
            ),
        );
        assert(colors.length > 0, '应有工具栏按钮');
        for (const c of colors) {
            assert(c !== 'rgb(0, 0, 0)', `按钮颜色不应是纯黑，实际 ${c}`);
        }
        await app.browser.close();
    });

    await test('窄窗口下工具栏不溢出屏幕', async () => {
        for (const width of [900, 760, 700]) {
            const app = await boot({ theme: 'light' }, { width, height: 800 });
            const a = await audit(app.page);
            assertEqual(
                a.clipped.length,
                0,
                `${width}px 下溢出：${a.clipped.map((c) => `${c.sel} right=${c.right}>${c.viewportW}`).join('、')}`,
            );
            await app.browser.close();
        }
    });

    await test('极窄窗口下工具栏仍然完整可见', async () => {
        const app = await boot({ theme: 'light' }, { width: 640, height: 800 });
        const box = await app.page.locator('.floating-toolbar').boundingBox();
        assert(box, '应有工具栏');
        assertGreaterThan(box.x, -1, `工具栏左边界应为非负，实际 ${box.x}`);
        assert(
            box.x + box.width <= 641,
            `工具栏右边界应不超出视口，实际 ${(box.x + box.width).toFixed(0)}`,
        );
        await app.browser.close();
    });

    await test('图片按真实比例显示，未被拉伸变形', async () => {
        const app = await boot({ theme: 'light' });
        const ratio = await app.page.evaluate(() => {
            const img = document.querySelector('.image-wrapper img.comic-image');
            if (!img) return null;
            const r = img.getBoundingClientRect();
            return {
                boxRatio: r.width / r.height,
                naturalRatio: img.naturalWidth / img.naturalHeight,
            };
        });
        assert(ratio, '应渲染出图片');
        const diff = Math.abs(ratio.boxRatio - ratio.naturalRatio);
        assert(diff < 0.02, `图片比例应与原图一致，偏差 ${diff.toFixed(3)}`);
        await app.browser.close();
    });

    await test('深色主题阅读区背景为深色而非白色闪烁', async () => {
        const app = await boot({ theme: 'dark' });
        const bg = await app.page.evaluate(() => {
            const v = document.querySelector('.comic-viewer');
            return v ? getComputedStyle(v).backgroundColor : null;
        });
        assert(bg, '阅读区应有背景色');
        const m = bg.match(/\d+/g).map(Number);
        const brightness = (m[0] + m[1] + m[2]) / 3;
        assert(brightness < 60, `深色主题下阅读区应为深色，实际 rgb=${m.join(',')}`);
        await app.browser.close();
    });

    await test('两个面板结构一致（共用 SidePanel 外壳）', async () => {
        const app = await boot({ theme: 'light' });

        // 设置面板
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(500);
        const settingsShell = await app.page.evaluate(() => {
            const el = document.querySelector('.settings-panel');
            if (!el) return null;
            const cs = getComputedStyle(el);
            return {
                hasSidePanel: el.classList.contains('side-panel'),
                hasHeader: !!el.querySelector(':scope > .panel-header'),
                hasBody: !!el.querySelector(':scope > .panel-body'),
                hasClose: !!el.querySelector(':scope > .panel-header .close-btn'),
                position: cs.position,
                right: cs.right,
                width: cs.width,
            };
        });
        assert(settingsShell, '应有设置面板');
        assert(settingsShell.hasSidePanel, '设置面板应使用 SidePanel 外壳');
        assert(settingsShell.hasHeader, '应有统一标题栏');
        assert(settingsShell.hasBody, '应有统一内容区');
        assert(settingsShell.hasClose, '应有统一关闭按钮');
        await app.page.locator('.settings-panel .close-btn').click();
        await app.page.waitForTimeout(400);

        // 书签面板：外壳应与设置面板完全一致
        await app.page.locator('.icon-btn[title="书签"]').click();
        await app.page.waitForTimeout(500);
        const bookmarksShell = await app.page.evaluate(() => {
            const el = document.querySelector('.bookmarks-panel');
            if (!el) return null;
            const cs = getComputedStyle(el);
            return {
                hasSidePanel: el.classList.contains('side-panel'),
                hasHeader: !!el.querySelector(':scope > .panel-header'),
                hasBody: !!el.querySelector(':scope > .panel-body'),
                hasClose: !!el.querySelector(':scope > .panel-header .close-btn'),
                position: cs.position,
                right: cs.right,
                width: cs.width,
            };
        });
        assert(bookmarksShell, '应有书签面板');
        assert(bookmarksShell.hasSidePanel, '书签面板应使用 SidePanel 外壳');

        assertEqual(bookmarksShell.width, settingsShell.width, '两个面板宽度应一致');
        assertEqual(bookmarksShell.position, settingsShell.position, '两个面板定位方式应一致');
        assertEqual(bookmarksShell.right, settingsShell.right, '两个面板应贴右边');
        await app.browser.close();
    });

    await test('面板标题栏与关闭按钮在深色下清晰可见', async () => {
        const app = await boot({ theme: 'dark' });
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(600);
        const low = lowContrast(await audit(app.page), 4.5);
        assertEqual(
            low.length,
            0,
            `低对比度元素：${low.map((l) => `${l.sel}「${l.text || l.title}」${l.ratio}`).join('、')}`,
        );

        // 关闭按钮应可点击并真正关闭
        await app.page.locator('.settings-panel .close-btn').click();
        await app.page.waitForTimeout(400);
        assertEqual(await app.page.locator('.settings-panel').count(), 0, '关闭按钮应生效');
        await app.browser.close();
    });

    await test('面板为浮层叠加，不挤压阅读区（回归布局修复）', async () => {
        const app = await boot({ theme: 'light' });
        const before = await app.page.evaluate(
            () => document.querySelector('.comic-viewer').clientWidth,
        );
        await openSettings(app);
        const after = await app.page.evaluate(
            () => document.querySelector('.comic-viewer').clientWidth,
        );
        assertEqual(after, before, `打开设置面板后阅读区宽度不应变化：${before} → ${after}`);
        await app.browser.close();
    });
}
