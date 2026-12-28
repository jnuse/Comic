import { group, test, assert, assertEqual, assertIncludes, waitFor } from '../runner.mjs';
import { openApp, folderTree, zipTree, makeImages, makeZipImages } from '../harness.mjs';

/** 打开漫画、阅读器渲染、翻页、缩放、书签、进度 */
export async function run(ctx) {
    group('2. 阅读器核心');

    /** 打开一本 6 张图的漫画 */
    async function openComic(options = {}) {
        ctx.app = await openApp({
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', 6) },
            images: { '/comics': makeImages(6) },
            ...options,
        });
        const { page } = ctx.app;
        await page.waitForTimeout(700);
        await page.locator('.node-content.is-comic').first().click();
        await page.waitForTimeout(1200);
        return ctx.app;
    }

    await test('点击漫画后阅读器挂载成功', async () => {
        const { browser, page, pageErrors } = await openComic();
        const count = await page.locator('.comic-viewer').count();
        assertEqual(count, 1, '阅读器应挂载');
        assertEqual(pageErrors.length, 0, '不应有页面级异常');
        await browser.close();
    });

    await test('打开漫画会请求图片列表并读取图片字节', async () => {
        const { browser, page } = await openComic();
        const calls = await page.evaluate(() => window.__CALLS__);
        assert(
            calls.includes('cmd_get_directory_images_with_dimensions'),
            '应请求图片列表',
        );
        assert(calls.includes('cmd_read_image_bytes'), '应读取图片数据');
        await browser.close();
    });

    await test('文件树高亮当前打开的漫画', async () => {
        const { browser, page } = await openComic();
        const active = await page.locator('.node-content.is-active').count();
        assertEqual(active, 1, '应有且仅有一个高亮节点');
        await browser.close();
    });

    await test('工具栏显示页码与总页数', async () => {
        const { browser, page } = await openComic();
        const toolbar = await page.locator('.floating-toolbar').innerText();
        assertIncludes(toolbar, '/', '页码应包含分隔符');
        assertIncludes(toolbar, '6', `总页数应为 6，实际：「${toolbar}」`);
        await browser.close();
    });

    await test('点击下一页按钮页码递增', async () => {
        const { browser, page } = await openComic();
        const readPage = async () => {
            const t = await page.locator('.progress-info, .page-editor').first().innerText();
            return parseInt(t.split('/')[0].trim(), 10);
        };
        const before = await readPage();
        await page.locator('.toolbar-btn').nth(1).click(); // ⬇️ 下一页
        await page.waitForTimeout(600);
        const after = await readPage();
        assert(after > before, `页码应递增：${before} -> ${after}`);
        await browser.close();
    });

    await test('键盘 ArrowDown 触发下一页', async () => {
        const { browser, page } = await openComic();
        const readPage = async () => {
            const t = await page.locator('.progress-info, .page-editor').first().innerText();
            return parseInt(t.split('/')[0].trim(), 10);
        };
        const before = await readPage();
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(700);
        const after = await readPage();
        assert(after > before, `ArrowDown 应翻页：${before} -> ${after}`);
        await browser.close();
    });

    await test('Home / End 跳到首末页', async () => {
        const { browser, page } = await openComic();
        const readPage = async () => {
            const t = await page.locator('.progress-info, .page-editor').first().innerText();
            return parseInt(t.split('/')[0].trim(), 10);
        };
        await page.keyboard.press('End');
        await page.waitForTimeout(700);
        const last = await readPage();
        await page.keyboard.press('Home');
        await page.waitForTimeout(700);
        const first = await readPage();
        assert(last > first, `End 应到末页、Home 应回首屏：End=${last} Home=${first}`);
        assertEqual(first, 1, 'Home 应回到第 1 页');
        await browser.close();
    });

    await test('缩放按钮改变缩放百分比并保存设置', async () => {
        const { browser, page, state } = await openComic();
        const before = state.settings.customZoom;
        // ➖ / ➕ 是工具栏内的两个缩放按钮
        const zoomIn = page.locator('.zoom-controls .toolbar-btn').nth(1);
        await zoomIn.click();
        await page.waitForTimeout(600);
        const saved = await page.evaluate(() => window.__STATE__.settings.customZoom);
        assert(saved > before, `放大后 customZoom 应增大：${before} -> ${saved}`);
        assertEqual(
            await page.evaluate(() => window.__STATE__.settings.zoomMode),
            'custom',
            '放大后应切换到自定义缩放模式',
        );
        await browser.close();
    });

    await test('切换缩放模式会持久化到设置', async () => {
        const { browser, page } = await openComic();
        await page.locator('.icon-btn[title="设置"]').click();
        await page.waitForTimeout(300);
        const btns = page.locator('.setting-group', { hasText: '缩放模式' }).locator('.option-btn');
        await btns.filter({ hasText: '适应高度' }).click();
        await page.waitForTimeout(500);
        const mode = await page.evaluate(() => window.__STATE__.settings.zoomMode);
        assertEqual(mode, 'fit-height', '缩放模式应被保存');
        await browser.close();
    });

    await test('添加书签后工具栏书签按钮变为激活态', async () => {
        const { browser, page } = await openComic();
        const btn = page.locator('.toolbar-btn[title="添加/移除书签"]');
        await btn.click();
        await page.waitForTimeout(600);
        const cls = await btn.getAttribute('class');
        assertIncludes(cls ?? '', 'active', '书签按钮应变为激活态');
        const count = await page.evaluate(() => window.__STATE__.bookmarks.length);
        assertEqual(count, 1, '应新增 1 条书签');
        await browser.close();
    });

    await test('再次点击可移除书签', async () => {
        const { browser, page } = await openComic();
        const btn = page.locator('.toolbar-btn[title="添加/移除书签"]');
        await btn.click();
        await page.waitForTimeout(500);
        await btn.click();
        await page.waitForTimeout(500);
        const count = await page.evaluate(() => window.__STATE__.bookmarks.length);
        assertEqual(count, 0, '书签应被移除');
        await browser.close();
    });

    await test('滚动后保存阅读进度', async () => {
        const { browser, page } = await openComic();
        await page.locator('.comic-viewer').evaluate((el) => {
            el.scrollTop = 400;
            el.dispatchEvent(new Event('scroll'));
        });
        await page.waitForTimeout(1200);
        const progress = await page.evaluate(() => window.__STATE__.progress);
        const keys = Object.keys(progress);
        assertEqual(keys.length, 1, '应保存一条进度');
        assertEqual(keys[0], '/comics', '进度键应为漫画路径');
        await browser.close();
    });

    await test('重新打开漫画恢复历史进度', async () => {
        const { browser, page, state } = await openComic({
            progress: {
                '/comics': {
                    comicPath: '/comics',
                    lastImageIndex: 4,
                    scrollPosition: 0,
                    offsetRatio: 0,
                    lastReadTime: Date.now(),
                },
            },
        });
        await page.waitForTimeout(800);
        const got = await page.evaluate(() => window.__STATE__.progress['/comics']);
        assertEqual(got.lastImageIndex, 4, '恢复后应保持上次的图片索引');
        void state;
        await browser.close();
    });

    await test('打开 ZIP 漫画可正常渲染', async () => {
        ctx.app = await openApp({
            openedDirs: [{ path: '/lib', openedAt: 1 }],
            trees: { '/lib': zipTree('/lib', 'vol01.cbz') },
            zipImages: { '/lib/vol01.cbz': makeZipImages(4) },
        });
        const { browser, page } = ctx.app;
        await page.waitForTimeout(800);

        // ZIP 在目录 children 中，先展开目录才能点击
        await page.locator('.node-content.is-directory').last().click();
        await page.waitForTimeout(400);

        await page.locator('.node-content.is-comic').first().click();
        await page.waitForTimeout(1200);
        assertEqual(await page.locator('.comic-viewer').count(), 1, 'ZIP 阅读器应挂载');
        const calls = await page.evaluate(() => window.__CALLS__);
        assert(calls.includes('cmd_get_zip_images'), '应请求 ZIP 图片列表');
        await browser.close();
    });

    await test('关闭漫画后阅读器卸载', async () => {
        const { browser, page } = await openComic();
        await page.locator('.toolbar-btn[title="关闭漫画"]').click();
        await page.waitForTimeout(700);
        assertEqual(await page.locator('.comic-viewer').count(), 0, '阅读器应卸载');
        await browser.close();
    });

    await test('打开失败时错误面板展示原因与路径', async () => {
        const { browser, page } = await openComic({ failOpen: '/comics' });
        const panel = page.locator('.error-panel');
        assert((await panel.count()) > 0, '应出现错误面板');
        const t = await panel.innerText();
        assertIncludes(t, '打开漫画', '应标注 scope');
        assertIncludes(t, 'open failed', '应含具体原因');
        assertIncludes(t, '/comics', '应含漫画路径');
        await browser.close();
    });
}
