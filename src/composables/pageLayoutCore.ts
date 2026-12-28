import type { ImageInfo, ReadingMode } from '../types';

/**
 * 分页与预加载的纯逻辑。
 *
 * 这些函数不依赖 Vue / DOM，可被组件与单元测试共用，
 * 避免行为在多次重构中来回漂移。
 */

/** 是否支持多图拼页（日漫 / 国漫） */
export function supportsGridMode(mode: ReadingMode): boolean {
    return mode === 'manga' || mode === 'manhua';
}

/** 是否从右到左（仅日漫） */
export function isRtlMode(mode: ReadingMode): boolean {
    return mode === 'manga';
}

/** 规范化每页张数：偶数且 >= 2 */
export function normalizePerPage(raw: number): number {
    const n = Number.isFinite(raw) ? raw : 2;
    return Math.max(2, Math.round(n / 2) * 2);
}

/** 实际生效的每页张数：非网格模式恒为 1 */
export function effectivePerPage(mode: ReadingMode, raw: number): number {
    return supportsGridMode(mode) ? normalizePerPage(raw) : 1;
}

/**
 * 把图片索引按每页张数切分成页。
 * 每页是一个图片索引数组，最后一页可能不足。
 */
export function buildPages(total: number, perPage: number): number[][] {
    if (total <= 0) return [];
    if (perPage <= 1) {
        return Array.from({ length: total }, (_, i) => [i]);
    }

    const pages: number[][] = [];
    for (let start = 0; start < total; start += perPage) {
        const page: number[] = [];
        for (let i = start; i < Math.min(start + perPage, total); i++) page.push(i);
        pages.push(page);
    }
    return pages;
}

/** 图片索引 -> 页索引 */
export function buildImageToPage(pages: number[][]): Record<number, number> {
    const map: Record<number, number> = {};
    pages.forEach((page, pageIndex) => {
        for (const img of page) map[img] = pageIndex;
    });
    return map;
}

/**
 * 计算需要保留（预加载）的图片索引集合。
 *
 * 以「页」为单位：当前页前后各 pagesAhead 页的所有图片。
 * 单图模式下与「前后各 N 张」等价；网格模式下整页保留，
 * 避免出现「下一页只加载了半页」的情况。
 */
export function collectKeepIndices(
    pages: number[][],
    centerPage: number,
    pagesAhead: number,
): number[] {
    if (pages.length === 0) return [];

    const count = Math.max(0, Math.floor(pagesAhead));
    const center = Math.max(0, Math.min(pages.length - 1, Math.floor(centerPage)));
    const from = Math.max(0, center - count);
    const to = Math.min(pages.length - 1, center + count);

    const keep: number[] = [];
    for (let p = from; p <= to; p++) {
        for (const img of pages[p]) keep.push(img);
    }
    return keep;
}

/**
 * 预加载决策：返回需要按顺序加载的索引，以及用于淘汰的保留集。
 *
 * 关键不变量：
 * - 保留集至少包含当前页的所有图片（永远不会为空，除非根本没有图片）
 * - 只有真正需要加载时才返回非空 loadQueue
 */
export function planPreload(params: {
    pages: number[][];
    centerPage: number;
    pagesAhead: number;
    loaded: (index: number) => boolean;
    errorCount?: (index: number) => number;
    maxRetry?: number;
}): { keep: Set<number>; loadQueue: number[]; center: number } {
    const { pages, centerPage, pagesAhead, loaded } = params;
    const errorCount = params.errorCount ?? (() => 0);
    const maxRetry = params.maxRetry ?? 3;

    const keepList = collectKeepIndices(pages, centerPage, pagesAhead);
    const keep = new Set(keepList);

    const center = pages[Math.max(0, Math.min(pages.length - 1, centerPage))]?.[0] ?? 0;

    const loadQueue = keepList
        .filter((i) => !loaded(i) && errorCount(i) < maxRetry)
        .sort((a, b) => Math.abs(a - center) - Math.abs(b - center));

    return { keep, loadQueue, center };
}

/** 网格行的宽度与比例（供 ComicPage 与测试共用） */
export function imageRatio(image: ImageInfo | undefined): number {
    if (image?.width && image.height) return image.width / image.height;
    return 2 / 3;
}

/**
 * 计算一行的宽高比与两格宽度占比。
 * 设行高 H，左右图比例为 L、R，则左宽=H*L、右宽=H*R、行宽=H*(L+R)。
 */
export function computeRowLayout(leftRatio: number, rightRatio: number): {
    aspectRatio: number;
    leftFlexPercent: number;
    rightFlexPercent: number;
} {
    const l = leftRatio > 0 ? leftRatio : 2 / 3;
    const r = rightRatio > 0 ? rightRatio : 2 / 3;
    const sum = l + r;
    return {
        aspectRatio: sum,
        leftFlexPercent: (l / sum) * 100,
        rightFlexPercent: (r / sum) * 100,
    };
}
