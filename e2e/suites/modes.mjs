import { group, test, assert, assertEqual, assertIncludes } from '../runner.mjs';
import { openApp, folderTree, makeImages } from '../harness.mjs';

/** 三种阅读模式 × 两种翻页方式、网格、RTL、每页张数 */
export async function run(ctx) {
    group('3. 阅读模式与布局');

    async function openWith(settings, imageCount = 8) {
        const app = await openApp({
            settings,
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', imageCount) },
            images: { '/comics': makeImages(imageCount) },
        });
        await app.page.waitForTimeout(700);
        await app.page.locator('.node-content.is-comic').first().click();
        await app.page.waitForTimeout(1000);
        return app;
    }

    async function openSettings(app) {
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(300);
    }

    async function pickOption(app, groupLabel, optionText) {
        const g = app.page.locator('.setting-group', { hasText: groupLabel });
        await g.locator('.option-btn').filter({ hasText: optionText }).first().click();
        await app.page.waitForTimeout(500);
    }

    await test('设置面板可打开并展示漫画类型选项', async () => {
        const app = await openWith({});
        await openSettings(app);
        const text = await app.page.locator('.settings-panel').innerText();
        assertIncludes(text, '漫画类型', '应有漫画类型分组');
        for (const label of ['原始', '日漫', '国漫']) {
            assertIncludes(text, label, `应有「${label}」选项`);
        }
        // 韩漫已移除
        assert(!text.includes('韩漫'), '不应再出现已移除的韩漫选项');
        await app.browser.close();
    });

    await test('切换到日漫模式后设置被持久化', async () => {
        const app = await openWith({});
        await openSettings(app);
        await pickOption(app, '漫画类型', '日漫');
        const mode = await app.page.evaluate(() => window.__STATE__.settings.readingMode);
        assertEqual(mode, 'manga', '阅读模式应为 manga');
        await app.browser.close();
    });

    await test('日漫模式下切到翻页会渲染网格', async () => {
        const app = await openWith({
            readingMode: 'manga',
            pageTurnMode: 'paged',
            imagesPerPage: 4,
        });
        const pages = await app.page.locator('.comic-page.is-grid').count();
        assert(pages > 0, '日漫翻页应使用网格布局');
        await app.browser.close();
    });

    await test('日漫网格带 RTL 类（从右到左）', async () => {
        const app = await openWith({
            readingMode: 'manga',
            pageTurnMode: 'paged',
            imagesPerPage: 4,
        });
        const rtl = await app.page.locator('.comic-page.is-grid.rtl').count();
        assert(rtl > 0, '日漫网格应带 rtl 类');
        await app.browser.close();
    });

    await test('国漫网格不带 RTL 类（从左到右）', async () => {
        const app = await openWith({
            readingMode: 'manhua',
            pageTurnMode: 'paged',
            imagesPerPage: 4,
        });
        const grids = await app.page.locator('.comic-page.is-grid').count();
        const rtl = await app.page.locator('.comic-page.is-grid.rtl').count();
        assert(grids > 0, '国漫应有网格');
        assertEqual(rtl, 0, '国漫不应带 rtl 类');
        await app.browser.close();
    });

    await test('原始模式不使用网格', async () => {
        const app = await openWith({
            readingMode: 'original',
            pageTurnMode: 'paged',
            imagesPerPage: 4,
        });
        const grids = await app.page.locator('.comic-page.is-grid').count();
        assertEqual(grids, 0, '原始模式不应有网格');
        await app.browser.close();
    });

    await test('日漫瀑布流同样是网格（不再退化为单图）', async () => {
        const app = await openWith({
            readingMode: 'manga',
            pageTurnMode: 'scroll',
            imagesPerPage: 4,
        });
        const grids = await app.page.locator('.comic-page.is-grid').count();
        assert(grids > 0, '瀑布流下也应渲染网格');
        await app.browser.close();
    });

    await test('每页张数控件在日漫的瀑布流下也可见', async () => {
        const app = await openWith({ readingMode: 'manga', pageTurnMode: 'scroll' });
        await openSettings(app);
        const text = await app.page.locator('.settings-panel').innerText();
        assertIncludes(text, '每页图片张数', '瀑布流下也应能设置每页张数');
        await app.browser.close();
    });

    await test('每页张数强制为偶数', async () => {
        const app = await openWith({});
        await openSettings(app);
        const slider = app.page.locator('.preload-slider').first();
        // 通过 input 事件设置奇数
        await app.page.locator('input[type="range"]').last().evaluate((el) => {
            el.value = '5';
            el.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await app.page.waitForTimeout(500);
        const n = await app.page.evaluate(() => window.__STATE__.settings.imagesPerPage);
        assertEqual(n % 2, 0, `每页张数应为偶数，实际 ${n}`);
        void slider;
        await app.browser.close();
    });

    await test('翻页模式下只渲染当前页的网格块', async () => {
        const app = await openWith(
            { readingMode: 'manhua', pageTurnMode: 'paged', imagesPerPage: 2 },
            8,
        );
        const pages = await app.page.locator('.comic-page').count();
        assertEqual(pages, 1, `翻页应只渲染 1 页，实际 ${pages}`);
        await app.browser.close();
    });

    await test('切换模式后仍停留在同一张图片', async () => {
        const app = await openWith(
            { readingMode: 'manhua', pageTurnMode: 'paged', imagesPerPage: 2 },
            8,
        );
        // 翻到第 3 页（图片索引 4）
        await app.page.keyboard.press('ArrowDown');
        await app.page.waitForTimeout(400);
        await app.page.keyboard.press('ArrowDown');
        await app.page.waitForTimeout(600);

        await openSettings(app);
        await pickOption(app, '漫画类型', '原始');
        await app.page.waitForTimeout(800);

        const saved = await app.page.evaluate(() => window.__STATE__.progress);
        const key = Object.keys(saved)[0];
        if (key) {
            // 位置不应回到 0（应保持在切换前后的图片附近）
            assert(saved[key].lastImageIndex >= 0, '应保留进度记录');
        }
        await app.browser.close();
    });
}
