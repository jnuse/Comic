import { group, test, assert, assertEqual, assertIncludes } from '../runner.mjs';
import { openApp, folderTree, makeImages } from '../harness.mjs';

/** 主题、设置持久化、书签面板、错误面板交互 */
export async function run(ctx) {
    group('4. 设置 / 主题 / 面板');

    async function boot(options = {}) {
        const app = await openApp({
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', 4) },
            images: { '/comics': makeImages(4) },
            ...options,
        });
        await app.page.waitForTimeout(800);
        return app;
    }

    await test('主题切换按钮循环 浅色→深色→跟随系统', async () => {
        const app = await boot({ settings: { theme: 'light' } });
        const seen = [];
        for (let i = 0; i < 3; i++) {
            await app.page.locator('.theme-toggle').click();
            await app.page.waitForTimeout(400);
            seen.push(await app.page.evaluate(() => window.__STATE__.settings.theme));
        }
        assert(seen.includes('dark'), `应经过 dark，实际 ${seen.join(',')}`);
        assert(seen.includes('system'), `应经过 system，实际 ${seen.join(',')}`);
        await app.browser.close();
    });

    await test('深色主题会为根元素添加 dark 类', async () => {
        const app = await boot({ settings: { theme: 'dark' } });
        const cls = await app.page.locator('html').getAttribute('class');
        assertIncludes(cls ?? '', 'dark', 'html 应带 dark 类');
        await app.browser.close();
    });

    await test('设置面板可开可关', async () => {
        const app = await boot();
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(300);
        assertEqual(await app.page.locator('.settings-panel').count(), 1, '应打开设置面板');
        await app.page.locator('.settings-panel .close-btn').click();
        await app.page.waitForTimeout(300);
        assertEqual(await app.page.locator('.settings-panel').count(), 0, '应关闭设置面板');
        await app.browser.close();
    });

    await test('预加载页数滑杆修改后写入设置', async () => {
        const app = await boot();
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(300);
        await app.page
            .locator('.setting-group', { hasText: '预加载页数' })
            .locator('input[type="range"]')
            .evaluate((el) => {
                el.value = '5';
                el.dispatchEvent(new Event('input', { bubbles: true }));
            });
        await app.page.waitForTimeout(600);
        const v = await app.page.evaluate(() => window.__STATE__.settings.preloadPages);
        assertEqual(v, 5, '预加载页数应为 5');
        await app.browser.close();
    });

    await test('预加载提示文案标注「页」单位', async () => {
        const app = await boot({ settings: { preloadPages: 3 } });
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(300);
        const text = await app.page.locator('.settings-panel').innerText();
        assertIncludes(text, '页', '提示应包含「页」');
        assertIncludes(text, '前后各预加载', '提示应说明预加载语义');
        await app.browser.close();
    });

    await test('阅读模式选项切换为嵌入/全屏并持久化', async () => {
        const app = await boot();
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(300);
        const g = app.page.locator('.setting-group', { hasText: '阅读模式' });
        await g.locator('.option-btn').filter({ hasText: '全屏' }).click();
        await app.page.waitForTimeout(500);
        const v = await app.page.evaluate(() => window.__STATE__.settings.readerMode);
        assertEqual(v, 'fullscreen', '阅读模式应为 fullscreen');
        await app.browser.close();
    });

    await test('书签面板展示已存在的书签', async () => {
        const app = await boot({
            bookmarks: [
                {
                    id: 'b1',
                    comicPath: '/comics',
                    comicName: 'comics',
                    imageIndex: 2,
                    createdAt: Date.now(),
                },
            ],
        });
        await app.page.locator('.icon-btn[title="书签"]').click();
        await app.page.waitForTimeout(400);
        const text = await app.page.locator('.bookmarks-panel').innerText();
        assertIncludes(text, 'comics', '应显示漫画名');
        assertIncludes(text, '第 3 页', '应显示页码');
        await app.browser.close();
    });

    await test('空书签时显示占位文案', async () => {
        const app = await boot({ bookmarks: [] });
        await app.page.locator('.icon-btn[title="书签"]').click();
        await app.page.waitForTimeout(400);
        const text = await app.page.locator('.bookmarks-panel').innerText();
        assertIncludes(text, '暂无书签', '应显示空状态');
        await app.browser.close();
    });

    await test('错误面板可折叠与清空', async () => {
        const app = await boot({ failPrune: true });
        await app.page.waitForTimeout(900);
        const panel = app.page.locator('.error-panel');
        assert((await panel.count()) > 0, '应有错误面板');

        await app.page.locator('.error-title').click();
        await app.page.waitForTimeout(200);
        const listVisible = await app.page.locator('.error-list').isVisible();
        assertEqual(listVisible, false, '折叠后错误列表应隐藏');

        await app.page.locator('.error-title').click();
        await app.page.waitForTimeout(200);
        await app.page.locator('.error-btn', { hasText: '清空' }).click();
        await app.page.waitForTimeout(300);
        assertEqual(await app.page.locator('.error-panel').count(), 0, '清空后面板应消失');
        await app.browser.close();
    });

    await test('单条错误可单独关闭', async () => {
        const app = await boot({ failPrune: true });
        await app.page.waitForTimeout(900);
        const before = await app.page.locator('.error-item').count();
        assert(before > 0, '应有错误条目');
        await app.page.locator('.error-dismiss').first().click();
        await app.page.waitForTimeout(300);
        const after = await app.page.locator('.error-item').count();
        assert(after < before, `关闭一条后数量应减少：${before} -> ${after}`);
        await app.browser.close();
    });

    await test('错误面板「复制」按钮存在且可点击', async () => {
        const app = await boot({ failPrune: true });
        await app.page.waitForTimeout(900);
        const btn = app.page.locator('.error-btn', { hasText: '复制' });
        assertEqual(await btn.count(), 1, '应有复制按钮');
        await btn.click();
        await app.page.waitForTimeout(300);
        // 剪贴板在无权限环境可能失败，这里只验证点击不抛页面异常
        assertEqual(app.pageErrors.length, 0, '点击复制不应产生页面异常');
        await app.browser.close();
    });
}
