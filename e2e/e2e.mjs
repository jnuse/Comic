import { startVite, launchWithMock, makeTree, makeImages } from './harness.mjs';

let PORT;
let viteProc;

function ok(cond, label) {
    console.log(`  ${cond ? '✅' : '❌'} ${label}`);
    return cond ? 1 : 0;
}

async function main() {
    console.log('启动 vite...');
    viteProc = await startVite();
    PORT = (await import('./harness.mjs')).lastPort;
    console.log('vite 就绪\n');

    let pass = 0;
    let fail = 0;
    const check = (c, l) => (ok(c, l) ? pass++ : fail++);

    // ============ 场景 1：正常启动，树加载，点击打开漫画 ============
    console.log('【场景1】正常启动 → 点击漫画打开');
    {
        const { browser, page, state } = await launchWithMock({
            openedDirs: [{ path: '/comics', openedAt: Date.now() }],
            tree: makeTree('/comics'),
            images: makeImages(3),
        });
        await page.goto(`http://localhost:${PORT}/`);
        await page.waitForTimeout(1500);

        // mock 返回空图片字节会导致图片解码失败并上报，这里只关心
        // 启动/打开链路是否出错，因此检查面板里没有这两类 scope
        const panelText = (await page.locator('.error-panel').count())
            ? await page.locator('.error-panel').innerText()
            : '';
        check(!panelText.includes('启动 ·'), '启动链路无错误');
        check(!panelText.includes('打开漫画'), '打开漫画链路无错误');

        const node = page.locator('.node-content.is-comic').first();
        const nodeCount = await node.count();
        check(nodeCount > 0, `文件树渲染出漫画节点（${nodeCount} 个）`);

        if (nodeCount > 0) {
            await node.click();
            await page.waitForTimeout(1200);
            const calls = await page.evaluate(() => window.__CALLS__ ?? []);
            check(calls.includes('cmd_get_directory_images_with_dimensions'), 'openComic 已执行');
            check(calls.includes('cmd_read_image_bytes'), '开始读取图片数据');
            const reader = await page.locator('.comic-viewer').count();
            check(reader > 0, `阅读器已挂载（${reader}）`);
        }
        await browser.close();
    }

    // ============ 场景 2：新增命令缺失（旧 exe 情形）不应阻断启动 ============
    console.log('\n【场景2】pruneOrphans 报错时仍能加载目录树');
    {
        const { browser, page, state } = await launchWithMock({
            openedDirs: [{ path: '/comics', openedAt: Date.now() }],
            tree: makeTree('/comics'),
            images: makeImages(3),
            failPrune: true,
        });
        await page.goto(`http://localhost:${PORT}/`);
        await page.waitForTimeout(1800);

        const calls = await page.evaluate(() => window.__CALLS__ ?? []);
        check(calls.includes('cmd_scan_directory'), '目录扫描仍被执行（未被 prune 阻断）');
        const nodeCount = await page.locator('.node-content.is-comic').count();
        check(nodeCount > 0, `文件树仍然有节点（${nodeCount}）`);
        const errPanel = await page.locator('.error-panel').count();
        check(errPanel > 0, '错误面板显示了 prune 失败');
        await browser.close();
    }

    // ============ 场景 3：打开漫画失败应显示错误 ============
    console.log('\n【场景3】打开漫画失败 → 错误面板显示原因');
    {
        const { browser, page } = await launchWithMock({
            openedDirs: [{ path: '/comics', openedAt: Date.now() }],
            tree: makeTree('/comics'),
            images: makeImages(3),
            failOpen: '/comics',
        });
        await page.goto(`http://localhost:${PORT}/`);
        await page.waitForTimeout(1500);

        const node = page.locator('.node-content.is-comic').first();
        if (await node.count()) {
            await node.click();
            await page.waitForTimeout(1200);
        }
        const panel = page.locator('.error-panel');
        check((await panel.count()) > 0, '错误面板出现');
        if (await panel.count()) {
            const text = await panel.innerText();
            check(text.includes('打开漫画'), `错误包含 scope「打开漫画」`);
            check(text.includes('mock open failure'), `错误包含具体原因`);
            check(text.includes('/comics'), `错误包含漫画路径`);
        }
        await browser.close();
    }

    console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`);
    viteProc.kill();
    process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
    console.error('测试异常:', e);
    viteProc?.kill();
    process.exit(1);
});
