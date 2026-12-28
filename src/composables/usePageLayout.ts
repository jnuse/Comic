import { computed } from 'vue';
import type { ImageInfo, ReadingMode, PageTurnMode } from '../types';

/**
 * 纯计算：把图片列表按阅读模式切分成"页"。
 *
 * 关键点：**网格与阅读方向独立于翻页方式**
 * - 瀑布流(连续滚动) 与 翻页(整页切换) 只是"如何前进"的差异
 * - 只要阅读模式支持网格（日漫/国漫），两种翻页方式下都按 N 张组成一个网格块
 *
 * - original（原始）：1 张一组，无方向偏好
 * - manga（日漫）：从右到左、从上到下，支持网格
 * - manhua（国漫）：从左到右、从上到下，支持网格
 * - webtoon（韩漫）：只有从上到下，1 张一组
 */
export function usePageLayout(params: {
    images: () => ImageInfo[];
    readingMode: () => ReadingMode;
    pageTurnMode: () => PageTurnMode;
    imagesPerPage: () => number;
}) {
    // 是否支持多图拼页（日漫/国漫），与翻页方式无关
    const supportsGrid = computed(
        () => params.readingMode() === 'manga' || params.readingMode() === 'manhua',
    );

    // 规范化的每页张数：偶数且 >= 2
    const perPage = computed(() => {
        const raw = params.imagesPerPage();
        return Math.max(2, Math.round(raw / 2) * 2);
    });

    // 实际生效的每组张数：不再受翻页方式影响
    const effectivePerPage = computed(() => {
        if (!supportsGrid.value) return 1;
        return perPage.value;
    });

    // 是否从右到左（日漫）
    const isRightToLeft = computed(() => params.readingMode() === 'manga');

    // 分组结果：groups[i] 是该组包含的图片索引数组
    const groups = computed<number[][]>(() => {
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

    // 是否处于翻页模式：翻页按页切换，瀑布流把页纵向连续排列
    const isPagedMode = computed(() => params.pageTurnMode() === 'paged');

    /*
     * "页"的定义在两种翻页方式下保持一致：
     * 都是一个网格块（日漫/国漫为 N 张，其它模式为 1 张）。
     * 区别只在于瀑布流把这些页纵向连续排列、翻页模式一次只显示一页。
     * 这样页码、进度、跳转、书签在各模式间语义统一。
     */
    const pages = computed<number[][]>(() => groups.value);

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

    // 图片索引 -> 组索引（瀑布流下定位所在的网格块）
    const imageToGroup = computed<Record<number, number>>(() => {
        const map: Record<number, number> = {};
        groups.value.forEach((group, groupIndex) => {
            group.forEach((imageIndex) => {
                map[imageIndex] = groupIndex;
            });
        });
        return map;
    });

    return {
        supportsGrid,
        perPage,
        effectivePerPage,
        isRightToLeft,
        isPagedMode,
        groups,
        pages,
        pageCount,
        imageToPage,
        imageToGroup,
    };
}
