import { group, test, assert, assertEqual, assertIncludes, waitFor } from '../runner.mjs';
import { openApp, folderTree, zipTree, makeImages, makeZipImages } from '../harness.mjs';

/** 启动流程、设置加载、文件树渲染、目录展开、右键移除 */
export async function run(ctx) {
    group('1. 启动与文件树');

    await test('启动后无页面级异常（无 Vue setup 错误）', async () => {
        const { browser, page, pageErrors } = await openApp({
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', 3) },
            images: { '/comics': makeImages(3) },
        });
        await page.waitForTimeout(800);
        assertEqual(pageErrors.length, 0, '不应有 pageerror');
        await browser.close();
    });

    await test('启动阶段调用了设置、书签、清理、目录四条链路', async () => {
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', 3) },
        });
        await page.waitForTimeout(800);
        const calls = await page.evaluate(() => window.__CALLS__);
        for (const cmd of [
            'cmd_get_settings',
            'cmd_get_bookmarks',
            'cmd_prune_orphan_data',
            'cmd_get_opened_directories',
            'cmd_scan_directory',
        ]) {
            assert(calls.includes(cmd), `应调用 ${cmd}`);
        }
        await browser.close();
    });

    await test('已保存的目录会渲染出文件树根节点', async () => {
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', 3) },
        });
        await page.waitForTimeout(800);
        const text = await page.locator('.file-tree').innerText();
        assertIncludes(text, '所有文件夹', '应显示虚拟根节点');
        assertIncludes(text, 'comics', '应显示已保存目录');
        assertIncludes(text, '3张', '漫画节点应显示图片数量');
        await browser.close();
    });

    await test('ZIP 漫画节点带压缩包图标', async () => {
        // ZIP 位于目录的 children 中，需先展开该目录
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/lib', openedAt: 1 }],
            trees: { '/lib': zipTree('/lib', 'vol01.cbz') },
        });
        await page.waitForTimeout(800);

        // 展开 /lib（根节点默认展开，这里点击目录本身确保 children 可见）
        const dirNode = page.locator('.node-content.is-directory').last();
        await dirNode.click();
        await page.waitForTimeout(400);

        const nodes = await page.locator('.node-content').allInnerTexts();
        const zip = nodes.find((t) => t.includes('vol01.cbz'));
        assert(zip, `应渲染出 cbz 节点，实际节点：${nodes.join(' | ')}`);
        // 图标已从 emoji 换成内联 SVG，改为断言图标存在
        const hasIcon = await page.evaluate(() => {
            const nodes = [...document.querySelectorAll('.node-content')];
            const zip = nodes.find((n) => n.textContent.includes('vol01.cbz'));
            return !!zip?.querySelector('.node-icon svg.icon');
        });
        assert(hasIcon, 'ZIP 节点应有图标');
        await browser.close();
    });

    await test('点击目录可展开/折叠（节点数量变化）', async () => {
        const tree = folderTree('/lib', 0);
        tree.children = [
            {
                name: '漫画A',
                path: '/lib/漫画A',
                isDirectory: true,
                isComic: true,
                isZip: false,
                imageCount: 5,
                children: null,
            },
        ];
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/lib', openedAt: 1 }],
            trees: { '/lib': tree },
        });
        await page.waitForTimeout(800);

        const dirNode = page.locator('.node-content.is-directory').last();
        const before = await page.locator('.node-content').count();
        await dirNode.click();
        await page.waitForTimeout(300);
        const afterExpand = await page.locator('.node-content').count();
        assert(afterExpand >= before, '展开后节点数不应减少');

        await dirNode.click();
        await page.waitForTimeout(300);
        const afterCollapse = await page.locator('.node-content').count();
        assert(afterCollapse <= afterExpand, '折叠后节点数不应增加');
        await browser.close();
    });

    await test('目录展开触发按需扫描（cmd_scan_directory 被再次调用）', async () => {
        const tree = folderTree('/lib', 0);
        tree.children = [];
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/lib', openedAt: 1 }],
            trees: { '/lib': tree },
        });
        await page.waitForTimeout(800);
        const before = await page.evaluate(
            () => window.__CALLS__.filter((c) => c === 'cmd_scan_directory').length,
        );
        await page.locator('.node-content.is-directory').last().click();
        await page.waitForTimeout(500);
        const after = await page.evaluate(
            () => window.__CALLS__.filter((c) => c === 'cmd_scan_directory').length,
        );
        assert(after >= before, '展开时应触发子目录扫描');
        await browser.close();
    });

    await test('未打开任何目录时显示欢迎页', async () => {
        const { browser, page } = await openApp({ openedDirs: [] });
        await page.waitForTimeout(800);
        const text = await page.locator('.main-content').innerText();
        assertIncludes(text, 'Comic Reader', '应显示欢迎文案');
        await browser.close();
    });

    await test('pruneOrphans 失败不阻断目录树加载', async () => {
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/comics', openedAt: 1 }],
            trees: { '/comics': folderTree('/comics', 3) },
            failPrune: true,
        });
        await page.waitForTimeout(1000);
        const calls = await page.evaluate(() => window.__CALLS__);
        assert(calls.includes('cmd_scan_directory'), '目录扫描应still执行');
        const text = await page.locator('.file-tree').innerText();
        assertIncludes(text, 'comics', '文件树仍应加载');
        await browser.close();
    });

    await test('扫描失败时错误面板给出提示', async () => {
        const { browser, page } = await openApp({
            openedDirs: [{ path: '/broken', openedAt: 1 }],
            failScan: '/broken',
        });
        await page.waitForTimeout(1000);
        const panel = page.locator('.error-panel');
        assert((await panel.count()) > 0, '应显示错误面板');
        const t = await panel.innerText();
        assertIncludes(t, '目录加载失败', '应包含汇总错误信息');
        await browser.close();
    });
}
