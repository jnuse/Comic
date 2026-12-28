import { group, test, assert, assertEqual, assertIncludes } from '../runner.mjs';
import { openApp, folderTree } from '../harness.mjs';

/**
 * 布局稳定性：侧栏面板、全屏切换不应改变当前显示的图片。
 *
 * 这类问题的根因是容器宽度变化导致 fit-width 下的图片高度重排，
 * 而滚动位置仍按像素保留，视觉上就"跳到别的图"。
 */

/** 生成高度各异的图片，用于放大重排效应 */
function unevenImages(count, prefix = 'page') {
    return Array.from({ length: count }, (_, i) => ({
        path: `/comics/${prefix}${String(i + 1).padStart(3, '0')}.jpg`,
        // 宽度固定、高度在 900~2000 间变化，重排后总高变化明显
        width: 800,
        height: 900 + ((i * 137) % 1100),
    }));
}

/** 读取当前视口中第一张可见图片的序号与页内偏移 */
async function viewportProbe(page) {
    return page.evaluate(() => {
        const v = document.querySelector('.comic-viewer');
        if (!v) return null;
        const vRect = v.getBoundingClientRect();
        // 虚拟滚动下 DOM 节点数量远少于总页数，必须用 data-image-index
        // 取全局图片序号，不能拿 DOM 下标当页号
        const els = [...document.querySelectorAll('[data-image-index]')].map((el) => ({
            index: Number(el.dataset.imageIndex),
            rect: el.getBoundingClientRect(),
        }));
        els.sort((a, b) => a.index - b.index);
        const vis = els.find((x) => x.rect.bottom > vRect.top + 4);
        const firstIndex = vis ? vis.index : -1;
        const offsetRatio = vis && vis.rect.height > 0
            ? (vRect.top - vis.rect.top) / vis.rect.height
            : 0;
        return {
            index: firstIndex,
            offsetRatio: Math.max(0, Math.min(1, offsetRatio)),
            viewerWidth: v.clientWidth,
            scrollTop: Math.round(v.scrollTop),
        };
    });
}

/** 打开漫画并滚动到中途 */
async function openAndScroll(options = {}) {
    const app = await openApp({
        settings: {
            readingMode: 'original',
            pageTurnMode: 'scroll',
            zoomMode: 'fit-width',
            ...(options.settings ?? {}),
        },
        openedDirs: [{ path: '/comics', openedAt: 1 }],
        trees: { '/comics': folderTree('/comics', options.count ?? 10) },
        images: { '/comics': unevenImages(options.count ?? 10) },
    });
    const { page } = app;
    await page.waitForTimeout(700);
    await page.locator('.node-content.is-comic').first().click();
    await page.waitForTimeout(1500);

    if (options.scrollTo) {
        await page.evaluate((top) => {
            const v = document.querySelector('.comic-viewer');
            v.scrollTop = top;
            v.dispatchEvent(new Event('scroll'));
        }, options.scrollTo);
        await page.waitForTimeout(1200);
    }
    return app;
}

export async function run(ctx) {
    group('5. 布局稳定性');

    await test('打开设置面板不改变当前显示的图片', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2000 });
        const before = await viewportProbe(page);
        assert(before && before.index >= 0, '应能测量到可见图片');

        await page.locator('.icon-btn[title="设置"]').click();
        await page.waitForTimeout(1200);
        const after = await viewportProbe(page);

        assertEqual(after.index, before.index, `打开设置后图片序号不应变化（宽度 ${before.viewerWidth}→${after.viewerWidth}）`);
        await browser.close();
    });

    await test('关闭设置面板不改变当前显示的图片', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2000 });
        await page.locator('.icon-btn[title="设置"]').click();
        await page.waitForTimeout(1200);
        const before = await viewportProbe(page);

        await page.locator('.settings-panel .close-btn').click();
        await page.waitForTimeout(1200);
        const after = await viewportProbe(page);

        assertEqual(after.index, before.index, '关闭设置后图片序号不应变化');
        await browser.close();
    });

    await test('开关设置面板后页内偏移比例基本不变', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2600 });
        const before = await viewportProbe(page);
        await page.locator('.icon-btn[title="设置"]').click();
        await page.waitForTimeout(1200);
        await page.locator('.settings-panel .close-btn').click();
        await page.waitForTimeout(1200);
        const after = await viewportProbe(page);

        assertEqual(after.index, before.index, '往返后图片序号不应变化');
        const delta = Math.abs(after.offsetRatio - before.offsetRatio);
        assert(delta < 0.25, `页内偏移应大致保持，实际偏差 ${delta.toFixed(2)}`);
        await browser.close();
    });

    await test('打开书签面板不改变当前显示的图片', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2000 });
        const before = await viewportProbe(page);
        await page.locator('.icon-btn[title="书签"]').click();
        await page.waitForTimeout(1200);
        const after = await viewportProbe(page);
        assertEqual(after.index, before.index, '打开书签面板后图片序号不应变化');
        await browser.close();
    });

    await test('全屏切换不改变当前显示的图片', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2000 });
        const before = await viewportProbe(page);

        await page.locator('[data-action="toggle-fullscreen"]').click();
        await page.waitForTimeout(1400);
        const after = await viewportProbe(page);

        assertEqual(after.index, before.index, '进入全屏后图片序号不应变化');
        await browser.close();
    });

    await test('面板开关不会把阅读位置重置到第一页', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 3000 });
        const before = await viewportProbe(page);
        assert(before.index > 0, `滚动后应不在第一页，实际序号 ${before.index}`);

        for (let i = 0; i < 2; i++) {
            await page.locator('.icon-btn[title="设置"]').click();
            await page.waitForTimeout(900);
            await page.locator('.settings-panel .close-btn').click();
            await page.waitForTimeout(900);
        }
        const after = await viewportProbe(page);
        assert(after.index > 0, `多次开关后不应回到第一页，实际序号 ${after.index}`);
        await browser.close();
    });

    await test('改变窗口宽度后仍停留在同一张图片（锚点兜底）', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2000 });
        const before = await viewportProbe(page);
        assert(before.index > 0, `滚动后应不在第一页，实际 ${before.index}`);

        // 窗口缩放同样会让 fit-width 下的图片重排，靠语义锚点还原
        await page.setViewportSize({ width: 1000, height: 900 });
        await page.waitForTimeout(1400);
        const after = await viewportProbe(page);

        assertEqual(after.index, before.index, `窗口变窄后应停留原图，实际 ${before.index}→${after.index}`);
        await browser.close();
    });

    await test('多次开关面板位置始终不漂移', async () => {
        const { browser, page } = await openAndScroll({ scrollTo: 2400 });
        const initial = await viewportProbe(page);

        for (let i = 0; i < 3; i++) {
            await page.locator('.icon-btn[title="设置"]').click();
            await page.waitForTimeout(600);
            await page.locator('.settings-panel .close-btn').click();
            await page.waitForTimeout(600);
        }

        const final = await viewportProbe(page);
        assertEqual(final.index, initial.index, '反复开关后图片序号不应漂移');
        const drift = Math.abs(final.offsetRatio - initial.offsetRatio);
        assert(drift < 0.25, `页内偏移不应累积漂移，实际 ${drift.toFixed(2)}`);
        await browser.close();
    });

    await test('翻页模式下开关面板不改变当前页', async () => {
        const { browser, page } = await openAndScroll({
            settings: { pageTurnMode: 'paged', imagesPerPage: 2 },
            scrollTo: 0,
        });
        const readPage = async () => {
            const t = await page.locator('.progress-info, .page-editor').first().innerText();
            return parseInt(t.split('/')[0].trim(), 10);
        };
        // 翻到第 3 页
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(500);
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(700);
        const before = await readPage();

        await page.locator('.icon-btn[title="设置"]').click();
        await page.waitForTimeout(1000);
        await page.locator('.settings-panel .close-btn').click();
        await page.waitForTimeout(1000);

        const after = await readPage();
        assertEqual(after, before, `开关面板后应停留在第 ${before} 页`);
        await browser.close();
    });
}
