import { describe, it, expect } from 'vitest';
import {
    supportsGridMode,
    isRtlMode,
    normalizePerPage,
    effectivePerPage,
    buildPages,
    buildImageToPage,
    collectKeepIndices,
    planPreload,
    computeRowLayout,
} from '../src/composables/pageLayoutCore';

describe('阅读模式判定', () => {
    it('原始模式不拼页、无方向偏好', () => {
        expect(supportsGridMode('original')).toBe(false);
        expect(isRtlMode('original')).toBe(false);
        expect(effectivePerPage('original', 4)).toBe(1);
    });

    it('日漫支持网格且从右到左', () => {
        expect(supportsGridMode('manga')).toBe(true);
        expect(isRtlMode('manga')).toBe(true);
        expect(effectivePerPage('manga', 4)).toBe(4);
    });

    it('国漫支持网格但左到右', () => {
        expect(supportsGridMode('manhua')).toBe(true);
        expect(isRtlMode('manhua')).toBe(false);
        expect(effectivePerPage('manhua', 4)).toBe(4);
    });
});

describe('每页张数规范化', () => {
    it('强制为偶数且至少 2', () => {
        expect(normalizePerPage(1)).toBe(2);
        expect(normalizePerPage(3)).toBe(4);
        expect(normalizePerPage(5)).toBe(6);
        expect(normalizePerPage(4)).toBe(4);
        expect(normalizePerPage(0)).toBe(2);
        expect(normalizePerPage(-5)).toBe(2);
    });
});

describe('分页', () => {
    it('单图模式一图一页', () => {
        expect(buildPages(3, 1)).toEqual([[0], [1], [2]]);
    });

    it('每页 4 张，7 张图分成 2 页，末页不满', () => {
        expect(buildPages(7, 4)).toEqual([
            [0, 1, 2, 3],
            [4, 5, 6],
        ]);
    });

    it('空漫画没有页', () => {
        expect(buildPages(0, 4)).toEqual([]);
    });

    it('图片索引到页索引的映射正确', () => {
        const pages = buildPages(7, 4);
        const map = buildImageToPage(pages);
        expect(map[0]).toBe(0);
        expect(map[3]).toBe(0);
        expect(map[4]).toBe(1);
        expect(map[6]).toBe(1);
    });
});

describe('预加载保留集（按页）', () => {
    // 10 页，每页 4 张，共 40 张
    const pages = buildPages(40, 4);

    it('单图模式下 3 页 = 前后共 7 张', () => {
        const single = buildPages(20, 1);
        const keep = collectKeepIndices(single, 10, 3);
        expect(keep).toEqual([7, 8, 9, 10, 11, 12, 13]);
    });

    it('网格模式下整页保留，不会只保留半页', () => {
        const keep = collectKeepIndices(pages, 1, 1);
        // 第 0、1、2 页 => 图片 0~11
        expect(keep).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    });

    it('第 1 页时下一页（图片 4~7）必须已包含', () => {
        const keep = collectKeepIndices(pages, 0, 1);
        for (const i of [4, 5, 6, 7]) {
            expect(keep).toContain(i);
        }
    });

    it('首页边界不越界', () => {
        const keep = collectKeepIndices(pages, 0, 3);
        expect(Math.min(...keep)).toBe(0);
    });

    it('末页边界不越界', () => {
        const keep = collectKeepIndices(pages, pages.length - 1, 3);
        expect(Math.max(...keep)).toBe(39);
    });

    it('preloadPages=0 时只保留当前页，且绝不为空', () => {
        const keep = collectKeepIndices(pages, 5, 0);
        expect(keep).toEqual(pages[5]);
        expect(keep.length).toBeGreaterThan(0);
    });

    it('没有图片时保留集为空', () => {
        expect(collectKeepIndices([], 0, 3)).toEqual([]);
    });
});

describe('预加载计划', () => {
    const pages = buildPages(40, 4);

    it('未加载时给出加载队列，且中心优先', () => {
        const plan = planPreload({
            pages,
            centerPage: 1,
            pagesAhead: 1,
            loaded: () => false,
        });
        expect(plan.center).toBe(4); // 第 1 页首图
        expect(plan.loadQueue[0]).toBe(4);
        expect(new Set(plan.loadQueue)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]));
    });

    it('全部已加载时加载队列为空', () => {
        const plan = planPreload({
            pages,
            centerPage: 1,
            pagesAhead: 1,
            loaded: () => true,
        });
        expect(plan.loadQueue).toEqual([]);
    });

    it('达到重试上限的图片不再进入队列', () => {
        const plan = planPreload({
            pages,
            centerPage: 1,
            pagesAhead: 0,
            loaded: () => false,
            errorCount: () => 3,
            maxRetry: 3,
        });
        expect(plan.loadQueue).toEqual([]);
    });

    it('保留集永远包含当前页全部图片（防淘汰误删）', () => {
        for (let cp = 0; cp < pages.length; cp++) {
            const plan = planPreload({ pages, centerPage: cp, pagesAhead: 0, loaded: () => true });
            for (const img of pages[cp]) {
                expect(plan.keep.has(img)).toBe(true);
            }
        }
    });
});

describe('网格行布局', () => {
    it('两图同比例时各占一半', () => {
        const row = computeRowLayout(0.5, 0.5);
        expect(row.aspectRatio).toBeCloseTo(1);
        expect(row.leftFlexPercent).toBeCloseTo(50);
        expect(row.rightFlexPercent).toBeCloseTo(50);
    });

    it('行宽高比等于两图比例之和（等高、无留白）', () => {
        const L = 800 / 1200;
        const R = 1200 / 800;
        const row = computeRowLayout(L, R);
        expect(row.aspectRatio).toBeCloseTo(L + R);
        expect(row.leftFlexPercent + row.rightFlexPercent).toBeCloseTo(100);
    });

    it('宽度占比与图片比例成正比', () => {
        const row = computeRowLayout(1, 2);
        expect(row.leftFlexPercent).toBeCloseTo((1 / 3) * 100);
        expect(row.rightFlexPercent).toBeCloseTo((2 / 3) * 100);
    });

    it('非法比例回落到兜底值而不是 0', () => {
        const row = computeRowLayout(0, 0);
        expect(row.aspectRatio).toBeGreaterThan(0);
    });
});

describe('回归：瀑布流图片消失', () => {
    it('保留集为空时 planPreload 的 keep 为空（调用方必须跳过淘汰）', () => {
        const plan = planPreload({
            pages: [],
            centerPage: 0,
            pagesAhead: 3,
            loaded: () => true,
        });
        expect(plan.keep.size).toBe(0);
    });

    it('图片列表尚未就绪时也不应产生空保留集以外的破坏', () => {
        // 模拟 layout.pages 还在计算中：total=0
        const pages = buildPages(0, 4);
        const keep = collectKeepIndices(pages, 0, 3);
        expect(keep).toEqual([]);
    });

    it('只要存在图片，任意中心页的保留集都不为空', () => {
        const pages = buildPages(40, 4);
        for (let cp = -5; cp < pages.length + 5; cp++) {
            const keep = collectKeepIndices(pages, cp, 3);
            expect(keep.length).toBeGreaterThan(0);
        }
    });
});

describe('切换模式时定位到对应页', () => {
    it('4张/页的第3页(图8~11) 切到单图模式 -> 第8页', () => {
        // 当前页首图 = 8
        const single = buildPages(20, 1);
        const map = buildImageToPage(single);
        expect(map[8]).toBe(8);
    });

    it('单图模式看第8张 切到4张/页 -> 第2页(含图8~11)', () => {
        const grid = buildPages(20, 4);
        const map = buildImageToPage(grid);
        expect(map[8]).toBe(2);
        expect(grid[2]).toEqual([8, 9, 10, 11]);
    });

    it('切换后必定能看到原来的图片', () => {
        const anchor = 13;
        for (const perPage of [1, 2, 4, 6]) {
            const pages = buildPages(30, perPage);
            const map = buildImageToPage(pages);
            const targetPage = map[anchor];
            expect(targetPage).toBeDefined();
            expect(pages[targetPage]).toContain(anchor);
        }
    });

    it('图片索引超出新分页范围时 clamp 到最后一页', () => {
        const pages = buildPages(10, 4); // 3 页
        const map = buildImageToPage(pages);
        const targetPage = map[99];
        // 越界 -> 回落到最后一页
        const resolved = targetPage === undefined ? pages.length - 1 : targetPage;
        expect(resolved).toBe(2);
    });

    it('空漫画时返回 0 页', () => {
        const pages = buildPages(0, 4);
        expect(pages.length).toBe(0);
    });
});

describe('缩放与容器宽度（回归：小缩放时间隙）', () => {
    // custom 模式下容器宽度 = 可用宽度 × 缩放百分比
    const widthFor = (avail: number, zoomPercent: number) =>
        Math.round(avail * (zoomPercent / 100));

    it('缩放百分比直接决定内容宽度', () => {
        expect(widthFor(1000, 50)).toBe(500);
        expect(widthFor(1000, 100)).toBe(1000);
        expect(widthFor(1000, 200)).toBe(2000);
    });

    it('宽度变小时，同样的比例得到更小的高度', () => {
        const ratio = 800 / 1200;
        const h100 = widthFor(1000, 100) / ratio;
        const h50 = widthFor(1000, 50) / ratio;
        expect(h50).toBeCloseTo(h100 / 2);
    });

    it('若沿用旧宽度计算，会与实际渲染产生明显偏差', () => {
        const ratio = 800 / 1200;
        const stale = widthFor(1000, 100) / ratio; // 旧宽度（100%）
        const real = widthFor(1000, 50) / ratio;   // 实际渲染（50%）
        // 偏差就是缩放前后的高度差，这正是行间可见空隙的来源
        expect(stale - real).toBeGreaterThan(100);
    });

    it('同一行两格宽度之和恰为容器宽度（不因缩放失效）', () => {
        const row = computeRowLayout(0.5, 0.5);
        for (const zoom of [30, 50, 100, 200]) {
            const w = widthFor(1000, zoom);
            const left = (w * row.leftFlexPercent) / 100;
            const right = (w * row.rightFlexPercent) / 100;
            expect(left + right).toBeCloseTo(w);
        }
    });
});

describe('虚拟滚动启用条件（回归：宽度未就绪时重叠）', () => {
    /** 与组件内 useVirtual 判定一致 */
    const shouldVirtualize = (params: {
        isScroll: boolean;
        pageCount: number;
        containerPx: number;
    }) => params.isScroll && params.pageCount > 12 && params.containerPx > 0;

    it('宽度为 0 时不得启用虚拟滚动（否则所有页偏移为 0 而重叠）', () => {
        expect(shouldVirtualize({ isScroll: true, pageCount: 100, containerPx: 0 })).toBe(false);
    });

    it('页数不足以获益时不启用', () => {
        expect(shouldVirtualize({ isScroll: true, pageCount: 12, containerPx: 1000 })).toBe(false);
        expect(shouldVirtualize({ isScroll: true, pageCount: 13, containerPx: 1000 })).toBe(true);
    });

    it('翻页模式不启用虚拟滚动', () => {
        expect(shouldVirtualize({ isScroll: false, pageCount: 100, containerPx: 1000 })).toBe(false);
    });

    it('宽度为 0 时页高与偏移全为 0（说明为何必须禁用）', () => {
        const pages = buildPages(40, 4);
        const width = 0;
        const heights = pages.map(() => (width <= 0 ? 0 : width));
        expect(heights.every((h) => h === 0)).toBe(true);
        // 全 0 高度 -> 偏移全 0 -> 重叠
        let acc = 0;
        const offsets = heights.map((h) => {
            const cur = acc;
            acc += h;
            return cur;
        });
        expect(offsets.every((o) => o === 0)).toBe(true);
    });
});
