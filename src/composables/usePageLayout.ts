import { computed } from 'vue';
import type { ImageInfo, ReadingMode, PageTurnMode } from '../types';

/**
 * 纯计算：把图片列表按阅读模式切分成"页"。
 *
 * - webtoon（韩漫）：只有从上到下，永远是单列，不支持多图拼页
 * - original（原始）：不做拼页，一张图一页
 * - manga（日漫）：从右到左，多图时横向排列，视觉上第 1 张在最右
 * - manhua（国漫）：从左到右，多图时横向排列
 */
export function usePageLayout(params: {
    images: () => ImageInfo[];
    readingMode: () => ReadingMode;
    pageTurnMode: () => PageTurnMode;
    imagesPerPage: () => number;
}) {
    // 是否支持多图拼页（日漫/国漫的翻页模式）
    const supportsGrid = computed(
        () => params.readingMode() === 'manga' || params.readingMode() === 'manhua',
    );

    // 规范化的每页张数：偶数且 >= 2
    const perPage = computed(() => {
        const raw = params.imagesPerPage();
        const even = Math.max(2, Math.round(raw / 2) * 2);
        return even;
    });

    // 实际生效的每页张数：只有"支持网格 + 翻页模式"才拼接，否则为 1
    const effectivePerPage = computed(() => {
        if (!supportsGrid.value) return 1;
        if (params.pageTurnMode() !== 'paged') return 1;
        return perPage.value;
    });

    // 是否从右到左（日漫）
    const isRightToLeft = computed(() => params.readingMode() === 'manga');

    // 分页结果：pages[i] 是该页包含的图片索引数组
    const pages = computed<number[][]>(() => {
        const total = params.images().length;
        const size = effectivePerPage.value;

        if (size <= 1) {
            return Array.from({ length: total }, (_, i) => [i]);
        }

        const result: number[][] = [];
        for (let start = 0; start < total; start += size) {
            const group: number[] = [];
            for (let i = start; i < Math.min(start + size, total); i++) {
                group.push(i);
            }
            result.push(group);
        }
        return result;
    });

    const pageCount = computed(() => pages.value.length);

    // 图片索引 -> 页索引
    const imageToPage = computed<Record<number, number>>(() => {
        const map: Record<number, number> = {};
        pages.value.forEach((group, pageIndex) => {
            group.forEach((imageIndex) => {
                map[imageIndex] = pageIndex;
            });
        });
        return map;
    });

    // 网格列数：日漫/国漫多图时横向排布
    const gridColumns = computed(() => {
        const size = effectivePerPage.value;
        if (size <= 1) return 1;
        // 每行最多 2 列，多于 2 张则多行（例如 4 张 = 2x2）
        return 2;
    });

    return {
        supportsGrid,
        perPage,
        effectivePerPage,
        isRightToLeft,
        pages,
        pageCount,
        imageToPage,
        gridColumns,
    };
}
