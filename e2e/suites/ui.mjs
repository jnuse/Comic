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

    await test('4 种界面风格都能应用到 html[data-ui-style]', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        // 选项在设置面板内，必须先打开面板
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(500);

        const LABEL = { paper: '漫画纸感', glass: '玻璃拟态', dense: '密排效率', quiet: '安静工具' };
        for (const style of ['paper', 'glass', 'dense', 'quiet']) {
            // 走真实点击路径，而不是直接改 dataset
            await app.page.locator('.settings-panel .option-btn', { hasText: LABEL[style] }).click();
            await app.page.waitForTimeout(400);
            const applied = await app.page.evaluate(() => document.documentElement.dataset.uiStyle);
            const saved = await app.page.evaluate(() => window.__STATE__.settings.uiStyle);
            assertEqual(applied, style, `html[data-ui-style] 应为 ${style}`);
            assertEqual(saved, style, `设置应持久化 uiStyle=${style}`);
        }
        await app.browser.close();
    });

    await test('每种风格都产出不同的视觉令牌', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        const snap = async () =>
            app.page.evaluate(() => {
                const cs = getComputedStyle(document.documentElement);
                const pick = (n) => cs.getPropertyValue(n).trim();
                return {
                    bg: pick('--bg-color'),
                    primary: pick('--primary-color'),
                    radius: pick('--radius-md'),
                    sidebar: pick('--sidebar-bg'),
                };
            });

        const seen = {};
        for (const style of ['quiet', 'paper', 'glass', 'dense']) {
            await app.page.evaluate((v) => {
                document.documentElement.dataset.uiStyle = v;
            }, style);
            await app.page.waitForTimeout(200);
            seen[style] = await snap();
        }

        // 每种风格的主色必须不同，否则说明变量没生效
        const primaries = Object.values(seen).map((s) => s.primary);
        assertEqual(new Set(primaries).size, 4, `4 种风格的主色应各不相同，实际 ${JSON.stringify(primaries)}`);

        // 圆角也应有区分（paper 最小、glass 最大）
        const radii = Object.entries(seen).map(([k, v]) => `${k}=${v.radius}`);
        assert(seen.paper.radius !== seen.glass.radius, `纸感与玻璃的圆角应不同：${radii.join(', ')}`);
        assert(seen.dense.radius !== seen.glass.radius, `密排与玻璃的圆角应不同：${radii.join(', ')}`);

        await app.browser.close();
    });

    await test('8 种风格×明暗组合都无低对比度', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        // 打开设置面板，这样面板内的控件也会被审计到
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(500);

        const bad = [];
        for (const theme of ['light', 'dark']) {
            for (const style of ['quiet', 'paper', 'glass', 'dense']) {
                await app.page.evaluate(([t, st]) => {
                    document.documentElement.dataset.uiStyle = st;
                    document.querySelector('.app').classList.toggle('dark', t === 'dark');
                }, [theme, style]);
                await app.page.waitForTimeout(350);

                const low = lowContrast(await audit(app.page), 3.0);
                if (low.length > 0) {
                    bad.push(
                        `${style}/${theme}: ` +
                            low.slice(0, 3).map((l) => `${l.sel}「${l.text || l.title}」${l.ratio}`).join('、'),
                    );
                }
            }
        }
        assertEqual(bad.length, 0, `低对比度组合 ${bad.length} 个 -> ${bad.join(' ;; ')}`);
        await app.browser.close();
    });

    await test('切换风格后布局稳定性不受影响（不改变当前图片）', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        await app.page.evaluate(() => {
            const v = document.querySelector('.comic-viewer');
            v.scrollTop = 400;
            v.dispatchEvent(new Event('scroll'));
        });
        await app.page.waitForTimeout(900);
        const before = await app.page.evaluate(() => {
            const v = document.querySelector('.comic-viewer');
            const vr = v.getBoundingClientRect();
            const els = [...document.querySelectorAll('[data-image-index]')].map((el) => ({
                index: Number(el.dataset.imageIndex),
                rect: el.getBoundingClientRect(),
            }));
            els.sort((a, b) => a.index - b.index);
            return els.find((x) => x.rect.bottom > vr.top + 4)?.index ?? -1;
        });

        await app.page.evaluate(() => { document.documentElement.dataset.uiStyle = 'glass'; });
        await app.page.waitForTimeout(800);
        const after = await app.page.evaluate(() => {
            const v = document.querySelector('.comic-viewer');
            const vr = v.getBoundingClientRect();
            const els = [...document.querySelectorAll('[data-image-index]')].map((el) => ({
                index: Number(el.dataset.imageIndex),
                rect: el.getBoundingClientRect(),
            }));
            els.sort((a, b) => a.index - b.index);
            return els.find((x) => x.rect.bottom > vr.top + 4)?.index ?? -1;
        });

        assertEqual(after, before, '切换风格不应改变当前显示的图片');
        await app.browser.close();
    });

    await test('设置面板展示全部 4 种风格选项', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        await app.page.locator('.icon-btn[title="设置"]').click();
        await app.page.waitForTimeout(500);
        const text = await app.page.locator('.settings-panel').innerText();
        for (const label of ['界面风格', '安静工具', '漫画纸感', '玻璃拟态', '密排效率']) {
            assert(text.includes(label), `设置面板应包含「${label}」，实际：${text.slice(0, 200)}`);
        }
        await app.browser.close();
    });

    await test('界面图标全部为内联 SVG（无 emoji 残留）', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        const report = await app.page.evaluate(() => {
            // emoji 与杂项符号
            const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;
            const hits = [];
            for (const el of document.querySelectorAll('body *')) {
                for (const node of el.childNodes) {
                    if (node.nodeType === Node.TEXT_NODE && EMOJI.test(node.textContent)) {
                        hits.push({
                            tag: el.className || el.tagName,
                            text: node.textContent.trim().slice(0, 20),
                        });
                    }
                }
            }
            return { hits, svgCount: document.querySelectorAll('svg.icon').length };
        });

        assertEqual(
            report.hits.length,
            0,
            `仍有 emoji：${report.hits.map((h) => `${h.tag}「${h.text}」`).join('、')}`,
        );
        assert(report.svgCount > 0, '应渲染出内联 SVG 图标');
        await app.browser.close();
    });

    await test('图标跟随主题变色（不使用彩色 emoji）', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });

        /*
         * 注意：设计令牌定义在 html 上，深色覆盖作用于 .app 上，
         * 因此必须读 .app 的变量/图标颜色，读 html 是读不到的。
         */
        const read = () =>
            app.page.evaluate(() => {
                const appEl = document.querySelector('.app');
                const icon = document.querySelector('.toolbar-btn .icon');
                const sidebar = document.querySelector('.sidebar');
                return {
                    textColor: getComputedStyle(appEl).getPropertyValue('--text-color').trim(),
                    iconStroke: icon ? getComputedStyle(icon).stroke : null,
                    sidebarBg: sidebar ? getComputedStyle(sidebar).backgroundColor : null,
                };
            });

        const light = await read();
        await app.page.evaluate(() => document.querySelector('.app').classList.add('dark'));
        await app.page.waitForTimeout(400);
        const dark = await read();

        assert(light.iconStroke !== null, '应能找到工具栏图标');
        assert(
            light.iconStroke !== dark.iconStroke,
            `深浅主题下图标描边色应不同，实际都是 ${light.iconStroke}`,
        );
        assert(
            light.sidebarBg !== dark.sidebarBg,
            `深浅主题下侧栏背景应不同，实际都是 ${light.sidebarBg}`,
        );
        await app.browser.close();
    });

    await test('深色主题的令牌真正生效（不是只加了 dark 类）', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        const lightText = await app.page.evaluate(() =>
            getComputedStyle(document.querySelector('.app')).getPropertyValue('--text-color').trim(),
        );
        await app.page.evaluate(() => document.querySelector('.app').classList.add('dark'));
        await app.page.waitForTimeout(350);
        const darkText = await app.page.evaluate(() =>
            getComputedStyle(document.querySelector('.app')).getPropertyValue('--text-color').trim(),
        );
        assert(
            lightText !== darkText,
            `深色下 --text-color 应变化，实际 ${lightText} -> ${darkText}`,
        );
        await app.browser.close();
    });

    await test('各风格的图标描边粗细随令牌变化', async () => {
        const app = await boot({ theme: 'light', uiStyle: 'quiet' });
        const widths = {};
        for (const style of ['quiet', 'paper', 'glass', 'dense']) {
            await app.page.evaluate((v) => {
                document.documentElement.dataset.uiStyle = v;
            }, style);
            await app.page.waitForTimeout(200);
            widths[style] = await app.page.evaluate(() => {
                const el = document.querySelector('svg.icon');
                return getComputedStyle(el).getPropertyValue('--icon-stroke').trim();
            });
        }
        // 纸感最粗、玻璃最细，这是设计上有意区分的
        assert(
            parseFloat(widths.paper) > parseFloat(widths.glass),
            `纸感描边应比玻璃粗：paper=${widths.paper} glass=${widths.glass}`,
        );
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
